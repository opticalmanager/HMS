import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { appointments, branches, doctors, organizations, patients } from "@/db/schema";
import { addAllergies, findAllergyConflicts, formatAllergy, parseAllergy } from "@/lib/allergies";
import { db } from "@/lib/drizzle";
import { isPatientMentioned } from "@/lib/eva/patient-match";
import { dropUnspokenNone } from "@/lib/eva/spoken";
import { workOutOnsetAge } from "@/lib/eva/workup-patch";
import { getDefaultAccessForRole } from "@/lib/staff-access";
import type { EvaAccessSnapshot } from "@/modules/ai/copilot/access-policy";
import { executeCopilotTool, type ToolExecutionContext } from "@/modules/ai/copilot/tool-registry";
import { namedOtherPatients } from "@/modules/ai/copilot/named-people";
import { finishNotes, splitNotes, wantsNotesOnly } from "@/modules/ai/copilot/notes-check";
import {
  buildPickClarification,
  readStreamedCommands,
  resolvePick,
  streamAsksForContext,
  summarizeOutcome,
  type VoiceCommandStreamEvent,
  type VoicePlan,
} from "@/modules/ai/copilot/voice-planner";
import { runVoiceCommand } from "@/modules/ai/copilot/voice-runner";
import { defaultLlmClient, LlmClient } from "@/modules/ai/llm-client";
import type { LLMProvider, StreamStructuredRequest } from "@/modules/ai/types";
import { AppointmentDomainService } from "@/services/domain/appointment-service";
import { EvaLookupService } from "@/services/domain/eva-lookup-service";

type Stream = (req: StreamStructuredRequest) => AsyncIterable<string>;
/** Only streams. Any other call to the model fails the test. */
const providerOf = (streamStructured: Stream) =>
  ({ name: "test", streamStructured }) as unknown as LLMProvider;

describe("allergy records", () => {
  test("the details survive in the plain text that other pages read", () => {
    const details = {
      allergen: "Penicillin",
      allergyType: "drug",
      severity: "severe",
      reaction: "facial swelling",
    } as const;
    const text = formatAllergy(details);
    assert.equal(text, "Penicillin (drug, severe: facial swelling)");
    assert.deepEqual(parseAllergy(text), details);
    assert.deepEqual(parseAllergy("Dust"), { allergen: "Dust" });
  });

  test("adding keeps the first entry of a substance and replaces 'None'", () => {
    assert.deepEqual(addAllergies(["Dust"], ["dust", "Latex"]), ["Dust", "Latex"]);
    assert.deepEqual(addAllergies(["None"], ["Latex"]), ["Latex"]);
  });

  test("a medicine of the same group is a conflict", () => {
    const allergies = ["Penicillin (drug, severe: rash)", "No known allergies"];
    assert.deepEqual(findAllergyConflicts(allergies, ["Augmentin 625"]), ["Penicillin"]);
    assert.deepEqual(findAllergyConflicts(allergies, ["Refresh Tears"]), []);
  });
});

describe("values in their own fields", () => {
  test("'myopia for N years' becomes the age at onset, with the sum shown", () => {
    const { patch, note } = workOutOnsetAge({ myopiaSinceYears: "24" }, 30);
    assert.deepEqual(patch, { ageOfApparentOnsetYears: "6" });
    assert.match(note, /Age at onset 6 \(30 years old now, myopia for 24\)/);
  });

  test("a duration that does not fit the age, or an unknown age, is never guessed", () => {
    assert.deepEqual(workOutOnsetAge({ myopiaSinceYears: 24 }, 10).patch, {
      notes: "Myopia for 24 years.",
    });
    assert.equal(workOutOnsetAge({ myopiaSinceYears: 24 }, null).patch.ageOfApparentOnsetYears, undefined);
  });

  test("notes move to matching fields, and what has no field stays in the notes", () => {
    const { patch, notes } = splitNotes("MYOPIA_CASE_SHEET", {
      notes: "using spectacles since 22 years, very cooperative child",
    });
    assert.deepEqual(patch, {});
    const finished = finishNotes("MYOPIA_CASE_SHEET", notes, patch, {
      fieldsJson: '{"usingSpectaclesSinceYears":"22","usingContactLensYears":"4"}',
    });
    assert.equal(finished.usingSpectaclesSinceYears, "22");
    assert.equal(finished.usingContactLensYears, undefined, "4 was never said");
    assert.match(String(finished.notes), /cooperative/);
  });

  test("without an answer the notes stay as they were dictated", () => {
    const { notes } = splitNotes("MYOPIA_CASE_SHEET", { notes: "sleeps well" });
    assert.deepEqual(finishNotes("MYOPIA_CASE_SHEET", notes, {}, null), { notes: "sleeps well" });
    assert.equal(wantsNotesOnly("write this only in the notes"), true);
    assert.equal(wantsNotesOnly("add in the notes that he wears glasses"), false);
  });
});

test("'None' is only written when the speaker said something negative", () => {
  const patch = { antiMyopiaStrategy: "None", familyHistory: { myopicSiblingsType: "None" }, notes: "x" };
  assert.deepEqual(dropUnspokenNone(patch, "on atropine"), { familyHistory: {}, notes: "x" });
  assert.deepEqual(dropUnspokenNone(patch, "no myopia in the family"), patch);
  assert.deepEqual(dropUnspokenNone(patch, "koi treatment nahi"), patch);
});

describe("reading a plan while it arrives", () => {
  test("only complete commands are read", () => {
    const first = '{"needsFullContextRetry":false,"commands":[{"tool":"a","argsJson":"{\\"x\\":\\"}\\"}"},';
    assert.deepEqual(readStreamedCommands(first), [{ tool: "a", argsJson: '{"x":"}"}' }]);
    assert.equal(readStreamedCommands(`${first}{"tool":"b","args`).length, 1);
    assert.equal(streamAsksForContext(first), false);
    assert.equal(streamAsksForContext('{"needsFullContextRetry": true,"commands":['), true);
  });

  test("a tapped choice goes back into its own command", () => {
    const pick = {
      tool: "prepare_followup_booking",
      args: { patientQuery: "Rahul" },
      argument: "patientQuery",
      options: [{ label: "Rahul Test · U-1", value: "Rahul Test · U-1" }],
      rest: [{ tool: "navigate_to_page", args: { page: "billing" } }],
      request: "book Rahul and open billing",
    };
    const asked = buildPickClarification("Which one?", pick);
    const pending = { argsJson: asked.pendingIntentArgsJson ?? "" };
    const resolved = resolvePick(pending, "rahul test · u-1");
    assert.equal(resolved?.request, pick.request);
    assert.deepEqual(
      resolved?.commands.map((c) => JSON.parse(c.argsJson)),
      [{ patientQuery: "Rahul Test · U-1" }, { page: "billing" }]
    );
    assert.equal(resolvePick(pending, "somebody else"), null);
  });

  test("nothing is reported as done when every step failed", () => {
    const plan = { commands: [{ tool: "a", argsJson: "{}" }], summary: "Opened billing." };
    const outcome = summarizeOutcome({ ...plan, continueWith: "", needsFullContextRetry: false, clarification: null } as VoicePlan, "x", { failed: true });
    assert.equal(outcome, "Nothing was changed.");
  });
});

describe("switching models", () => {
  const call = (client: LlmClient) =>
    client.streamStructured(
      {
        organizationId: null as unknown as string,
        task: "voice_turn",
        systemPrompt: "",
        userPrompt: "open Priya",
        responseSchema: {},
        models: ["first", "second"],
        hedgeAfterMs: 20,
        timeoutMs: 3000,
      },
      () => {}
    );

  test("a busy or slow model is replaced by the next one", async () => {
    const busy = new LlmClient(
      providerOf(async function* ({ model }) {
        if (model === "first") throw new Error("503");
        yield "ok";
      })
    );
    assert.equal((await call(busy)).model, "second");
    const slow = new LlmClient(
      providerOf(async function* ({ model }) {
        if (model === "first") await new Promise((resolve) => setTimeout(resolve, 500));
        yield model;
      })
    );
    assert.equal((await call(slow)).text, "second");
  });
});

describe("with clinic records", () => {
  const orgs = [crypto.randomUUID(), crypto.randomUUID()];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const ids: Record<string, { patient: string; appointment: string; branch: string }> = {};

  before(async () => {
    await db.insert(organizations).values(
      orgs.map((id) => ({ id, name: "Eva Test Clinic", slug: `eva-${id.slice(0, 8)}` }))
    );
    let token = 0;
    for (const [key, org, name] of [
      ["asha", orgs[0], "Asha Example"],
      ["bina", orgs[0], "Bina Sample"],
      ["other", orgs[1], "Bina Foreign"],
    ] as const) {
      token++;
      const [branch] = await db
        .insert(branches)
        .values({
          organizationId: org,
          name: `Branch ${key}`,
          branchCode: `B${token}`,
          addressLine1: "-",
          city: "-",
          pincode: "000000",
          phone: "-",
        })
        .returning();
      const [patient] = await db
        .insert(patients)
        .values({
          organizationId: org,
          branchId: branch.id,
          uhid: `EVA-${token}`,
          fullName: name,
          phone: `+91900000100${token}`,
          gender: "female",
          age: 20,
        })
        .returning();
      const [doctor] = await db
        .insert(doctors)
        .values({ organizationId: org, fullName: `Dr ${key}`, specialty: "Optometry" })
        .returning();
      const [appointment] = await db
        .insert(appointments)
        .values({
          organizationId: org,
          branchId: branch.id,
          patientId: patient.id,
          doctorId: doctor.id,
          department: "Optometry",
          tokenNumber: token,
          appointmentDate: today,
          timeSlot: "10:00",
          status: "arrived",
        })
        .returning();
      ids[key] = { patient: patient.id, appointment: appointment.id, branch: branch.id };
    }
  });

  after(async () => {
    defaultLlmClient.setProvider(providerOf(async function* () {}));
    for (const id of orgs) await db.delete(organizations).where(eq(organizations.id, id));
  });

  test("look-ups stay inside the clinic and the person's branches", async () => {
    const all = { organizationId: orgs[0], limitPatients: true };
    const names = async (scope: typeof all & { branchIds?: string[] }) =>
      (await EvaLookupService.findPatients(scope, "Bina")).rows.map((p) => p.fullName);
    assert.deepEqual(await names(all), ["Bina Sample"]);
    assert.deepEqual(await names({ ...all, branchIds: [ids.asha.branch] }), []);
    assert.deepEqual(await names({ ...all, branchIds: [] }), []);
    assert.equal(await EvaLookupService.getAppointment(all, ids.other.appointment), null);
    assert.equal(
      await EvaLookupService.getAppointment({ ...all, branchIds: [ids.asha.branch] }, ids.bina.appointment),
      null
    );
    const around = await EvaLookupService.listNamesAroundToday(all, null);
    assert.deepEqual(around.patients.sort(), ["Asha Example", "Bina Sample"]);
  });

  /** Runs one spoken command. Each planning round gets the next of `plans`. */
  const speak = async (
    text: string,
    plans: Array<Array<[string, Record<string, unknown>]>>,
    allowedPages?: string[],
    breakOffs = 0
  ) => {
    const prompts: string[] = [];
    let broken = 0;
    defaultLlmClient.setProvider(
      providerOf(async function* (req) {
        const commands = plans[Math.min(prompts.length, plans.length - 1)];
        if (broken++ < breakOffs) {
          yield "{";
          throw new Error("503");
        }
        prompts.push(req.userPrompt);
        yield JSON.stringify({
          needsFullContextRetry: false,
          commands: commands.map(([tool, args]) => ({ tool, argsJson: JSON.stringify(args) })),
          summary: "Done.",
          continueWith: "",
          clarification: null,
        });
      })
    );
    const base = getDefaultAccessForRole("doctor");
    const access: EvaAccessSnapshot = {
      role: "doctor",
      ...base,
      allowedPages: allowedPages ?? ["opd", "appointments", "patients", "copilot"],
    };
    const events: VoiceCommandStreamEvent[] = [];
    const result = await runVoiceCommand(
      {
        organizationId: orgs[0],
        userId: crypto.randomUUID(),
        role: "doctor",
        access,
        allowedPages: access.allowedPages ?? [],
        allowedBranchIds: undefined,
        traceId: crypto.randomUUID(),
        text,
        pageContext: {
          pathname: "/opd",
          activePatientId: ids.asha.patient,
          activePatientName: "Asha Example",
          activeAppointmentId: ids.asha.appointment,
          activeWorkupReason: "GENERAL_OPD",
        },
        recentTurns: [],
        pendingIntent: null,
        step: 0,
        maxInputChars: 12000,
      },
      (event) => events.push(event)
    );
    const actions = events.flatMap((e) => (e.type === "page_action" ? [e.action] : []));
    return { result, actions, prompts };
  };

  const complaint: [string, Record<string, unknown>] = [
    "patch_opd_workup",
    { workupReason: "GENERAL_OPD", patch: { chiefComplaint: "itching" }, summary: "Itching" },
  ];

  test("a named patient's findings never go to the patient who is open", async () => {
    assert.deepEqual(namedOtherPatients(["Asha Example", "Bina Sample"], "for bina: itching", "Asha Example"), ["Bina Sample"]);
    const { actions, prompts } = await speak("For Bina, chief complaint itching", [
      [complaint],
      [["select_opd_patient", { query: "Bina" }], complaint],
    ]);
    assert.equal(prompts.length, 2);
    assert.match(prompts[1], /names Bina Sample/);
    assert.deepEqual(actions.map((a) => a.type), ["OPD_SELECT_PATIENT", "OPD_PATCH_WORKUP"]);
    const [selected] = actions;
    assert.equal(selected.type === "OPD_SELECT_PATIENT" && selected.appointmentId, ids.bina.appointment);
  });

  test("a command for the open patient runs at once", async () => {
    const { actions, prompts } = await speak("chief complaint itching", [[complaint]]);
    assert.equal(prompts.length, 1);
    assert.deepEqual(actions.map((a) => a.type), ["OPD_PATCH_WORKUP"]);
  });

  test("an answer that breaks off is asked for again", async () => {
    const { actions } = await speak("chief complaint itching", [[complaint]], undefined, 1);
    assert.deepEqual(actions.map((a) => a.type), ["OPD_PATCH_WORKUP"]);
    await assert.rejects(() => speak("chief complaint itching", [[complaint]], undefined, 2), /503/);
  });

  const book = async (
    args: Record<string, unknown>,
    text: string,
    { access: change = {}, ...options }: Partial<ToolExecutionContext> & { access?: Partial<EvaAccessSnapshot> } = {},
    tool = "prepare_followup_booking"
  ) => {
    const base = getDefaultAccessForRole("receptionist");
    const staffAccess: EvaAccessSnapshot = {
      ...base,
      role: "receptionist",
      allowedPages: ["appointments", "patients", "copilot"],
      ...change,
      controls: { ...base.controls, canUseAiCopilot: true, canCreatePatients: true, canManageAppointments: true, ...change.controls },
    };
    const { result, streamEvent } = await executeCopilotTool(tool, args, {
      organizationId: orgs[0],
      branchId: null,
      actorUserId: crypto.randomUUID(),
      actorRole: "receptionist",
      staffAccess,
      spokenText: text,
      isPatientMentioned: (patient) => isPatientMentioned(patient, text),
      ctx: { linkedDoctorId: null, doctor: null, queue: [], todayDateStr: today } as unknown as ToolExecutionContext["ctx"],
      ...options,
    });
    const action = streamEvent?.type === "page_action" ? streamEvent.action : null;
    const form = action?.type === "OPEN_FORM" && action.form.form === "book_appointment" ? action.form : null;
    const choice = result.needsChoice as { question: string; options: Array<{ value: string }> } | undefined;
    return { form, choice, result, note: action?.type === "OPEN_FORM" ? action.note : undefined };
  };
  const inAWeek = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);

  test("somebody who is not registered is booked with the built-in form", async () => {
    const said = "book Swati Newperson, 27 years old, phone 9000012345, with Dr Asha, she has myopia";
    const args = { patientQuery: "Swati Newperson", age: "27", phone: "9000012345", gender: "female", doctorName: "Dr Asha", date: inAWeek, chiefComplaints: "myopia" };
    const { form, result, note } = await book(args, said);
    assert.equal(form?.patientId, undefined);
    assert.equal(form?.patientName, "Swati Newperson");
    assert.deepEqual([form?.age, form?.phone, form?.gender], ["27", "9000012345", "female"]);
    assert.equal(form?.date, inAWeek);
    assert.equal(form?.chiefComplaints, "myopia");
    // The screen shows the note, and the model reads the same in the result.
    assert.match(note ?? "", /not registered yet/);
    assert.ok(String(result.message).includes(note!));
    // The number was never said, so it stays empty.
    assert.equal((await book({ ...args, phone: "9999999999" }, said)).form?.phone, undefined);
    // The older way to ask opens the same form.
    const older = await book(
      { openBooking: { patientQuery: "Swati Newperson", date: inAWeek, doctorId: "Dr Asha" } },
      said,
      {},
      "control_appointments_page"
    );
    assert.equal(older.form?.patientName, "Swati Newperson");
  });

  test("a registered patient is never registered twice without a question", async () => {
    const found = await book({ patientQuery: "Asha Example", doctorName: "asha", age: 21, newPatient: true }, "book Asha Example, 21");
    assert.equal(found.form?.patientId, ids.asha.patient);
    const namesake = await book({ patientQuery: "Asha Example", doctorName: "asha", age: 60 }, "book Asha Example, 60 years");
    assert.equal(namesake.form, null);
    assert.deepEqual(namesake.choice?.options.map((o) => o.value), ["Asha Example · EVA-1", "New patient: Asha Example"]);
    const picked = await book(
      { patientQuery: "New patient: Asha Example", doctorName: "asha", age: 60 },
      "book Asha Example, 60 years New patient: Asha Example"
    );
    assert.equal(picked.form?.patientName, "Asha Example");
    const kept = await book(
      { patientQuery: "Asha Example · EVA-1", doctorName: "asha", age: 60 },
      "book Asha Example, 60 years Asha Example · EVA-1"
    );
    assert.equal(kept.form?.patientId, ids.asha.patient);
  });

  test("a day without an open time still opens the form and says why", async (t) => {
    t.mock.method(AppointmentDomainService, "getAvailableSlotsWithContext", async () => ({
      slots: [],
      unavailableReason: "Dr Asha does not work on this day.",
    }));
    const args = { patientQuery: "Asha Example", doctorName: "asha", date: inAWeek };
    const { form, note } = await book(args, "book Asha Example with Dr Asha in a week");
    assert.equal(form?.date, inAWeek);
    assert.equal(form?.timeSlot, undefined);
    assert.match(note ?? "", /no time is open\. Dr Asha does not work on this day\./);
  });

  test("a new patient needs the registration tick, and a name that was really said", async () => {
    const args = { patientQuery: "Swati Newperson", doctorName: "asha", date: inAWeek };
    const denied = await book(args, "book Swati Newperson", {
      access: { controls: { canCreatePatients: false } },
    });
    assert.equal(denied.form, null);
    assert.match(String(denied.result.error), /Registering new patients is not enabled/);
    const invented = await book(args, "book an appointment");
    assert.equal(invented.form, null);
    assert.match(String(invented.result.error), /could not find a patient/);
  });

  test("an unknown doctor is asked for, and a past day is not booked", async () => {
    const who = { patientQuery: "Asha Example" };
    const asked = await book({ ...who, doctorName: "Zubin" }, "book Asha Example with Zubin");
    assert.match(asked.choice?.question ?? "", /could not find a doctor called "Zubin"/);
    assert.equal(asked.choice?.options.length, 2);
    assert.equal((await book({ ...who, doctorName: "Aasha" }, "book Asha Example with Aasha")).form?.patientId, ids.asha.patient);
    const past = await book({ ...who, doctorName: "asha", date: "2020-01-01" }, "book Asha Example for 1 January 2020");
    assert.match(String(past.result.error), /in the past/);
  });

  test("a step that breaks says so, and the other steps still run", async (t) => {
    t.mock.method(console, "error", () => {});
    t.mock.method(EvaLookupService, "findDoctors", async () => {
      throw new Error("Failed query: select ... params: Asha Example");
    });
    const { result, actions } = await speak("book her with Dr Asha, and chief complaint itching", [
      [["prepare_followup_booking", { doctorName: "Asha" }], complaint],
    ]);
    assert.deepEqual(actions.map((a) => a.type), ["OPD_PATCH_WORKUP"]);
    assert.match(result.errors[0], /^Opening the booking form did not work\./);
    assert.doesNotMatch(result.errors[0], /Asha|query/);
  });

  test("without the OPD page nothing is filled, whatever the model plans", async () => {
    const { result, actions } = await speak("chief complaint itching", [[complaint]], ["patients", "copilot"]);
    assert.deepEqual(actions, []);
    assert.ok(result.errors.length > 0);
    assert.equal(result.summary, "Nothing was changed.");
  });
});
