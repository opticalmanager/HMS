import "server-only";
import { env } from "@/lib/env";
import type { ClinicRole } from "@/lib/auth-permissions";
import { isPatientMentioned } from "@/lib/eva/patient-match";
import { requestToRepeat } from "@/lib/eva/recent-turns";
import { OPD_WORKUP_REASONS, type OpdWorkupReason } from "@/lib/validations/opd-workup";
import { defaultLlmClient } from "@/modules/ai/llm-client";
import { canUseEvaTool, type EvaAccessSnapshot } from "@/modules/ai/copilot/access-policy";
import { EvaLookupService } from "@/services/domain/eva-lookup-service";
import {
  defaultChatOrchestrator,
  selectVoiceContextTier,
  type ContextTier,
} from "@/modules/ai/copilot/chat-orchestrator";
import { namedOtherPatients, type NeedsChoice } from "@/modules/ai/copilot/named-people";
import {
  buildNotesCheckPrompt,
  finishNotes,
  hasValues,
  NOTES_CHECK_SCHEMA,
  splitNotes,
  wantsNotesOnly,
} from "@/modules/ai/copilot/notes-check";
import {
  executeCopilotTool,
  getAuthorizedToolNames,
  getAuthorizedToolPromptList,
  isLookupTool,
  type EvaPageAction,
  type EvaPageContext,
} from "@/modules/ai/copilot/tool-registry";
import {
  buildFindingsSection,
  buildPickClarification,
  buildVoicePlannerSystemPrompt,
  buildVoicePlanResponseSchema,
  isEmptyPlan,
  parseVoicePlan,
  prepareCommands,
  readStreamedCommands,
  streamAsksForContext,
  refusesForAccess,
  resolvePick,
  summarizeOutcome,
  type HeldPick,
  type LookupFinding,
  type VoiceCommandStreamEvent,
  type VoicePlan,
} from "@/modules/ai/copilot/voice-planner";

const MAX_ROUNDS = 5;
const MAX_LOOKUPS_PER_ROUND = 6;
/** How often one request may continue on a page or pop-up that it opened itself. */
const MAX_CONTINUATIONS = 3;
/** A command normally starts to arrive after about a second. */
const HEDGE_AFTER_MS = 2500;
const PLAN_TIMEOUT_MS = 25_000;
/** A plan that fails sooner than this is asked for once more. */
const RETRY_WITHIN_MS = 8000;
const NOTES_CHECK_TIMEOUT_MS = 7000;

/** Commands that write for the patient who is open. */
const OPEN_PATIENT_TOOLS = new Set([
  "patch_opd_workup",
  "switch_or_add_opd_workup",
  "save_opd_workup",
  "prefill_opd_prescription",
  "prefill_opd_billing",
  "fill_screen_fields",
]);

const LOOKUP_LABELS: Record<string, string> = {
  get_today_queue: "today's queue",
  list_appointments: "appointments",
  get_available_slots: "open times",
  search_patients: "patients",
  get_patient_full_record: "the patient's record",
  list_patient_invoices: "bills",
  search_catalog: "the catalog",
  list_enquiries: "enquiries",
  list_waitlist: "the waitlist",
  get_clinic_summary: "today's numbers",
  list_staff_members: "staff",
};

type Command = { tool: string; args: Record<string, unknown> };

export interface VoiceRunInput {
  organizationId: string;
  userId: string;
  role: ClinicRole;
  access: EvaAccessSnapshot;
  allowedPages: string[];
  allowedBranchIds: string[] | undefined;
  traceId: string;
  /** The words as spoken or typed. */
  text: string;
  pageContext: EvaPageContext | null;
  recentTurns: Array<{ role: "user" | "assistant"; text: string }>;
  pendingIntent: { tool: string; argsJson: string; question?: string } | null;
  /** 0 for what the person said, then counted up when a request continues on a new screen. */
  step: number;
  maxInputChars: number;
}

export interface VoiceRunResult {
  summary: string;
  errors: string[];
  continueWith?: string;
  tier: ContextTier;
  llmMs: number;
  toolExecMs: number;
}

const choiceOf = (result: Record<string, unknown> | undefined) =>
  (result?.needsChoice as NeedsChoice | undefined) ?? null;

/**
 * Plans one spoken command and carries it out.
 *
 * Commands run while the rest of the plan is still being written, so the screen starts to
 * move at once and finished steps stay when a later one fails. Questions are answered from
 * the records first: the look-up results go back to the model, which then writes the answer.
 */
export async function runVoiceCommand(
  input: VoiceRunInput,
  send: (event: VoiceCommandStreamEvent) => void
): Promise<VoiceRunResult> {
  const { organizationId, pageContext: pageCtx, access } = input;
  const picked = resolvePick(input.pendingIntent, input.text);
  const transcript =
    picked?.request || requestToRepeat(input.text, input.recentTurns) || input.text;
  const errors: string[] = [];
  let tier = selectVoiceContextTier(pageCtx, transcript) as ContextTier;
  let otherPatients: string[] = [];
  if (pageCtx?.activePatientName && canUseEvaTool("select_opd_patient", access).allowed) {
    const { patients } = await EvaLookupService.listNamesAroundToday(
      { organizationId, branchIds: input.allowedBranchIds, limitPatients: true },
      pageCtx.activeBranchId ?? null
    );
    otherPatients = namedOtherPatients(patients, transcript, pageCtx.activePatientName);
    // Choosing another patient needs the queue. Loading it now saves a second plan.
    if (otherPatients.length > 0 && tier === "fast") tier = "standard";
  }
  let llmMs = 0;
  let toolExecMs = 0;

  const loadContext = () =>
    defaultChatOrchestrator.buildContext({
      organizationId,
      branchId: pageCtx?.activeBranchId ?? null,
      allowedBranchIds: input.allowedBranchIds,
      actorUserId: input.userId,
      staffAccess: access,
      patientId: pageCtx?.activePatientId ?? null,
      appointmentId: pageCtx?.activeAppointmentId ?? null,
      tier,
      skipPatientLookup: tier === "fast" && Boolean(pageCtx?.activePatientName),
    });
  let ctx = await loadContext();

  const runTool = async ({ tool, args }: Command) => {
    const startedAt = Date.now();
    const result = await executeCopilotTool(
      tool,
      { ...args },
      {
        organizationId,
        branchId: pageCtx?.activeBranchId ?? null,
        allowedBranchIds: input.allowedBranchIds,
        actorUserId: input.userId,
        actorRole: input.role,
        allowedPages: input.allowedPages,
        staffAccess: access,
        pageContext: pageCtx,
        ctx,
        pickedValue: picked?.value,
        // A tapped choice carries its own number, so the reply counts as spoken too.
        spokenText: picked ? `${transcript} ${input.text}` : transcript,
        isPatientMentioned: (patient) =>
          isPatientMentioned(
            patient,
            [transcript, picked && input.text, input.pendingIntent?.argsJson].filter(Boolean).join("\n"),
            input.recentTurns.map((turn) => turn.text).join("\n")
          ),
        patientId: pageCtx?.activePatientId ?? null,
        appointmentId: pageCtx?.activeAppointmentId ?? null,
      }
    );
    toolExecMs += Date.now() - startedAt;
    return result;
  };

  const llmBase = {
    organizationId,
    traceId: input.traceId,
    channel: "WEB_COPILOT",
    actorRole: input.role,
    actorId: input.userId,
    task: "voice_turn" as const,
    temperature: 0,
    maxInputChars: input.maxInputChars,
  };

  // ---------------------------------------------------------------- carrying out commands
  let pick: HeldPick | null = null;
  let pickQuestion = "";
  let changedScreen = false;
  let cardSummary = "";
  /** What each opened form says about itself, with the dates that are really in it. */
  const formSummaries: string[] = [];
  const done: Command[] = [];
  const doneKeys = new Set<string>();
  /** Notes that are being checked against the form's own fields. */
  let openNotes: Array<Promise<() => void>> = [];

  const sendAction = (action: EvaPageAction) => {
    if (action.type === "NAVIGATE" && action.href === pageCtx?.pathname) return;
    changedScreen = true;
    send({ type: "page_action", action });
  };

  const checkNotes = (action: Extract<EvaPageAction, { type: "OPD_PATCH_WORKUP" }>) => {
    const reason = (action.workupReason ?? pageCtx?.activeWorkupReason) as OpdWorkupReason | null;
    if (!reason || !OPD_WORKUP_REASONS.includes(reason) || wantsNotesOnly(transcript)) {
      return sendAction(action);
    }
    const { patch, notes } = splitNotes(reason, action.patch);
    if (Object.keys(notes).length === 0) return sendAction(action);
    if (hasValues(patch) || action.clear?.length) sendAction({ ...action, patch });

    const text = Object.values(notes).join("\n");
    const startedAt = Date.now();
    openNotes.push(
      defaultLlmClient
        .streamStructured(
          {
            ...llmBase,
            systemPrompt: buildNotesCheckPrompt(reason, patch),
            userPrompt: text,
            responseSchema: NOTES_CHECK_SCHEMA,
            models: [env.AI_MODEL_FAST, env.AI_MODEL_BACKUP],
            hedgeAfterMs: HEDGE_AFTER_MS,
            timeoutMs: NOTES_CHECK_TIMEOUT_MS,
          },
          () => {}
        )
        .then((res) => JSON.parse(res.text) as { fieldsJson: string })
        .catch(() => null)
        .then((answer) => () => {
          llmMs += Date.now() - startedAt;
          const finished = finishNotes(reason, notes, patch, answer);
          if (hasValues(finished)) sendAction({ ...action, clear: undefined, patch: finished });
        })
    );
  };

  const finishOpenNotes = async () => {
    const waiting = openNotes;
    openNotes = [];
    for (const finish of await Promise.all(waiting)) finish();
  };

  const carryOut = async (command: Command) => {
    const key = JSON.stringify(command);
    if (doneKeys.has(key)) return;
    doneKeys.add(key);
    // Notes belong to the patient and form of their own command, so they go in first.
    if (command.tool !== "patch_opd_workup") await finishOpenNotes();

    const { result, streamEvent } = await runTool(command);
    const choice = choiceOf(result);
    if (choice) {
      // One question at a time. Other commands with a question wait behind it.
      if (pick) {
        pick.rest.push(command);
      } else {
        pickQuestion = choice.question;
        pick = {
          ...command,
          argument: choice.argument,
          options: choice.options,
          rest: [],
          request: transcript,
        };
      }
      return;
    }
    if (streamEvent?.type === "page_action") {
      if (streamEvent.action.type === "OPEN_FORM") {
        cardSummary = String(result.message ?? "");
        formSummaries.push(cardSummary);
      }
      if (streamEvent.action.type === "OPD_PATCH_WORKUP") checkNotes(streamEvent.action);
      else sendAction(streamEvent.action);
    } else if (streamEvent?.type === "action_card") {
      cardSummary = String(streamEvent.payload.summary ?? "");
      send({
        type: "action_card",
        card: { cardType: streamEvent.cardType, payload: streamEvent.payload },
      });
    } else if (typeof result?.error === "string") {
      errors.push(result.error.replace(/^Forbidden:\s*/, ""));
      return;
    }
    done.push(command);
  };

  // -------------------------------------------------------------------------- planning
  const responseSchema = buildVoicePlanResponseSchema(getAuthorizedToolNames(access));
  const authorizedTools = getAuthorizedToolPromptList(access);
  const buildPrompt = () =>
    buildVoicePlannerSystemPrompt({
      role: input.role,
      allowedPages: input.allowedPages,
      ctx,
      pageCtx,
      authorizedTools,
      includeTranscriptionRules: false,
      tier,
      recentTurns: input.recentTurns,
      pendingIntent: input.pendingIntent,
    });

  const applyingLabel = pageCtx?.activeWorkupReason
    ? `Applying to ${pageCtx.activeWorkupReason.replace(/_/g, " ")}…`
    : "Applying command…";
  let announced = false;
  const announce = () => {
    if (announced) return;
    announced = true;
    send({ type: "status", stage: "executing", label: applyingLabel });
  };

  /** Fills forms of the open patient although the request names somebody else. */
  const maybeWrongPatient = (command: Command, before: Command[]) =>
    otherPatients.length > 0 &&
    OPEN_PATIENT_TOOLS.has(command.tool) &&
    ![...done, ...before].some((c) => c.tool === "select_opd_patient");
  let patientChecked = false;
  let triedAgain = false;

  /** Asks for a plan and carries out its commands while the rest is still arriving. */
  const planAndRun = async (systemPrompt: string, note: string, careful: boolean) => {
    const startedAt = Date.now();
    let started = 0;
    const running: Command[] = [];
    let onHold = false;
    let queue: Promise<void> = Promise.resolve();
    let raw = "";
    const models = careful
      ? [env.AI_MODEL_REASONING, env.AI_MODEL_FAST, env.AI_MODEL_BACKUP]
      : [env.AI_MODEL_FAST, env.AI_MODEL_BACKUP, env.AI_MODEL_REASONING];
    let failure: unknown = null;
    try {
      await defaultLlmClient.streamStructured(
        {
          ...llmBase,
          systemPrompt,
          userPrompt: note ? `${transcript}\n\n[${note}]` : transcript,
          maxInputChars: input.maxInputChars + 1000,
          responseSchema,
          maxOutputTokens: 8192,
          models,
          hedgeAfterMs: HEDGE_AFTER_MS,
          timeoutMs: PLAN_TIMEOUT_MS,
        },
        (textSoFar) => {
          raw = textSoFar;
          const commands = readStreamedCommands(textSoFar);
          for (; started < commands.length; started++) {
            const { ready } = prepareCommands({ commands: [commands[started]] });
            // What follows a look-up may depend on its result, and an unreadable command
            // is asked for again, so both wait until the whole plan is known.
            if (
              onHold ||
              !ready[0] ||
              isLookupTool(ready[0].tool) ||
              streamAsksForContext(textSoFar) ||
              (!patientChecked && maybeWrongPatient(ready[0], running))
            ) {
              onHold = true;
              continue;
            }
            announce();
            running.push(ready[0]);
            queue = queue.then(() => carryOut(ready[0]));
          }
        }
      );
    } catch (err) {
      failure = err;
    }
    llmMs += Date.now() - startedAt;
    await queue;
    if (failure) {
      // The finished steps stay and only the missing part is asked for again. When nothing
      // arrived, a quick failure gets one more try, and then the person has to know.
      const nothingArrived = readStreamedCommands(raw).length === 0;
      const lateOrAgain = triedAgain || Date.now() - startedAt > RETRY_WITHIN_MS;
      if (nothingArrived && lateOrAgain) throw failure;
      if (nothingArrived) triedAgain = true;
      return { plan: null, brokeOff: true, nothingArrived };
    }
    return { plan: parseVoicePlan(raw, transcript), brokeOff: false, nothingArrived: false };
  };

  send({ type: "status", stage: "understanding", label: "Planning actions…" });

  const findings: LookupFinding[] = [];
  const looked = new Set<string>();
  let plan: VoicePlan = parseVoicePlan("{}", transcript);
  let note = "";
  let askedAgain = false;
  let complete = false;

  for (let round = 0; round < MAX_ROUNDS && !complete; round++) {
    if (picked && round === 0) {
      plan = { ...plan, commands: picked.commands };
    } else {
      const doneList = done.map((c) => `${c.tool} ${JSON.stringify(c.args)}`).join("\n").slice(0, 6000);
      const res = await planAndRun(
        buildPrompt() +
          buildFindingsSection(findings) +
          (doneList ? `\n\nALREADY DONE for this request, never repeat it:\n${doneList}` : ""),
        note,
        askedAgain
      );
      const asked = note;
      note = "";
      if (res.brokeOff) {
        note = res.nothingArrived
          ? asked
          : "The last plan broke off. Plan only what is still missing.";
        continue;
      }
      if (askedAgain && isEmptyPlan(res.plan!) && !isEmptyPlan(plan)) {
        // An empty second answer does not undo what the first one said.
        errors.push("Part of that could not be understood. Please say it again.");
        complete = true;
        break;
      }
      // The repair only sends what was missing, so the first summary still describes it all.
      const summary = (done.length > 0 && askedAgain && plan.summary) || res.plan!.summary;
      plan = { ...res.plan!, summary };
    }

    // The queue and the staff list are only loaded for commands that need them.
    if (plan.needsFullContextRetry && tier !== "full") {
      tier = "full";
      send({ type: "status", stage: "upgrading_context", label: "Checking clinic queue & staff…" });
      ctx = await loadContext();
      continue;
    }

    const { ready, problems } = prepareCommands(plan);
    const lookups = ready
      .filter((c) => isLookupTool(c.tool) && !looked.has(JSON.stringify(c)))
      .slice(0, MAX_LOOKUPS_PER_ROUND);
    if (lookups.length > 0 && round < MAX_ROUNDS - 1) {
      const topics = new Set(lookups.map((c) => LOOKUP_LABELS[c.tool] ?? "records"));
      send({
        type: "status",
        stage: "executing",
        label: `Checking ${Array.from(topics).join(" and ")}…`,
      });
      const results = await Promise.all(lookups.map(runTool));
      const unclear = results.findIndex((r) => choiceOf(r.result));
      if (unclear >= 0) {
        const choice = choiceOf(results[unclear].result)!;
        pickQuestion = choice.question;
        pick = {
          ...lookups[unclear],
          argument: choice.argument,
          options: choice.options,
          rest: ready.filter(
            (c) => c !== lookups[unclear] && !doneKeys.has(JSON.stringify(c))
          ),
          request: transcript,
        };
        break;
      }
      lookups.forEach((c, i) => {
        looked.add(JSON.stringify(c));
        findings.push({ ...c, result: results[i].result });
      });
      const waiting = ready.filter((c) => !isLookupTool(c.tool) && !doneKeys.has(JSON.stringify(c)));
      if (waiting.length > 0) {
        note = `Your last plan also had these commands, which have not run. Return them again, corrected with the results: ${JSON.stringify(waiting).slice(0, 4000)}`;
      }
      continue;
    }

    const unsure = ready.some((c, i) => maybeWrongPatient(c, ready.slice(0, i)));
    if (unsure && !patientChecked) {
      patientChecked = true;
      note = `The request names ${otherPatients.slice(0, 3).join(" and ")}, but the last plan writes to the open patient ${pageCtx?.activePatientName}. If it is meant for the named patient, put select_opd_patient first. Return the whole plan again.`;
      if (tier === "fast") {
        tier = "standard";
        ctx = await loadContext();
      }
      continue;
    }

    if (ready.some((c) => !isLookupTool(c.tool))) announce();
    for (const command of ready) if (!isLookupTool(command.tool)) await carryOut(command);

    // A model sometimes says that something is done without planning it, or writes
    // arguments that cannot be read. It is asked once more, with what is already done.
    const nothingPlanned =
      isEmptyPlan(plan) && done.length === 0 && findings.length === 0 && !refusesForAccess(plan);
    if (!askedAgain && (problems.length > 0 || nothingPlanned)) {
      askedAgain = true;
      note = nothingPlanned
        ? 'The last plan had no commands. Plan the commands. If this really cannot be done, return no commands and say why in "summary".'
        : `These commands had unusable arguments: ${problems.join("; ").slice(0, 600)}. Return only them, corrected.`;
      continue;
    }
    if (problems.length > 0) {
      errors.push("Part of that could not be understood. Please say it again.");
    }
    complete = true;
  }
  await finishOpenNotes();
  if (!complete && !pick) {
    errors.push("Not every part of that was finished. Please check, and say the rest again.");
  }

  const question = pick
    ? buildPickClarification(pickQuestion, pick)
    : plan.clarification?.question
    ? plan.clarification
    : null;
  if (question) send({ type: "clarification", clarification: question });

  // Only a request that opened something can continue there.
  const continueWith =
    changedScreen && !question && errors.length === 0 && input.step < MAX_CONTINUATIONS
      ? plan.continueWith
      : "";
  return {
    summary: pick
      ? pickQuestion
      : picked && cardSummary
      ? cardSummary
      : formSummaries.length > 0 && formSummaries.length === done.length && findings.length === 0
      ? formSummaries.join("\n")
      : summarizeOutcome(plan, transcript, {
          lookedUp: findings.length > 0,
          changed: done.length > 0,
          failed: errors.length > 0,
        }),
    errors,
    ...(continueWith ? { continueWith } : {}),
    tier,
    llmMs,
    toolExecMs,
  };
}
