import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, test } from "node:test";
import { splitListText } from "@/lib/allergies";
import { evaStoreActions } from "@/lib/eva/eva-store";
import { isSameEvaForm, type EvaFormRequest } from "@/lib/eva/form-request";
import { getDefaultAccessForRole } from "@/lib/staff-access";
import type { EvaAccessSnapshot } from "@/modules/ai/copilot/access-policy";
import {
  executeCopilotTool,
  type ToolExecutionContext,
} from "@/modules/ai/copilot/tool-registry";

const patientId = crypto.randomUUID();
const linkedDoctorId = crypto.randomUUID();

const accessOf = (change: Partial<EvaAccessSnapshot> = {}): EvaAccessSnapshot => ({
  ...getDefaultAccessForRole("doctor"),
  role: "doctor",
  ...change,
});

/** Runs a tool that needs no records, and returns the form it opens. */
async function open(
  tool: string,
  args: Record<string, unknown>,
  options: Partial<ToolExecutionContext> = {}
) {
  const { result, streamEvent } = await executeCopilotTool(tool, args, {
    organizationId: crypto.randomUUID(),
    branchId: null,
    actorUserId: crypto.randomUUID(),
    actorRole: "doctor",
    staffAccess: accessOf(),
    patientId,
    ctx: { linkedDoctorId, doctor: null, queue: [], todayDateStr: "2026-12-30" } as unknown as ToolExecutionContext["ctx"],
    ...options,
  });
  const action = streamEvent?.type === "page_action" ? streamEvent.action : null;
  return { result, form: action?.type === "OPEN_FORM" ? action.form : null };
}
/** Without the values that were left empty. */
const given = (form: EvaFormRequest | null) => JSON.parse(JSON.stringify(form));

describe("built-in forms that Eva opens", () => {
  test("a new patient needs only a name, and nothing is made up", async () => {
    const { form } = await open("prepare_register_patient", { fullName: "Demo Person", age: 34 });
    assert.deepEqual(given(form), { form: "register_patient", fullName: "Demo Person", age: "34" });
  });

  test("an enquiry opens without a phone number, with the notes in its reason", async () => {
    const { form } = await open("prepare_create_enquiry", {
      patientName: "Demo Caller",
      chiefComplaint: "Lens price",
      notes: "Call after 5",
    });
    assert.deepEqual(given(form), {
      form: "new_enquiry",
      patientName: "Demo Caller",
      chiefComplaint: "Lens price. Call after 5",
    });
  });

  test("patient changes carry only what was said", async () => {
    const { form, result } = await open("prepare_update_patient", { allergies: ["Sulfa"] });
    assert.deepEqual(given(form), { form: "edit_patient", patientId, allergies: ["Sulfa"] });
    assert.match(String(result.message), /not saved yet/);
    assert.equal((await open("prepare_update_patient", {})).form, null);
  });

  test("a doctor blocks their own time, and unspoken times stay empty", async () => {
    const { form } = await open("preview_block_doctor_slot", { startDate: "2027-01-06" });
    assert.deepEqual(given(form), {
      form: "block_time",
      doctorId: linkedDoctorId,
      startDate: "2027-01-06",
      endDate: "2027-01-06",
      isFullDay: false,
    });
    const owner = await open(
      "preview_block_doctor_slot",
      { startDate: "2027-01-06", wholeDay: true, startTime: "9:00" },
      { actorRole: "owner", staffAccess: accessOf({ role: "owner" }) }
    );
    assert.deepEqual(given(owner.form), {
      form: "block_time",
      startDate: "2027-01-06",
      endDate: "2027-01-06",
      isFullDay: true,
    });
  });

  test("a day without a year is the next one to come", async () => {
    const startOf = async (startDate: string, spokenText: string) => {
      const { form } = await open("preview_block_doctor_slot", { startDate }, { spokenText });
      return form?.form === "block_time" ? form.startDate : null;
    };
    assert.equal(await startOf("2026-01-08", "leave on 8 January"), "2027-01-08");
    assert.equal(await startOf("2026-01-08", "leave on 8 January 2026"), "2026-01-08");
    assert.equal(await startOf("2026-12-29", "leave yesterday"), "2026-12-29");
  });

  test("Staff Access decides, also when only one page or control is missing", async () => {
    const opdOnly = accessOf({ allowedPages: ["opd", "copilot"] });
    for (const [tool, args] of [
      ["prepare_create_enquiry", { patientName: "Demo Caller" }],
      ["preview_block_doctor_slot", { startDate: "2027-01-06" }],
    ] as const) {
      const { form, result } = await open(tool, args, { staffAccess: opdOnly });
      assert.equal(form, null, tool);
      assert.match(String(result.error), /not enabled/);
    }
    const noEdit = accessOf();
    const { form } = await open(
      "prepare_update_patient",
      { city: "Pune" },
      { staffAccess: { ...noEdit, controls: { ...noEdit.controls, canEditPatients: false } } }
    );
    assert.equal(form, null);
  });
});

test("one form is not opened twice, and other forms wait behind it", () => {
  const edit: EvaFormRequest = { form: "edit_patient", patientId, city: "Pune" };
  assert.equal(evaStoreActions.openForm(edit), true);
  assert.equal(evaStoreActions.openForm({ ...edit, city: "Nashik" }), false);
  assert.equal(evaStoreActions.openForm({ form: "register_patient", fullName: "Demo" }), true);
  assert.equal(isSameEvaForm(edit, { ...edit, patientId: crypto.randomUUID() }), false);
  const booking: EvaFormRequest = { form: "book_appointment", patientName: "Demo One" };
  assert.equal(isSameEvaForm(booking, { ...booking, patientName: "Demo Two" }), false);
});

test("commas inside the details of an allergy do not split it", () => {
  assert.deepEqual(splitListText("Penicillin (drug, severe: rash, swelling), Dust ,"), [
    "Penicillin (drug, severe: rash, swelling)",
    "Dust",
  ]);
});
