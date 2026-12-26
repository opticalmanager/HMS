import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError, getEffectiveBranchScope, getStaffAccessContext } from "@/lib/auth-guard";
import { validateAiInput } from "@/modules/ai/guardrails";
import { defaultChatOrchestrator, type CopilotStreamEvent } from "@/modules/ai/copilot/chat-orchestrator";
import { OPD_WORKUP_REASONS } from "@/lib/validations/opd-workup";

export const maxDuration = 60;

const chatSchema = z.object({
  message: z.string().min(1, "Message cannot be empty").max(2000, "Message exceeds limit"),
  patientId: z.string().uuid().optional().nullable(),
  appointmentId: z.string().uuid().optional().nullable(),
  doctorId: z.string().uuid().optional().nullable(),
  branchId: z.string().uuid().optional().nullable(),
  activeDraft: z
    .object({
      chiefComplaint: z.string().optional(),
      symptoms: z.array(z.string()).optional(),
      diagnosis: z.string().optional(),
      clinicalAdvice: z.string().optional(),
      followUpDays: z.number().nullable().optional(),
      followUpInstructions: z.string().optional(),
      medicines: z
        .array(
          z.object({
            brandName: z.string().optional(),
            dosage: z.string().optional(),
            frequency: z.string().optional(),
            durationDays: z.number().optional(),
          })
        )
        .optional(),
      therapies: z
        .array(
          z.object({
            therapyName: z.string().optional(),
            frequency: z.string().optional(),
            duration: z.string().optional(),
          })
        )
        .optional(),
      billableItems: z
        .array(
          z.object({
            description: z.string().optional(),
            quantity: z.number().optional(),
            amount: z.number().optional(),
          })
        )
        .optional(),
      isApproved: z.boolean().optional(),
    })
    .optional()
    .nullable(),
  pageContext: z
    .object({
      pathname: z.string().max(200),
      pageLabel: z.string().max(80).optional(),
      activeAppointmentId: z.string().uuid().optional().nullable(),
      activePatientId: z.string().uuid().optional().nullable(),
      activePatientName: z.string().max(160).optional().nullable(),
      activeWorkupReason: z.enum(OPD_WORKUP_REASONS).optional().nullable(),
      availableWorkupReasons: z.array(z.enum(OPD_WORKUP_REASONS)).optional(),
      activeWorkupSummary: z.record(z.string(), z.unknown()).optional().nullable(),
      activeBranchId: z.string().uuid().optional().nullable(),
      activeWorkupStatus: z.enum(["DRAFT", "FINALIZED"]).optional().nullable(),
      dirtyWorkups: z.array(z.enum(OPD_WORKUP_REASONS)).optional(),
      openModal: z.enum(["rx", "billing", "print"]).optional().nullable(),
      filledFieldKeys: z.array(z.string().max(120)).max(200).optional(),
      moduleState: z
        .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))
        .optional(),
    })
    .optional()
    .nullable(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string(),
      })
    )
    .optional(),
});

export async function POST(request: NextRequest) {
  try {
    const { clinicId, user, role } = await requireApiAccess(
      { clinic: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname, control: "canUseAiCopilot" }
    );
    const [branchScope, staffAccess] = await Promise.all([
      getEffectiveBranchScope(clinicId, user.id, role),
      getStaffAccessContext(clinicId, user.id, role),
    ]);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON body" },
        { status: 400 }
      );
    }

    const parsed = chatSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    // Guardrail against Prompt Injection
    const guardrailCheck = validateAiInput(parsed.data.message, "WEB_COPILOT");
    if (!guardrailCheck.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: "Your message was blocked by AI safety guardrails: Prompt injection detected.",
          code: "AI_PROMPT_BLOCKED",
          reason: guardrailCheck.reason,
        },
        { status: 400 }
      );
    }

    const eventStream = defaultChatOrchestrator.streamChat({
      organizationId: clinicId,
      branchId: parsed.data.branchId ?? null,
      allowedBranchIds: branchScope.isRestricted ? branchScope.allowedBranchIds : undefined,
      actorUserId: user.id,
      actorRole: role,
      allowedPages: staffAccess.allowedPages,
            staffAccess: { role, ...staffAccess },
      pageContext: parsed.data.pageContext ?? null,
      userMessage: parsed.data.message,
      patientId: parsed.data.patientId,
      appointmentId: parsed.data.appointmentId,
      doctorId: parsed.data.doctorId,
      activeDraft: parsed.data.activeDraft ?? null,
      history: parsed.data.history,
    });

    const encoder = new TextEncoder();
    const readable = new ReadableStream({
      async start(controller) {
        try {
          for await (const event of eventStream) {
            const line = JSON.stringify(event) + "\n";
            controller.enqueue(encoder.encode(line));
          }
          controller.close();
        } catch (err: any) {
          const errEvent: CopilotStreamEvent = {
            type: "error",
            message: err?.message || "Stream failed unexpectedly",
          };
          controller.enqueue(encoder.encode(JSON.stringify(errEvent) + "\n"));
          controller.close();
        }
      },
    });

    return new Response(readable, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
