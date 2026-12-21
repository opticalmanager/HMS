import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import {
  AppointmentTypeService,
  AppointmentTypeConflictError,
  AppointmentTypeValidationError,
} from "@/services/domain/appointment-type-service";
import {
  createAppointmentTypeSchema,
  updateAppointmentTypeBaseSchema,
} from "@/lib/validations/master-data";

export async function GET(request: NextRequest) {
  try {
    const { clinicId, role } = await requireApiAccess(
      { appointmentType: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const { searchParams } = new URL(request.url);
    const activeOnly = searchParams.get("activeOnly") === "true";
    const branchId = searchParams.get("branchId") || undefined;
    const doctorId = searchParams.get("doctorId") || undefined;

    if (branchId && !z.string().uuid().safeParse(branchId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid branchId UUID query parameter" },
        { status: 400 }
      );
    }
    if (doctorId && !z.string().uuid().safeParse(doctorId).success) {
      return NextResponse.json(
        { success: false, error: "Invalid doctorId UUID query parameter" },
        { status: 400 }
      );
    }

    const list = await AppointmentTypeService.listAppointmentTypes(clinicId, {
      isActiveOnly: activeOnly,
      branchId,
      doctorId,
    });

    return NextResponse.json({
      success: true,
      clinicId,
      role,
      count: list.length,
      appointmentTypes: list,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { appointmentType: ["manage"] },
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

    const parsed = createAppointmentTypeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    try {
      const created = await AppointmentTypeService.createAppointmentType(clinicId, parsed.data);
      return NextResponse.json(
        { success: true, appointmentType: created },
        { status: 201 }
      );
    } catch (err) {
      if (err instanceof AppointmentTypeConflictError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: 409 }
        );
      }
      if (err instanceof AppointmentTypeValidationError) {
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

const updateWithIdSchema = updateAppointmentTypeBaseSchema
  .extend({
    id: z.string().uuid("Invalid appointment type UUID"),
  })
  .refine(
    (data) =>
      data.durationMaxMinutes === null ||
      data.durationMaxMinutes === undefined ||
      data.durationMinutes === undefined ||
      data.durationMaxMinutes >= data.durationMinutes,
    {
      message: "Max duration must be >= base duration",
      path: ["durationMaxMinutes"],
    }
  );

async function handleUpdate(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { appointmentType: ["manage"] },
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

    try {
      const { id, ...updates } = parsed.data;
      const updated = await AppointmentTypeService.updateAppointmentType(clinicId, id, updates);
      if (!updated) {
        return NextResponse.json(
          { success: false, error: "Appointment type not found" },
          { status: 404 }
        );
      }
      return NextResponse.json({ success: true, appointmentType: updated });
    } catch (err) {
      if (err instanceof AppointmentTypeConflictError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: 409 }
        );
      }
      if (err instanceof AppointmentTypeValidationError) {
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

export async function PATCH(request: NextRequest) {
  return handleUpdate(request);
}

export async function PUT(request: NextRequest) {
  return handleUpdate(request);
}

export async function DELETE(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { appointmentType: ["manage"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id || !z.string().uuid().safeParse(id).success) {
      return NextResponse.json(
        { success: false, error: "Valid appointment type UUID ('id' query param) is required" },
        { status: 400 }
      );
    }

    const deactivated = await AppointmentTypeService.deactivateAppointmentType(clinicId, id);
    if (!deactivated) {
      return NextResponse.json(
        { success: false, error: "Appointment type not found" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "Appointment type deactivated successfully",
      appointmentType: deactivated,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
