import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handleAuthError, requireOpdAccess } from "@/lib/auth-guard";
import { addAllergies, formatAllergy, isRealAllergy, isSameAllergen } from "@/lib/allergies";
import { PatientDomainError, PatientDomainService } from "@/services/domain/patient-service";

const patientIdSchema = z.string().uuid();

const addSchema = z
  .object({
    patientId: patientIdSchema,
    allergen: z.string().trim().min(1).max(120).refine(isRealAllergy, "Enter the substance"),
    allergyType: z.enum(["drug", "food", "environmental", "contact"]),
    severity: z.enum(["mild", "moderate", "severe"]),
    reaction: z.string().trim().max(300).optional(),
  })
  .strict();

const removeSchema = z
  .object({ patientId: patientIdSchema, allergy: z.string().min(1).max(600) })
  .strict();

const accessOptions = (request: NextRequest) => ({
  headers: request.headers,
  redirectIfUnauthorized: false,
  pathname: request.nextUrl.pathname,
});

function toErrorResponse(error: unknown) {
  if (error instanceof PatientDomainError) {
    return NextResponse.json(
      { success: false, error: error.message, code: error.code },
      { status: error.status }
    );
  }
  return handleAuthError(error);
}

const invalid = (error: z.ZodError) =>
  NextResponse.json(
    { success: false, error: "Validation failed", details: error.flatten() },
    { status: 400 }
  );

/** The allergies on the patient's record, as shown in the OPD allergy pop-up. */
export async function GET(request: NextRequest) {
  try {
    const { clinicId, branchLimit, user, role } = await requireOpdAccess("read", accessOptions(request));
    const patientId = patientIdSchema.safeParse(request.nextUrl.searchParams.get("patientId"));
    if (!patientId.success) return invalid(patientId.error);
    const allergies = await PatientDomainService.updateAllergies(
      clinicId,
      patientId.data,
      (current) => current,
      branchLimit,
      { userId: user.id, role, userEmail: user.email }
    );
    return NextResponse.json({ success: true, allergies });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { clinicId, branchLimit, user, role } = await requireOpdAccess("draft", accessOptions(request));
    const body = addSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return invalid(body.error);
    const { patientId, ...details } = body.data;
    const entry = formatAllergy(details);
    let alreadyListed = false;
    const allergies = await PatientDomainService.updateAllergies(
      clinicId,
      patientId,
      (current) => {
        alreadyListed = current.some((known) => isSameAllergen(known, entry));
        return alreadyListed ? current : addAllergies(current, [entry]);
      },
      branchLimit,
      { userId: user.id, role, userEmail: user.email }
    );
    if (alreadyListed) {
      return NextResponse.json(
        {
          success: false,
          error: `${details.allergen} is already on this patient's record.`,
          code: "ALREADY_LISTED",
          allergies,
        },
        { status: 409 }
      );
    }
    return NextResponse.json({ success: true, allergies }, { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { clinicId, branchLimit, user, role } = await requireOpdAccess("draft", accessOptions(request));
    const body = removeSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return invalid(body.error);
    const allergies = await PatientDomainService.updateAllergies(
      clinicId,
      body.data.patientId,
      (current) => current.filter((entry) => entry !== body.data.allergy),
      branchLimit,
      { userId: user.id, role, userEmail: user.email }
    );
    return NextResponse.json({ success: true, allergies });
  } catch (error) {
    return toErrorResponse(error);
  }
}
