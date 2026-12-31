import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { PatientDocumentEntity } from "@/db/schema/patient-documents";
import {
  MAX_DOCUMENT_BYTES,
  PATIENT_DOCUMENT_CATEGORIES,
  type PatientDocument,
  type PatientDocumentCategory,
} from "@/lib/patient-documents";
import {
  canRemoveDocument,
  PatientDocumentService,
  type DocumentActor,
} from "@/services/domain/patient-document-service";
import { documentError, openDocuments } from "./access";

const uuid = z.string().uuid();
const categories = Object.keys(PATIENT_DOCUMENT_CATEGORIES) as [
  PatientDocumentCategory,
  ...PatientDocumentCategory[],
];

const uploadSchema = z
  .object({
    patientId: uuid,
    appointmentId: uuid.nullable(),
    title: z.string().trim().min(1, "Enter a name for the document").max(200),
    category: z.enum(categories),
    notes: z.string().trim().max(1000).nullable(),
  })
  .strict();

function toClient(row: PatientDocumentEntity, actor: DocumentActor): PatientDocument {
  return {
    id: row.id,
    appointmentId: row.appointmentId,
    title: row.title,
    category: row.category,
    notes: row.notes,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    uploadedByName: row.uploadedByName,
    createdAt: row.createdAt.toISOString(),
    canRemove: canRemoveDocument(row, actor),
  };
}

const refuse = (error: string, status = 400) =>
  NextResponse.json({ success: false, error }, { status });

/** The documents on a patient's record, without the files themselves. */
export async function GET(request: NextRequest) {
  try {
    const { clinicId, actor, branchLimit } = await openDocuments(request, "read");
    const patientId = uuid.safeParse(request.nextUrl.searchParams.get("patientId"));
    if (!patientId.success) return refuse("A valid patientId is required");
    const rows = await PatientDocumentService.list(clinicId, patientId.data, branchLimit);
    return NextResponse.json(
      { success: true, documents: rows.map((row) => toClient(row, actor)) },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return documentError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { clinicId, actor, branchLimit } = await openDocuments(request, "draft");
    const tooLarge = `The file is too large. The limit is ${MAX_DOCUMENT_BYTES / (1024 * 1024)} MB.`;
    if (Number(request.headers.get("content-length")) > MAX_DOCUMENT_BYTES + 64 * 1024) {
      return refuse(tooLarge, 413);
    }
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!form || !(file instanceof File) || file.size === 0) return refuse("Choose a file to save");
    if (file.size > MAX_DOCUMENT_BYTES) return refuse(tooLarge, 413);

    const fields = uploadSchema.safeParse({
      patientId: form.get("patientId"),
      appointmentId: form.get("appointmentId") || null,
      title: form.get("title"),
      category: form.get("category"),
      notes: form.get("notes") || null,
    });
    if (!fields.success) {
      return refuse(fields.error.issues[0]?.message || "Check the details of the document");
    }

    const { document, alreadySaved } = await PatientDocumentService.add(
      clinicId,
      { ...fields.data, content: Buffer.from(await file.arrayBuffer()) },
      branchLimit,
      actor
    );
    return NextResponse.json(
      { success: true, document: toClient(document, actor), alreadySaved },
      { status: alreadySaved ? 200 : 201 }
    );
  } catch (error) {
    return documentError(error);
  }
}
