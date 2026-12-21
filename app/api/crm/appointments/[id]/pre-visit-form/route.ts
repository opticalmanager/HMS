import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import { preVisitFormSubmissionSchema } from "@/lib/validations/intake-waitlist";
import {
  AppointmentDomainService,
  SchedulingRuleError,
} from "@/services/domain/appointment-service";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const { clinicId } = await requireApiAccess(
      { appointment: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json(
        { success: false, error: "Invalid appointment UUID" },
        { status: 400 }
      );
    }

    const apt = await AppointmentDomainService.getAppointmentById(clinicId, id);
    if (!apt) {
      return NextResponse.json(
        { success: false, error: "Appointment not found", code: "NOT_FOUND" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      preVisitFormStatus: apt.preVisitFormStatus,
      preVisitFormSentAt: apt.preVisitFormSentAt,
      preVisitFormSubmittedAt: apt.preVisitFormSubmittedAt,
      preVisitFormDataJson: apt.preVisitFormDataJson,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const { clinicId, role, user } = await requireApiAccess(
      { appointment: ["update"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json(
        { success: false, error: "Invalid appointment UUID" },
        { status: 400 }
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON request body" },
        { status: 400 }
      );
    }

    const parsed = preVisitFormSubmissionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    try {
      const { token, ...formData } = parsed.data;
      const updated = await AppointmentDomainService.submitPreVisitForm(clinicId, id, {
        token,
        data: formData,
        actor: {
          userId: user.id,
          role,
          userEmail: user.email,
        },
      });
      if (!updated) {
        return NextResponse.json(
          { success: false, error: "Appointment not found", code: "NOT_FOUND" },
          { status: 404 }
        );
      }

      return NextResponse.json({
        success: true,
        appointment: updated,
      });
    } catch (err) {
      if (err instanceof SchedulingRuleError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: err.status }
        );
      }
      throw err;
    }
  } catch (error) {
    return handleAuthError(error);
  }
}
