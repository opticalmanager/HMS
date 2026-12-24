import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  requireApiAccess,
  handleAuthError,
  getEffectiveBranchScope,
} from "@/lib/auth-guard";
import {
  AppointmentDomainService,
  SlotConflictError,
  SlotBlockedError,
  AppointmentReferenceError,
  SchedulingRuleError,
} from "@/services/domain/appointment-service";
import { NotificationDomainService } from "@/services/domain/notification-service";
import { FormDomainService } from "@/services/domain/form-service";

import { bookingChannels, referralSources } from "@/lib/validations/intake-waitlist";

const createAppointmentSchema = z
  .object({
    patientId: z.string().uuid("Invalid patient UUID"),
    doctorId: z.string().uuid("Invalid doctor UUID"),
    branchId: z.string().uuid("Invalid branch UUID").nullable().optional(),
    appointmentTypeId: z.string().uuid("Invalid appointment type UUID").nullable().optional(),
    durationMinutes: z.number().int().min(5).max(240).nullable().optional(),
    durationOverrideReason: z.string().trim().nullable().optional(),
    hasReferral: z.boolean().optional(),
    referralSource: z.enum(referralSources).nullable().optional(),
    referringDoctorName: z.string().trim().nullable().optional(),
    referringClinicName: z.string().trim().nullable().optional(),
    referralNotes: z.string().trim().nullable().optional(),
    communicationConsent: z.boolean().optional(),
    sendConsentForm: z.boolean().optional(),
    consentFormTemplateId: z.string().uuid("Invalid consent template UUID").nullable().optional(),
    approveImmediately: z.boolean().optional(),
    isWalkIn: z.boolean().optional(),
    department: z.string().min(1, "Department is required"),
    appointmentDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Format: YYYY-MM-DD")
      .optional(),
    timeSlot: z.string().min(1, "Time slot is required").optional(),
    slotStart: z.string().datetime({ offset: true }).or(z.date()).optional().nullable(),
    slotEnd: z.string().datetime({ offset: true }).or(z.date()).optional().nullable(),
    source: z.enum(["WEB", "WHATSAPP", "VOICE_DOGRAH"]).default("WEB"),
    bookingChannel: z.enum(bookingChannels).optional(),
    visitType: z.enum(["ON_CENTRE", "TELECOMMUNICATION"]).optional().default("ON_CENTRE"),
    enquiryTicketId: z.string().uuid("Invalid enquiry ticket UUID").nullable().optional(),
    waitlistEntryId: z.string().uuid("Invalid waitlist entry UUID").nullable().optional(),
    carePlanId: z.string().uuid("Invalid care plan UUID").nullable().optional(),
    idempotencyKey: z.string().trim().min(1).optional().nullable(),
    priority: z.enum(["normal", "urgent", "emergency"]).default("normal"),
    chiefComplaints: z.string().optional().nullable(),
    sessionNotes: z.string().trim().max(1000).nullable().optional(),
    consultationFee: z.string().or(z.number()).transform((v) => String(v)).default("500.00"),
    sessions: z
      .array(
        z.object({
          appointmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format: YYYY-MM-DD"),
          timeSlot: z.string().min(1, "Time slot is required"),
          slotStart: z.string().datetime({ offset: true }).or(z.date()).optional().nullable(),
          slotEnd: z.string().datetime({ offset: true }).or(z.date()).optional().nullable(),
          doctorId: z.string().uuid("Invalid doctor UUID").optional(),
          appointmentTypeId: z
            .string()
            .uuid("Invalid appointment type UUID")
            .nullable()
            .optional(),
          durationMinutes: z.number().int().min(5).max(240).nullable().optional(),
          durationOverrideReason: z.string().trim().nullable().optional(),
          department: z.string().trim().min(1).optional(),
          sessionNotes: z.string().trim().max(1000).nullable().optional(),
        })
      )
      .min(2)
      .max(30)
      .optional(),
  })
  .superRefine((data, ctx) => {
    const hasSessions = Array.isArray(data.sessions) && data.sessions.length > 0;
    if (hasSessions) return;
    if (!data.appointmentDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["appointmentDate"],
        message: "Appointment date is required",
      });
    }
    if (!data.timeSlot) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["timeSlot"],
        message: "Time slot is required",
      });
    }
  });

export async function GET(request: NextRequest) {
  try {
    const { clinicId, role, user } = await requireApiAccess(
      { appointment: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const { searchParams } = new URL(request.url);
    const doctorId = searchParams.get("doctorId") || undefined;
    const branchId = searchParams.get("branchId") || undefined;
    const patientId = searchParams.get("patientId") || undefined;
    const status = searchParams.get("status") || undefined;
    const appointmentDate = searchParams.get("date") || undefined;
    const startDate = searchParams.get("startDate") || undefined;
    const endDate = searchParams.get("endDate") || undefined;
    const seriesId = searchParams.get("seriesId") || undefined;
    const sortParam = searchParams.get("sort");
    const sort = sortParam === "token" || sortParam === "recent" ? sortParam : undefined;
    const limit = searchParams.get("limit") ? parseInt(searchParams.get("limit")!, 10) : 200;

    if (doctorId && doctorId !== "all" && !z.string().uuid().safeParse(doctorId).success) {
      return NextResponse.json({ success: false, error: "Invalid doctorId UUID" }, { status: 400 });
    }
    if (branchId && branchId !== "all" && !z.string().uuid().safeParse(branchId).success) {
      return NextResponse.json({ success: false, error: "Invalid branchId UUID" }, { status: 400 });
    }
    if (patientId && !z.string().uuid().safeParse(patientId).success) {
      return NextResponse.json({ success: false, error: "Invalid patientId UUID" }, { status: 400 });
    }
    if (seriesId && !z.string().uuid().safeParse(seriesId).success) {
      return NextResponse.json({ success: false, error: "Invalid seriesId UUID" }, { status: 400 });
    }

    const scope = await getEffectiveBranchScope(clinicId, user.id, role);

    // Strict tenant isolation + branch-scope isolation: Single Domain Service Layer
    const data = await AppointmentDomainService.listAppointments(clinicId, {
      doctorId,
      branchId,
      allowedBranchIds: scope.isRestricted ? scope.allowedBranchIds : undefined,
      patientId,
      status,
      appointmentDate,
      startDate,
      endDate,
      seriesId,
      limit,
      sort,
    });

    return NextResponse.json({
      success: true,
      clinicId,
      role,
      count: data.length,
      appointments: data,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { clinicId, role, user } = await requireApiAccess(
      { appointment: ["create"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname, control: "canManageAppointments" }
    );
    const scope = await getEffectiveBranchScope(clinicId, user.id, role);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON request body" },
        { status: 400 }
      );
    }
    const parsed = createAppointmentSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    if (
      scope.isRestricted &&
      parsed.data.branchId &&
      !scope.allowedBranchIds.includes(parsed.data.branchId)
    ) {
      return NextResponse.json(
        { success: false, error: "Forbidden: You do not have access to book in this branch" },
        { status: 403 }
      );
    }

    try {
      const { sessions, sendConsentForm, consentFormTemplateId, ...singleInput } = parsed.data;

      if (sessions && sessions.length > 0) {
        const seriesResult = await AppointmentDomainService.createRecurringAppointments(
          clinicId,
          singleInput,
          sessions,
          {
            userId: user.id,
            role,
            userEmail: user.email,
          }
        );

        const firstSeriesAppointment = seriesResult.appointments[0];
        if (
          !seriesResult.isDuplicate &&
          firstSeriesAppointment &&
          firstSeriesAppointment.approvalStatus === "APPROVED"
        ) {
          void NotificationDomainService.sendAppointmentApprovalWhatsAppNotifications({
            organizationId: clinicId,
            appointmentId: firstSeriesAppointment.id,
          }).catch((err) => {
            console.warn("[WHATSAPP_APPROVAL_NOTIFY_DEFERRED]", err);
          });
        }

        // Send only 1 consent form link for the entire recurring therapy series
        if (!seriesResult.isDuplicate && sendConsentForm && firstSeriesAppointment) {
          void (async () => {
            const matchedTpl = await FormDomainService.resolveConsentTemplateForBooking(
              clinicId,
              {
                patientId: singleInput.patientId,
                appointmentTypeId: singleInput.appointmentTypeId ?? null,
                department: singleInput.department,
                explicitTemplateId: consentFormTemplateId ?? null,
              }
            );
            if (!matchedTpl) return;
            await FormDomainService.createAndSendSubmission(clinicId, {
              templateId: matchedTpl.id,
              patientId: singleInput.patientId,
              appointmentId: firstSeriesAppointment.id,
              branchId: singleInput.branchId ?? null,
              seriesId: seriesResult.seriesId ?? null,
              sentByUserId: user.id,
              sendWhatsapp: true,
              sendOnApproval: firstSeriesAppointment.approvalStatus !== "APPROVED",
            });
          })().catch((err) => {
            console.warn("[CONSENT_FORM_DISPATCH_DEFERRED]", err);
          });
        }

        void NotificationDomainService.dispatchPendingOutboxEvents({
          organizationId: clinicId,
          batchSize: 20,
        }).catch((err) => {
          console.warn("[OUTBOX_DISPATCH_DEFERRED]", err);
        });

        return NextResponse.json(
          {
            success: true,
            appointment: firstSeriesAppointment,
            appointments: seriesResult.appointments,
            seriesId: seriesResult.seriesId,
            count: seriesResult.appointments.length,
            duplicate: seriesResult.isDuplicate,
          },
          { status: seriesResult.isDuplicate ? 200 : 201 }
        );
      }

      // Concurrency locks, branch scheduling rules, slot blocks & idempotency managed by single domain service
      if (!singleInput.appointmentDate || !singleInput.timeSlot) {
        return NextResponse.json(
          {
            success: false,
            error: "Validation failed",
            details: {
              appointmentDate: singleInput.appointmentDate ? [] : ["Appointment date is required"],
              timeSlot: singleInput.timeSlot ? [] : ["Time slot is required"],
            },
          },
          { status: 400 }
        );
      }

      const singlePayload = {
        ...singleInput,
        appointmentDate: singleInput.appointmentDate,
        timeSlot: singleInput.timeSlot,
      };

      const result = await AppointmentDomainService.createAppointment(clinicId, singlePayload, {
        userId: user.id,
        role,
        userEmail: user.email,
      });

      // Trigger non-blocking WhatsApp patient + doctor notifications when appointment is already approved (incl. walk-ins)
      if (!result.isDuplicate && result.appointment.approvalStatus === "APPROVED") {
        void NotificationDomainService.sendAppointmentApprovalWhatsAppNotifications({
          organizationId: clinicId,
          appointmentId: result.appointment.id,
        }).catch((err) => {
          console.warn("[WHATSAPP_APPROVAL_NOTIFY_DEFERRED]", err);
        });
      }

      // Non-blocking Consent Form dispatch (queued with sendOnApproval if pending doctor approval)
      if (!result.isDuplicate && sendConsentForm) {
        void (async () => {
          const matchedTpl = await FormDomainService.resolveConsentTemplateForBooking(
            clinicId,
            {
              patientId: singleInput.patientId,
              appointmentTypeId: singleInput.appointmentTypeId ?? null,
              department: singleInput.department,
              explicitTemplateId: consentFormTemplateId ?? null,
            }
          );
          if (!matchedTpl) return;
          await FormDomainService.createAndSendSubmission(clinicId, {
            templateId: matchedTpl.id,
            patientId: singleInput.patientId,
            appointmentId: result.appointment.id,
            branchId: singleInput.branchId ?? null,
            sentByUserId: user.id,
            sendWhatsapp: true,
            sendOnApproval: result.appointment.approvalStatus !== "APPROVED",
          });
        })().catch((err) => {
          console.warn("[CONSENT_FORM_DISPATCH_DEFERRED]", err);
        });
      }

      // Trigger non-blocking Hermes WhatsApp outbox dispatch after DB commit
      void NotificationDomainService.dispatchPendingOutboxEvents({
        organizationId: clinicId,
        batchSize: 10,
      }).catch((err) => {
        console.warn("[OUTBOX_DISPATCH_DEFERRED]", err);
      });

      return NextResponse.json(
        {
          success: true,
          appointment: result.appointment,
          duplicate: result.isDuplicate ?? false,
        },
        { status: result.isDuplicate ? 200 : 201 }
      );
    } catch (err: unknown) {
      if (err instanceof SlotConflictError || err instanceof SlotBlockedError) {
        return NextResponse.json(
          {
            success: false,
            error: err.message,
            code: err.code,
            suggestedSlots: err.suggestedSlots,
            alternateBranches: err.alternateBranches,
          },
          { status: 409 }
        );
      }
      if (err instanceof SchedulingRuleError) {
        return NextResponse.json(
          {
            success: false,
            error: err.message,
            code: err.code,
            suggestedSlots: err.suggestedSlots,
            alternateBranches: err.alternateBranches,
          },
          { status: err.status }
        );
      }
      if (err instanceof AppointmentReferenceError) {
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
