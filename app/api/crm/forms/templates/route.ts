import { NextResponse, type NextRequest } from "next/server";
import { requireClinicSession, handleAuthError } from "@/lib/auth-guard";
import { FormDomainService } from "@/services/domain/form-service";
import { updateFormTemplateSchema } from "@/lib/validations/forms";

export async function GET(request: NextRequest) {
  try {
    const { clinicId } = await requireClinicSession(
      { clinic: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false }
    );

    const { searchParams } = request.nextUrl;
    const rawCat = searchParams.get("category");
    const category = rawCat === "CONSENT" || rawCat === "FOLLOW_UP" ? rawCat : undefined;
    const activeOnly = searchParams.get("activeOnly") === "1";

    const templates = await FormDomainService.listTemplates(clinicId, {
      category,
      activeOnly,
    });

    return NextResponse.json(
      { success: true, templates },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { clinicId } = await requireClinicSession(
      { clinic: ["update"] },
      { headers: request.headers, redirectIfUnauthorized: false }
    );

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ success: false, error: "Invalid JSON body" }, { status: 400 });
    }

    const parsed = updateFormTemplateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const updated = await FormDomainService.updateTemplate(clinicId, parsed.data.id, {
      isActive: parsed.data.isActive,
      linkedAppointmentTypeCodes: parsed.data.linkedAppointmentTypeCodes,
      title: parsed.data.title,
      description: parsed.data.description,
    });

    if (!updated) {
      return NextResponse.json({ success: false, error: "Template not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, template: updated });
  } catch (error) {
    return handleAuthError(error);
  }
}
