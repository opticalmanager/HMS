import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  requireApiAccess,
  handleAuthError,
  ForbiddenError,
  getEffectiveBranchScope,
} from "@/lib/auth-guard";
import { DoctorService, DoctorReferenceError } from "@/services/domain/doctor-service";
import { createDoctorSchema, updateDoctorSchema } from "@/lib/validations/master-data";

export async function GET(request: NextRequest) {
  try {
    const { clinicId, role, user } = await requireApiAccess(
      { clinic: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const { searchParams } = new URL(request.url);
    const includeAssignments = searchParams.get("includeAssignments") === "true";
    const includeInactive = searchParams.get("includeInactive") === "true";
    const branchId = searchParams.get("branchId") || undefined;
    const appointmentTypeId = searchParams.get("appointmentTypeId") || undefined;

    if (branchId && !z.string().uuid().safeParse(branchId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid branchId UUID query parameter" },
        { status: 400 }
      );
    }
    if (appointmentTypeId && !z.string().uuid().safeParse(appointmentTypeId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid appointmentTypeId UUID query parameter" },
        { status: 400 }
      );
    }

    const scope = await getEffectiveBranchScope(clinicId, user.id, role);
    if (scope.isRestricted) {
      if (scope.allowedBranchIds.length === 0) {
        return NextResponse.json({
          success: true,
          clinicId,
          role,
          count: 0,
          doctors: [],
        });
      }
      if (branchId && !scope.allowedBranchIds.includes(branchId)) {
        return NextResponse.json({
          success: true,
          clinicId,
          role,
          count: 0,
          doctors: [],
        });
      }
    }

    if (includeAssignments || branchId || appointmentTypeId || scope.isRestricted) {
      const allDocs = await DoctorService.listDoctorsWithAssignments(clinicId, {
        isActiveOnly: !includeInactive,
        branchId,
        appointmentTypeId,
      });

      const docList = scope.isRestricted
        ? allDocs.filter((doc) =>
            doc.branchAssignments.some(
              (a) =>
                scope.allowedBranchIds.includes(a.branchId) &&
                a.isActive &&
                a.assignmentMode !== "UNAVAILABLE"
            )
          )
        : allDocs;

      return NextResponse.json(
        {
          success: true,
          clinicId,
          role,
          count: docList.length,
          doctors: docList,
        },
        {
          headers: {
            "Cache-Control": "private, no-store",
            Vary: "Cookie",
          },
        }
      );
    }

    const docList = await DoctorService.listDoctors(clinicId, {
      isActiveOnly: !includeInactive,
    });

    return NextResponse.json(
      {
        success: true,
        clinicId,
        role,
        count: docList.length,
        doctors: docList,
      },
      {
        headers: {
          "Cache-Control": "private, no-store",
          Vary: "Cookie",
        },
      }
    );
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { branch: ["manage"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON request body" },
        { status: 400 }
      );
    }

    const parsed = createDoctorSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    try {
      const created = await DoctorService.createDoctor(clinicId, parsed.data);
      return NextResponse.json({ success: true, doctor: created }, { status: 201 });
    } catch (err) {
      if (err instanceof DoctorReferenceError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: 400 }
        );
      }
      throw err;
    }
  } catch (error) {
    return handleAuthError(error);
  }
}

const updateWithIdSchema = updateDoctorSchema.extend({
  id: z.string().uuid("Invalid doctor UUID"),
});

export async function PATCH(request: NextRequest) {
  try {
    const { clinicId, role, user } = await requireApiAccess(
      { schedule: ["manage_own"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON request body" },
        { status: 400 }
      );
    }

    const parsed = updateWithIdSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    if (role === "doctor") {
      const ownDoc = await DoctorService.getDoctorByUserId(clinicId, user.id);
      if (!ownDoc || ownDoc.id !== parsed.data.id) {
        throw new ForbiddenError("Doctors may only modify their own practitioner profile");
      }
    }

    try {
      const { id, ...updates } = parsed.data;
      const updated = await DoctorService.updateDoctor(clinicId, id, updates);
      if (!updated) {
        return NextResponse.json(
          { success: false, error: "Practitioner not found" },
          { status: 404 }
        );
      }
      return NextResponse.json({ success: true, doctor: updated });
    } catch (err) {
      if (err instanceof DoctorReferenceError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: 400 }
        );
      }
      throw err;
    }
  } catch (error) {
    return handleAuthError(error);
  }
}
