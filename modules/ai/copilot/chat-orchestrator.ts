import "server-only";
import { eq, and, inArray } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { appointments } from "@/db/schema/appointments";
import { appointmentTypes } from "@/db/schema/appointment-types";
import { patients } from "@/db/schema/patients";
import { doctors } from "@/db/schema/doctors";
import { clinicProfiles } from "@/db/schema/clinic-profiles";
import { member, user } from "@/db/schema/auth";
import { staffAccessControls, staffProfiles } from "@/db/schema/staff";
import { describeEvaError } from "@/lib/eva/errors";
import { isPatientMentioned } from "@/lib/eva/patient-match";
import { inferWorkupReasonFromAppointmentType } from "@/lib/validations/opd-workup";
import { defaultLlmClient, LlmClient } from "../llm-client";
import { DOCTOR_COPILOT_CHAT_PROMPT_V1 } from "../prompts";
import type { ClinicRole } from "@/lib/auth-permissions";
import { limitContextToAccess, type EvaAccessSnapshot } from "./access-policy";
import { buildScreenValuesSection } from "./voice-planner";
import {
  executeCopilotTool,
  getAuthorizedToolPromptList,
  type CopilotActionCardType,
  type CopilotContextData,
  type CopilotDraftPatch,
  type EvaPageAction,
  type EvaPageContext,
} from "./tool-registry";

export type { CopilotActionCardType, CopilotDraftPatch, EvaPageAction, EvaPageContext };

export type CopilotStreamEvent =
  | { type: "status"; status: string }
  | { type: "token"; text: string }
  | {
      type: "action_card";
      cardType: CopilotActionCardType;
      payload: Record<string, unknown>;
    }
  | {
      type: "draft_patch";
      patch: CopilotDraftPatch;
      summary: string;
    }
  | {
      type: "page_action";
      action: EvaPageAction;
    }
  | { type: "error"; message: string }
  | { type: "done" };

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface ActiveDraftSnapshot {
  chiefComplaint?: string;
  symptoms?: string[];
  diagnosis?: string;
  clinicalAdvice?: string;
  followUpDays?: number | null;
  followUpInstructions?: string;
  medicines?: Array<{
    brandName?: string;
    dosage?: string;
    frequency?: string;
    durationDays?: number;
  }>;
  therapies?: Array<{
    therapyName?: string;
    frequency?: string;
    duration?: string;
  }>;
  billableItems?: Array<{
    description?: string;
    quantity?: number;
    amount?: number;
  }>;
  isApproved?: boolean;
}

export interface RunChatOptions {
  organizationId: string;
  branchId?: string | null;
  allowedBranchIds?: string[];
  actorUserId: string;
  actorRole: ClinicRole;
  allowedPages?: string[];
  staffAccess?: EvaAccessSnapshot | null;
  pageContext?: EvaPageContext | null;
  userMessage: string;
  patientId?: string | null;
  appointmentId?: string | null;
  doctorId?: string | null;
  activeDraft?: ActiveDraftSnapshot | null;
  history?: ChatMessage[];
  signal?: AbortSignal;
}

export interface ParsedToolCall {
  tool: string;
  args: Record<string, unknown>;
}

const MAX_TOOLS_PER_REPLY = 8;

/** Every tool block of one reply, in order, so one message can fill several forms. */
export function parseToolCalls(text: string): ParsedToolCall[] {
  const blocks = text?.match(/```(?:json)?\s*\{[\s\S]*?\}\s*```/g) ?? [];
  const calls = blocks.map(parseToolCall).filter((c): c is ParsedToolCall => c !== null);
  if (calls.length > 0) return calls.slice(0, MAX_TOOLS_PER_REPLY);
  const single = parseToolCall(text);
  return single ? [single] : [];
}

export function parseToolCall(text: string): ParsedToolCall | null {
  if (!text) return null;

  // 1. Markdown codeblock ```json { "tool": ... } ```
  const codeBlockRegex = /```(?:json)?\s*(\{[\s\S]*?\})\s*```/;
  const match = codeBlockRegex.exec(text);
  if (match) {
    try {
      const obj = JSON.parse(match[1]) as { tool?: unknown; args?: unknown };
      if (obj && typeof obj.tool === "string") {
        return {
          tool: obj.tool,
          args: (obj.args && typeof obj.args === "object" ? obj.args : {}) as Record<string, unknown>,
        };
      }
    } catch {
      // ignore malformed JSON
    }
  }

  // 2. Direct JSON containing "tool" key
  const rawJsonRegex = /(\{[\s\S]*?"tool"\s*:\s*"[^"]+"[\s\S]*?\})/;
  const rawMatch = rawJsonRegex.exec(text);
  if (rawMatch) {
    try {
      const obj = JSON.parse(rawMatch[1]) as { tool?: unknown; args?: unknown };
      if (obj && typeof obj.tool === "string") {
        return {
          tool: obj.tool,
          args: (obj.args && typeof obj.args === "object" ? obj.args : {}) as Record<string, unknown>,
        };
      }
    } catch {
      // ignore malformed JSON
    }
  }

  return null;
}

export type ContextTier = "fast" | "standard" | "full";

const CONTEXT_CACHE_TTL_MS = 5 * 60 * 1000;

interface CachedClinicMeta {
  timezone: string;
  expiresAt: number;
}

interface CachedLinkedDoctor {
  linkedDoctorId: string | null;
  doctor: CopilotContextData["doctor"];
  expiresAt: number;
}

const clinicMetaCache = new Map<string, CachedClinicMeta>();
const linkedDoctorCache = new Map<string, CachedLinkedDoctor>();

export function invalidateClinicContextCache(organizationId?: string): void {
  if (organizationId) {
    clinicMetaCache.delete(organizationId);
  } else {
    clinicMetaCache.clear();
  }
}

export function invalidateLinkedDoctorCache(organizationId?: string, actorUserId?: string): void {
  if (organizationId && actorUserId) {
    linkedDoctorCache.delete(`${organizationId}:${actorUserId}`);
  } else if (organizationId) {
    const prefix = `${organizationId}:`;
    for (const key of linkedDoctorCache.keys()) {
      if (key.startsWith(prefix)) linkedDoctorCache.delete(key);
    }
  } else {
    linkedDoctorCache.clear();
  }
}

const FULL_CONTEXT_HINT_RE =
  /\b(switch|select|patients?|token|arrived|next|queue|appointments?|schedule|slots?|book|reschedule|cancel|block|notify|tag|@|staff|reception|doctor|enquiry|enquiries|waitlist|summary|report|invoices?|pending bills?|navigate|open\s+(?:dashboard|appointments|patients|billing|inventory|reports|whatsapp|staff|settings|audit|notifications))\b/i;

/**
 * Selects the minimum DB context tier for a voice/sticky command:
 * - `"fast"` (Tier 0): on /opd with active patient & draft workup, no queue/staff hint.
 * - `"standard"` (Tier 1): general navigation, patient selection, or lightweight queue lookup.
 */
export function selectVoiceContextTier(
  pageContext?: EvaPageContext | null,
  textHint?: string | null
): "fast" | "standard" {
  if (textHint && FULL_CONTEXT_HINT_RE.test(textHint)) {
    return "standard";
  }
  const onOpd = Boolean(pageContext?.pathname?.startsWith("/opd"));
  const hasActivePatient = Boolean(pageContext?.activePatientId);
  const hasActiveWorkup = Boolean(pageContext?.activeWorkupReason);
  const isDraft = pageContext?.activeWorkupStatus !== "FINALIZED";
  if (onOpd && hasActivePatient && hasActiveWorkup && isDraft) {
    return "fast";
  }
  const onModulePage = Boolean(
    pageContext?.pathname?.startsWith("/appointments") ||
      pageContext?.pathname?.startsWith("/patients") ||
      pageContext?.pathname?.startsWith("/billing") ||
      pageContext?.pathname?.startsWith("/inventory")
  );
  if (onModulePage) {
    return "fast";
  }
  return "standard";
}

export class ChatOrchestrator {
  private llmClient: LlmClient;

  constructor(llmClient?: LlmClient) {
    this.llmClient = llmClient || defaultLlmClient;
  }

  /**
   * Preloads tiered, org + branch-scoped context for Eva AI:
   * - `"fast"`: cached clinic timezone + cached linkedDoctor + optional single-row patient lookup (0 queue/staff queries).
   * - `"standard"`: `"fast"` + lightweight today's queue projection (0 staff queries).
   * - `"full"`: complete context including full staff directory (default for `/chat` & `/dashboard/copilot`).
   */
  async buildContext(options: {
    /** Limits the loaded context to what this person's Staff Access lets them see. */
    staffAccess?: EvaAccessSnapshot | null;
    organizationId: string;
    branchId?: string | null;
    allowedBranchIds?: string[];
    patientId?: string | null;
    appointmentId?: string | null;
    doctorId?: string | null;
    actorUserId?: string | null;
    tier?: ContextTier;
    skipPatientLookup?: boolean;
  }): Promise<CopilotContextData> {
    const {
      organizationId,
      branchId,
      allowedBranchIds,
      patientId,
      appointmentId,
      doctorId,
      actorUserId,
      tier = "full",
      skipPatientLookup = false,
    } = options;

    const now = Date.now();
    let timezone = "Asia/Kolkata";
    const cachedClinic = clinicMetaCache.get(organizationId);
    if (cachedClinic && cachedClinic.expiresAt > now) {
      timezone = cachedClinic.timezone;
    } else {
      const [clinicProfile] = await db
        .select({ timezone: clinicProfiles.timezone })
        .from(clinicProfiles)
        .where(eq(clinicProfiles.organizationId, organizationId))
        .limit(1);
      timezone = clinicProfile?.timezone || "Asia/Kolkata";
      clinicMetaCache.set(organizationId, {
        timezone,
        expiresAt: now + CONTEXT_CACHE_TTL_MS,
      });
    }

    const todayDateStr = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

    // Queue lookup: skipped on Tier 0 ("fast")
    let queueRows: CopilotContextData["queue"] = [];
    if (tier !== "fast") {
      const queueConditions = [
        eq(appointments.organizationId, organizationId),
        eq(appointments.appointmentDate, todayDateStr),
      ];
      if (allowedBranchIds) {
        queueConditions.push(inArray(appointments.branchId, allowedBranchIds));
      }
      if (branchId && (!allowedBranchIds || allowedBranchIds.includes(branchId))) {
        queueConditions.push(eq(appointments.branchId, branchId));
      }
      if (doctorId) {
        queueConditions.push(eq(appointments.doctorId, doctorId));
      }

      const rows = await db
        .select({
          id: appointments.id,
          tokenNumber: appointments.tokenNumber,
          status: appointments.status,
          timeSlot: appointments.timeSlot,
          chiefComplaints: appointments.chiefComplaints,
          patientId: appointments.patientId,
          patientName: patients.fullName,
          patientUhid: patients.uhid,
          doctorId: appointments.doctorId,
          doctorName: doctors.fullName,
          department: appointments.department,
          typeCode: appointmentTypes.code,
          typeName: appointmentTypes.name,
        })
        .from(appointments)
        .leftJoin(patients, eq(appointments.patientId, patients.id))
        .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
        .leftJoin(
          appointmentTypes,
          and(
            eq(appointments.appointmentTypeId, appointmentTypes.id),
            eq(appointmentTypes.organizationId, organizationId)
          )
        )
        .where(and(...queueConditions))
        .orderBy(appointments.tokenNumber)
        .limit(30);
      queueRows = rows.map(({ department, typeCode, typeName, ...visit }) => ({
        ...visit,
        opdForm: inferWorkupReasonFromAppointmentType(typeCode, typeName || department),
      }));
    }

    // Selected Patient (single-row lookup unless skipped)
    let targetPatientId = patientId;
    if (!skipPatientLookup && !targetPatientId && appointmentId) {
      const [appt] = await db
        .select({ patientId: appointments.patientId })
        .from(appointments)
        .where(and(eq(appointments.organizationId, organizationId), eq(appointments.id, appointmentId)))
        .limit(1);
      if (appt) targetPatientId = appt.patientId;
    }

    let patientRecord: CopilotContextData["selectedPatient"] = null;
    if (!skipPatientLookup && targetPatientId) {
      const [p] = await db
        .select({
          id: patients.id,
          fullName: patients.fullName,
          uhid: patients.uhid,
          age: patients.age,
          gender: patients.gender,
          phone: patients.phone,
          phoneE164: patients.phoneE164,
          bloodGroup: patients.bloodGroup,
          allergies: patients.allergies,
          chronicConditions: patients.chronicConditions,
        })
        .from(patients)
        .where(and(eq(patients.organizationId, organizationId), eq(patients.id, targetPatientId)))
        .limit(1);
      patientRecord = p || null;
    }

    // Active Doctor
    let doctorRecord: CopilotContextData["doctor"] = null;
    if (doctorId) {
      const [doc] = await db
        .select({
          id: doctors.id,
          fullName: doctors.fullName,
          specialty: doctors.specialty,
          consultationFee: doctors.consultationFee,
        })
        .from(doctors)
        .where(and(eq(doctors.organizationId, organizationId), eq(doctors.id, doctorId)))
        .limit(1);
      doctorRecord = doc || null;
    }

    // Linked doctor (cached per org + userId)
    let linkedDoctorId: string | null = null;
    if (actorUserId) {
      const docCacheKey = `${organizationId}:${actorUserId}`;
      const cachedDoc = linkedDoctorCache.get(docCacheKey);
      let linkedDoc: CopilotContextData["doctor"] = null;
      if (cachedDoc && cachedDoc.expiresAt > now) {
        linkedDoctorId = cachedDoc.linkedDoctorId;
        linkedDoc = cachedDoc.doctor;
      } else {
        const [row] = await db
          .select({
            id: doctors.id,
            fullName: doctors.fullName,
            specialty: doctors.specialty,
            consultationFee: doctors.consultationFee,
          })
          .from(doctors)
          .where(and(eq(doctors.organizationId, organizationId), eq(doctors.userId, actorUserId)))
          .limit(1);
        linkedDoctorId = row?.id || null;
        linkedDoc = row
          ? {
              id: row.id,
              fullName: row.fullName,
              specialty: row.specialty,
              consultationFee: row.consultationFee,
            }
          : null;
        linkedDoctorCache.set(docCacheKey, {
          linkedDoctorId,
          doctor: linkedDoc,
          expiresAt: now + CONTEXT_CACHE_TTL_MS,
        });
      }
      if (!doctorId && linkedDoc) {
        doctorRecord = linkedDoc;
      }
    }

    // Active Clinic Staff Directory: ONLY loaded on Tier 2 ("full")
    let staffList: CopilotContextData["staffList"] = [];
    if (tier === "full") {
      const [staffMembers, staffProfileRows, staffAccessRows] = await Promise.all([
        db
          .select({
            memberId: member.id,
            userId: member.userId,
            role: member.role,
            name: user.name,
          })
          .from(member)
          .innerJoin(user, eq(member.userId, user.id))
          .where(eq(member.organizationId, organizationId)),
        db
          .select({
            memberId: staffProfiles.memberId,
            fullName: staffProfiles.fullName,
            designation: staffProfiles.designation,
            department: staffProfiles.department,
            isActive: staffProfiles.isActive,
          })
          .from(staffProfiles)
          .where(eq(staffProfiles.organizationId, organizationId)),
        db
          .select({
            memberId: staffAccessControls.memberId,
            loginEnabled: staffAccessControls.loginEnabled,
          })
          .from(staffAccessControls)
          .where(eq(staffAccessControls.organizationId, organizationId)),
      ]);

      const profileMap = new Map(staffProfileRows.map((p) => [p.memberId, p]));
      const accessMap = new Map(staffAccessRows.map((a) => [a.memberId, a]));

      staffList = staffMembers
        .filter((m) => {
          const p = profileMap.get(m.memberId);
          const a = accessMap.get(m.memberId);
          if (p && p.isActive === false) return false;
          if (a && a.loginEnabled === false) return false;
          return true;
        })
        .map((m) => {
          const p = profileMap.get(m.memberId);
          return {
            userId: m.userId,
            memberId: m.memberId,
            name: p?.fullName || m.name,
            role: m.role,
            designation: p?.designation ?? null,
            department: p?.department ?? null,
          };
        });
    }

    const context: CopilotContextData = {
      todayDateStr,
      timezone,
      branchId: branchId || null,
      allowedBranchIds,
      queue: queueRows,
      selectedPatient: patientRecord,
      doctor: doctorRecord,
      linkedDoctorId,
      staffList,
    };
    return limitContextToAccess(context, options.staffAccess);
  }

  /**
   * Runs context-aware, RBAC-governed copilot chat with streaming NDJSON events and bounded tool loop (max 5 iterations).
   */
  async *streamChat(options: RunChatOptions): AsyncGenerator<CopilotStreamEvent, void, unknown> {
    const {
      organizationId,
      branchId,
      allowedBranchIds,
      actorUserId,
      actorRole,
      allowedPages,
      staffAccess,
      pageContext,
      userMessage,
      patientId,
      appointmentId,
      doctorId,
      activeDraft,
      history,
    } = options;

    yield { type: "status", status: "Loading clinic context & permissions..." };

    const ctx = await this.buildContext({
      organizationId,
      branchId,
      allowedBranchIds,
      patientId,
      appointmentId,
      doctorId,
      actorUserId,
      staffAccess,
    });

    const queueSummary =
      ctx.queue.length === 0
        ? "No appointments booked for today."
        : ctx.queue
            .map(
              (q) =>
                `Token #${q.tokenNumber} [id: ${q.id}] [${q.status.toUpperCase()}] ${q.timeSlot} - ${q.patientName} (${q.patientUhid}), Dr. ${q.doctorName || "Staff"}. Complaints: ${q.chiefComplaints || "None"}`
            )
            .join("\n");

    const patientSummary = ctx.selectedPatient
      ? `Name: ${ctx.selectedPatient.fullName} (id: ${ctx.selectedPatient.id})
UHID: ${ctx.selectedPatient.uhid}
Age/Gender: ${ctx.selectedPatient.age ?? "N/A"} / ${ctx.selectedPatient.gender}
Phone: ${ctx.selectedPatient.phone}
Blood Group: ${ctx.selectedPatient.bloodGroup || "Unknown"}
Allergies: ${JSON.stringify(ctx.selectedPatient.allergies || [])}
Chronic Conditions: ${JSON.stringify(ctx.selectedPatient.chronicConditions || [])}`
      : "No patient currently selected in console.";

    const doctorSummary = ctx.doctor
      ? `Dr. ${ctx.doctor.fullName} (id: ${ctx.doctor.id}, ${ctx.doctor.specialty}), OPD Fee: ₹${ctx.doctor.consultationFee}`
      : "No specific doctor selected.";

    const staffDirectorySummary =
      ctx.staffList.length === 0
        ? "No active staff members loaded."
        : ctx.staffList
            .map(
              (s) =>
                `${s.name} [role: ${s.role}${s.designation ? `, ${s.designation}` : ""}] (userId: ${s.userId})`
            )
            .join("\n");

    const draftSummary = activeDraft
      ? JSON.stringify(activeDraft)
      : "No active consultation draft open right now.";

    const authorizedTools = getAuthorizedToolPromptList(staffAccess ?? actorRole);

    const activePageSummary = pageContext
      ? `Route: ${pageContext.pathname}${pageContext.pageLabel ? ` (${pageContext.pageLabel})` : ""}${
          pageContext.activePatientName ? ` | Active Patient: ${pageContext.activePatientName}` : ""
        }${
          pageContext.activeWorkupReason ? ` | Active OPD Form: ${pageContext.activeWorkupReason}` : ""
        }${
          pageContext.availableWorkupReasons?.length
            ? ` | Available Workup Forms: ${pageContext.availableWorkupReasons.join(", ")}`
            : ""
        }${
          pageContext.moduleState && Object.keys(pageContext.moduleState).length > 0
            ? ` | Active Screen State: ${Object.entries(pageContext.moduleState)
                .filter(([, v]) => v !== undefined && v !== null && v !== "")
                .map(([k, v]) => `${k}=${String(v)}`)
                .join(", ")}`
            : ""
        }`
      : "Unknown / Full Eva AI Workspace";

    const systemInstruction = `${DOCTOR_COPILOT_CHAT_PROMPT_V1}

CURRENT CLINIC CONTEXT:
Clinic Date: ${ctx.todayDateStr} (${ctx.timezone})
Pages in this user's Staff Access: ${
        actorRole === "owner" ? "ALL" : allowedPages?.join(", ") || "none"
      }
ACTIVE SCREEN: ${activePageSummary}${buildScreenValuesSection(pageContext)}

ACTIVE DOCTOR:
${doctorSummary}

SELECTED PATIENT IN CONSOLE:
${patientSummary}

ACTIVE CONSULTATION DRAFT ON SCREEN:
${draftSummary}

CLINIC STAFF DIRECTORY (for @tagging / notifications):
${staffDirectorySummary}

TODAY'S OPD QUEUE (${ctx.queue.length} patients):
${queueSummary}

AUTHORIZED CRM TOOLS, taken from this user's own Staff Access settings (Bounded Loop Max 5 iterations):
${authorizedTools.join("\n")}

TOOL INVOCATION PROTOCOL:
- Answer questions about today's queue, active patient basics, or active draft directly from the context above when sufficient.
- Use read tools whenever the user asks for full patient history/past workups/past prescriptions/invoices (get_patient_full_record), appointments on other dates or across ALL dates (list_appointments — pass {"allDates": true} when user asks for "all dates", "all appointments", or "upcoming appointments"!), open slots (get_available_slots), catalog/tariffs (search_catalog), enquiries (list_enquiries), waitlist (list_waitlist), clinic summary (get_clinic_summary), or unlisted patients (search_patients).
- When answering about appointments across dates, present a clear date-grouped summary with counts, times, patient names, status, and doctor name. Never mention unrelated pending bills unless the user asks about billing.
- Use patch_active_draft when the user asks to edit, add, or remove items on the currently open Draft Prescription, Draft Bill, or Patient Details form (only when isApproved is not true).
- When on /opd (or asked to control the page), use select_opd_patient, switch_or_add_opd_workup, patch_opd_workup (ONLY with explicitly stated clinical values — never invent measurements!), open_opd_modal, or navigate_to_page.
- To change, copy or remove something already on the open form or prescription, work from ON-SCREEN VALUES: send a list row with its shown "id" plus only the changed fields, use "clear" in patch_opd_workup to empty a field or remove a row, "removeMedicines" in prefill_opd_prescription, and "overwrite": true when a filled field changes.
- Use fill_screen_fields for the inputs listed under SCREEN FIELDS when no specific tool fits. Saving, sending and deleting there are done by the user.
- Use prepare_* / preview_* tools for all CRM writes. Booking, rescheduling, blocking time, registering or updating patients and logging enquiries open the built-in form with the values that were given, also when some are missing. A status change, a cancellation and a staff notification show a confirmation card. The user saves or confirms, so never claim that it is already done.
- When a result contains "needsChoice", ask its question, list its options, and wait. Never pick one yourself.
- To ask about a named patient or doctor, pass the spoken name in patientQuery or doctorName. Never make up an id.
- If the user asks for an action not in your AUTHORIZED CRM TOOLS list, politely tell them it is not enabled in their Staff Access settings and that the clinic owner can enable it. Never refuse because of a job title.

If invoking tools, output ONLY JSON blocks, one block per tool, in the order they should run. Put every action of the request that does not depend on a look-up result in the same reply:
\`\`\`json
{"tool": "TOOL_NAME", "args": { ... }}
\`\`\`
Do not include commentary alongside the JSON tool call block.
When receiving a tool observation, summarize the findings concisely and clearly for the user.`;

    let promptWithHistory = "";
    if (history && history.length > 0) {
      promptWithHistory = history
        .slice(-8)
        .map((h) => `${h.role === "user" ? "User" : "Copilot"}: ${h.content}`)
        .join("\n\n");
      promptWithHistory += `\n\nUser: ${userMessage}\nCopilot:`;
    } else {
      promptWithHistory = `User: ${userMessage}\nCopilot:`;
    }

    const MAX_TOOL_ITERATIONS = 5;
    let iteration = 0;
    let currentPrompt = promptWithHistory;
    let emittedFinalText = false;

    try {
      while (iteration < MAX_TOOL_ITERATIONS) {
        iteration++;
        yield {
          type: "status",
          status: iteration === 1 ? "Thinking..." : "Synthesizing CRM observation...",
        };

        const response = await this.llmClient.generateText({
          organizationId,
          channel: "WEB_COPILOT",
          actorRole,
          actorId: actorUserId,
          task: "copilot_chat",
          systemPrompt: systemInstruction,
          userPrompt: currentPrompt,
          temperature: 0.1,
          signal: options.signal,
        });

        const rawText = response.text || "";
        const toolCalls = parseToolCalls(rawText);

        if (toolCalls.length > 0) {
          currentPrompt += `\nAssistant: ${rawText}`;
          for (const toolCall of toolCalls) {
          yield { type: "status", status: `Running ${toolCall.tool.replace(/_/g, " ")}...` };

          const { result, streamEvent } = await executeCopilotTool(toolCall.tool, toolCall.args, {
            organizationId,
            branchId: branchId || null,
            allowedBranchIds,
            actorUserId,
            actorRole,
            allowedPages,
            staffAccess,
            pageContext,
            ctx,
            spokenText: userMessage,
            isPatientMentioned: (patient) =>
              isPatientMentioned(
                patient,
                userMessage,
                (history ?? []).map((turn) => turn.content).join("\n")
              ),
            patientId,
            appointmentId,
            doctorId,
          });

          if (streamEvent) {
            yield streamEvent;
          }

          currentPrompt += `\nObservation [${toolCall.tool}]: ${JSON.stringify(result).slice(0, 12000)}`;
          }
          currentPrompt += "\nAssistant:";
          continue;
        }

        if (rawText.trim()) {
          emittedFinalText = true;
          const tokens = rawText.split(/(\s+)/);
          for (const token of tokens) {
            if (token) {
              yield { type: "token", text: token };
            }
          }
        }
        break;
      }

      // Guarantee a clear text synthesis if max tool iterations completed without a final message
      if (!emittedFinalText) {
        yield { type: "status", status: "Preparing summary..." };
        const finalRes = await this.llmClient.generateText({
          organizationId,
          channel: "WEB_COPILOT",
          actorRole,
          actorId: actorUserId,
          task: "copilot_chat",
          systemPrompt: `${systemInstruction}\n\nIMPORTANT: Do NOT output JSON tool calls now. Summarize the exact data from the tool observations above clearly for the user.`,
          userPrompt: currentPrompt,
          temperature: 0.1,
          signal: options.signal,
        });
        const finalText = (finalRes.text || "").trim();
        if (finalText) {
          const tokens = finalText.split(/(\s+)/);
          for (const token of tokens) {
            if (token) yield { type: "token", text: token };
          }
        }
      }
    } catch (err: unknown) {
      yield {
        type: "error",
        message: describeEvaError(err),
      };
    }

    yield { type: "done" };
  }
}

export const defaultChatOrchestrator = new ChatOrchestrator();
