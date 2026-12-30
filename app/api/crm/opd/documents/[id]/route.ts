import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { PatientDocumentService } from "@/services/domain/patient-document-service";
import { documentError, openDocuments } from "../access";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const EXTENSIONS: Record<string, string> = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "application/dicom": "dcm",
};

async function readId(context: RouteContext) {
  const id = z.string().uuid().safeParse((await context.params).id);
  return id.success ? id.data : null;
}

const notFound = () =>
  NextResponse.json({ success: false, error: "Document not found" }, { status: 404 });

/** Opens the file. */
export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const { clinicId, branchLimit } = await openDocuments(request, "read");
    const id = await readId(context);
    if (!id) return notFound();
    const { document, content } = await PatientDocumentService.getFile(clinicId, id, branchLimit);
    const extension = EXTENSIONS[document.mimeType] ?? "bin";
    const base = document.title.replace(/\.(pdf|png|jpe?g|webp|dcm)$/i, "");
    const name = encodeURIComponent(`${base}.${extension}`).replace(/['()*]/g, "");
    const how = document.mimeType === "application/dicom" ? "attachment" : "inline";
    return new NextResponse(new Uint8Array(content), {
      headers: {
        "Content-Type": document.mimeType,
        "Content-Length": String(content.length),
        "Content-Disposition": `${how}; filename="document.${extension}"; filename*=UTF-8''${name}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return documentError(error);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const { clinicId, actor, branchLimit } = await openDocuments(request, "draft");
    const id = await readId(context);
    if (!id) return notFound();
    await PatientDocumentService.remove(clinicId, id, branchLimit, actor);
    return NextResponse.json({ success: true });
  } catch (error) {
    return documentError(error);
  }
}
