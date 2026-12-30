import assert from "node:assert/strict";
import test from "node:test";
import { mergeWorkupPatch, normalizeWorkupPatch } from "@/lib/eva/workup-patch";
import { isIdentifiedInSpeech, matchQueuePatient, spokenPartOfName } from "@/lib/eva/patient-match";
import { buildBillLines, type BillLine } from "@/lib/eva/bill-prefill";
import { generalOpdSchema } from "@/lib/validations/opd-workup";
import {
  buildVoicePlanResponseSchema,
  coercePatchOpdWorkupArgs,
} from "@/modules/ai/copilot/voice-planner";
import { validateCopilotToolArgs } from "@/modules/ai/copilot/tool-schemas";
import { canUseEvaTool } from "@/modules/ai/copilot/access-policy";

const generalDefaults = generalOpdSchema.parse({}) as Record<string, unknown>;

test("Eva plan schema: every field is required, so the model cannot omit commands", () => {
  const schema = buildVoicePlanResponseSchema(["select_opd_patient"]);
  assert.deepEqual(schema.required, [
    "commands",
    "summary",
    "needsFullContextRetry",
    "clarification",
  ]);
  assert.match(JSON.stringify(schema), /"enum":\["select_opd_patient"\]/);
});

test("Eva workup: an untouched default is replaced and a doctor's value is not", () => {
  const { patch } = normalizeWorkupPatch("GENERAL_OPD", {
    durationValue: 4,
    durationUnit: "months",
    chiefComplaint: "Headache",
  });
  const first = mergeWorkupPatch({
    reason: "GENERAL_OPD",
    current: generalDefaults,
    defaults: generalDefaults,
    patch,
  });
  assert.equal(first.conflicts.length, 0);
  const next = first.next as Record<string, unknown>;
  assert.equal(next.durationValue, "4");
  assert.match(String(next.durationUnit), /month/i);

  const change = { durationValue: "2", durationUnit: "weeks" };
  const kept = mergeWorkupPatch({
    reason: "GENERAL_OPD",
    current: next,
    defaults: generalDefaults,
    patch: normalizeWorkupPatch("GENERAL_OPD", change).patch,
  });
  assert.equal((kept.next as Record<string, unknown>).durationValue, "4");
  assert.ok(kept.conflicts.length > 0);

  const corrected = mergeWorkupPatch({
    reason: "GENERAL_OPD",
    current: next,
    defaults: generalDefaults,
    patch: normalizeWorkupPatch("GENERAL_OPD", change).patch,
    overwrite: true,
  });
  assert.equal((corrected.next as Record<string, unknown>).durationValue, "2");
  assert.equal(corrected.conflicts.length, 0);
});

test("Eva workup: a lens power is never half-applied over an existing one", () => {
  const blank = generalDefaults.prescription as Record<string, string>;
  const result = mergeWorkupPatch({
    reason: "GENERAL_OPD",
    current: { ...generalDefaults, prescription: { ...blank, odSph: "-2.00" } },
    defaults: generalDefaults,
    patch: { prescription: { odSph: "-3.00", odCyl: "-0.50", odAxis: "90", osSph: "-1.00" } },
  });
  const rx = (result.next as Record<string, Record<string, string>>).prescription;
  assert.deepEqual([rx.odSph, rx.odCyl, rx.odAxis, rx.osSph], ["-2.00", "", "", "-1.00"]);
  assert.equal(result.conflicts.length, 3);
});

test("Eva workup: a field the form does not have is reported, not dropped", () => {
  const { unplaced } = normalizeWorkupPatch("GENERAL_OPD", { favouriteColour: "blue" });
  assert.deepEqual(unplaced, [{ path: "favouriteColour", value: "blue" }]);
});

test("Eva workup: values beside `patch` are merged into it", () => {
  const args = coercePatchOpdWorkupArgs({
    patch: { chiefComplaint: "Headache" },
    remarks: "Review",
    overwrite: true,
  });
  assert.deepEqual(args, {
    overwrite: true,
    patch: { remarks: "Review", chiefComplaint: "Headache" },
  });
});

const queue = [
  { id: "a1", patientId: "p1", patientName: "Rahul Test", patientUhid: "MRD-1", patientPhone: "+91 90000 00001", tokenNumber: 1 },
  { id: "a2", patientId: "p2", patientName: "Rahul Sample", patientUhid: "MRD-2", patientPhone: "9000000002", tokenNumber: 2 },
  { id: "a3", patientId: "p3", patientName: "Priya Demo", patientUhid: "MRD-3", patientPhone: "9000000003", tokenNumber: 12 },
];

test("Eva patient match: a shared first name is ambiguous, never the first match", () => {
  const result = matchQueuePatient(queue, { query: "Rahul" });
  assert.equal(result.kind, "ambiguous");
});

test("Eva patient match: full name, MRD, token and phone each find one patient", () => {
  for (const [query, id] of [
    ["Mr. Rahul Sample", "a2"],
    ["mrd-3", "a3"],
    ["token 2", "a2"],
    ["9000000001", "a1"],
    ["Priya", "a3"],
  ]) {
    const result = matchQueuePatient(queue, { query });
    assert.equal(result.kind === "match" && result.entry.id, id, query);
  }
  assert.equal(matchQueuePatient(queue, { query: "Unknown" }).kind, "none");
  assert.equal(matchQueuePatient(queue, { query: "7" }).kind, "none");
});

test("Eva patient match: a name the model completed is cut back to what was spoken", () => {
  assert.equal(spokenPartOfName("Rahul Test", "Rahul has arrived, select him"), "rahul");
  assert.equal(spokenPartOfName("Rahul Test", "select the next patient"), undefined);
  assert.equal(isIdentifiedInSpeech(queue[0], "open Rahul, token 1"), true);
  assert.equal(isIdentifiedInSpeech(queue[0], "open Rahul, token 2"), false);
});

const consultationLine: BillLine = {
  id: "auto",
  description: "General Eye Consultation",
  category: "consultation",
  quantity: 1,
  unitPrice: 800,
  gstRate: 0,
  discount: 0,
  amount: 800,
};
const catalog = [
  { title: "General Eye Consultation", category: "consultation" as const, unitPrice: 800, gstRate: 0 },
  { title: "OCT Scan", category: "lab_test" as const, unitPrice: 1800, gstRate: 18 },
  { title: "Topography Basic", category: "lab_test" as const, unitPrice: 900, gstRate: 0 },
  { title: "Topography Advanced", category: "lab_test" as const, unitPrice: 1500, gstRate: 0 },
];
const billBase = { catalog, current: [consultationLine], untouched: true, idPrefix: "t" };

test("Eva bill: missing prices come from the price list and are never guessed", () => {
  const { lines, warnings } = buildBillLines({
    ...billBase,
    spoken: [
      { description: "OCT" },
      { description: "Topography" },
      { description: "Unlisted service" },
    ],
  });
  assert.deepEqual(lines.map((l) => l.unitPrice), [1800, 0, 0]);
  assert.equal(lines[0].gstRate, 18);
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /several services/);
});

test("Eva bill: a dictated consultation replaces the automatic one", () => {
  const { lines } = buildBillLines({
    ...billBase,
    spoken: [{ description: "Consultation", unitPrice: 500 }],
  });
  assert.deepEqual(lines.map((l) => l.unitPrice), [500]);
});

test("Eva bill: lines a person entered are kept", () => {
  const { lines, warnings } = buildBillLines({
    ...billBase,
    untouched: false,
    discountPercent: 10,
    spoken: [{ description: "OCT Scan", quantity: 2 }],
  });
  assert.equal(lines.length, 2);
  assert.equal(lines[1].amount, 3240);
  assert.equal(warnings.length, 2);
});

test("Eva tools: spoken amounts, durations and payment modes are understood", () => {
  const bill = validateCopilotToolArgs("control_billing_page", {
    prefillInvoice: {
      patientQuery: "Priya",
      items: [{ description: "OCT", unitPrice: "₹1,200", category: "scan" }],
      paymentMode: "GPay",
    },
  });
  assert.ok(bill.success, JSON.stringify(bill));
  assert.match(JSON.stringify(bill), /"unitPrice":1200.*"paymentMode":"upi"/);
});

test("Eva access: a restricted role cannot prepare a bill or save a workup", () => {
  const access = {
    role: "doctor",
    allowedPages: ["opd"],
    controls: { canUseAiCopilot: true, canCreateInvoices: true },
  };
  assert.equal(canUseEvaTool("prefill_opd_billing", access).allowed, false);
  assert.equal(
    canUseEvaTool("save_opd_workup", { ...access, allowedPages: ["billing"] }).allowed,
    false
  );
});
