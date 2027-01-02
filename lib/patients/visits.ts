import type {
  PatientAppointmentRecord,
  PatientInvoiceRecord,
  PatientPrescriptionRecord,
  PatientWorkupRecord,
} from "@/components/patients/PatientDocumentModal";
import {
  unbilledItems,
  type CareTest,
  type CareTherapyPlan,
  type PatientCareSummary,
} from "@/lib/patients/care-summary";

/** One visit with everything that was written, ordered and billed for it. */
export interface PatientVisit {
  key: string;
  /** YYYY-MM-DD */
  date: string;
  /** Null for records that were saved without an appointment. */
  appointment: PatientAppointmentRecord | null;
  workups: PatientWorkupRecord[];
  prescriptions: PatientPrescriptionRecord[];
  tests: CareTest[];
  therapies: CareTherapyPlan[];
  invoices: PatientInvoiceRecord[];
}

const clinicDay = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? value
    : new Date(value).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** Puts every record under its visit. Records without an appointment are grouped by day. */
export function groupVisits(records: {
  appointments: PatientAppointmentRecord[];
  workups: PatientWorkupRecord[];
  prescriptions: PatientPrescriptionRecord[];
  invoices: PatientInvoiceRecord[];
  care: Pick<PatientCareSummary, "tests" | "therapies">;
}): PatientVisit[] {
  const visits = new Map<string, PatientVisit>();
  const visitOf = (appointmentId: string | null | undefined, date: string) => {
    const key = appointmentId ?? `day:${clinicDay(date)}`;
    let visit = visits.get(key);
    if (!visit) {
      visit = {
        key,
        date: clinicDay(date),
        appointment: null,
        workups: [],
        prescriptions: [],
        tests: [],
        therapies: [],
        invoices: [],
      };
      visits.set(key, visit);
    }
    return visit;
  };

  for (const appointment of records.appointments) {
    visitOf(appointment.id, appointment.appointmentDate).appointment = appointment;
  }
  const visitOfWorkup = new Map<string, PatientVisit>();
  for (const workup of records.workups) {
    const visit = visitOf(workup.appointmentId, workup.consultationDate);
    visit.workups.push(workup);
    visitOfWorkup.set(workup.id, visit);
  }
  for (const rx of records.prescriptions) visitOf(rx.appointmentId, rx.createdAt).prescriptions.push(rx);
  for (const test of records.care.tests) visitOf(test.appointmentId, test.orderedAt).tests.push(test);
  for (const invoice of records.invoices) visitOf(invoice.appointmentId, invoice.createdAt).invoices.push(invoice);
  for (const plan of records.care.therapies) {
    if (plan.consultationId) visitOfWorkup.get(plan.consultationId)?.therapies.push(plan);
  }
  return [...visits.values()].sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      (b.appointment?.timeSlot ?? "").localeCompare(a.appointment?.timeSlot ?? "")
  );
}

export type StepState = "done" | "current" | "todo" | "skipped";

export interface JourneyStep {
  id: "seen" | "prescribed" | "billed" | "paid";
  label: string;
  detail: string;
  state: StepState;
}

const CLOSED = new Set(["cancelled", "no_show"]);

/** Counts what is still to be billed in one visit. */
export function visitUnbilled(visit: PatientVisit, care: PatientCareSummary) {
  const rxIds = new Set(visit.prescriptions.map((rx) => rx.id));
  const testIds = new Set(visit.tests.map((test) => test.id));
  const planIds = new Set(visit.therapies.map((plan) => plan.id));
  const open = unbilledItems(care);
  return {
    medicines: open.medicines.filter((m) => rxIds.has(m.prescriptionId)),
    tests: open.tests.filter((t) => testIds.has(t.id)),
    therapies: open.therapies.filter((t) => planIds.has(t.id)),
  };
}

/** Seen → Prescribed → Billed → Paid, as far as this visit has come. */
export function visitJourney(
  visit: PatientVisit,
  care: PatientCareSummary,
  formatMoney: (amount: number) => string
): JourneyStep[] {
  const status = visit.appointment?.status ?? "completed";
  if (CLOSED.has(status)) return [];
  // A bill made at the counter without a visit has no steps to show.
  if (!visit.appointment && visit.workups.length + visit.prescriptions.length === 0) return [];

  const isSeen = status === "completed" || visit.workups.some((w) => w.status === "FINALIZED");
  const isBeingSeen = ["arrived", "in_consultation"].includes(status) || visit.workups.length > 0;
  const approved = visit.prescriptions.filter((rx) => rx.status === "APPROVED").length;
  const drafts = visit.prescriptions.length - approved;
  const steps: JourneyStep[] = [
    {
      id: "seen",
      label: "Seen",
      detail: isSeen ? "Consultation done" : isBeingSeen ? "In progress" : "Not seen yet",
      state: isSeen ? "done" : isBeingSeen ? "current" : "todo",
    },
    {
      id: "prescribed",
      label: "Prescribed",
      detail:
        drafts > 0
          ? "Waiting for approval"
          : approved > 0
            ? "Approved"
            : isSeen
              ? "No prescription"
              : "Not yet",
      state: drafts > 0 ? "current" : approved > 0 ? "done" : isSeen ? "skipped" : "todo",
    },
  ];
  if (!care.money) return steps;

  const open = visitUnbilled(visit, care);
  const openCount = open.medicines.length + open.tests.length + open.therapies.length;
  const issued = visit.invoices.filter((i) => i.status === "ISSUED" || i.status === "PAID");
  const draftBills = visit.invoices.filter((i) => i.status === "DRAFT").length;
  const due = issued.reduce((sum, i) => sum + Number(i.balanceDue ?? 0), 0);
  steps.push(
    {
      id: "billed",
      label: "Billed",
      detail:
        openCount > 0
          ? `${openCount} ${openCount === 1 ? "item" : "items"} not billed`
          : draftBills > 0
            ? "Draft bill"
            : issued.length > 0
              ? `${issued.length} ${issued.length === 1 ? "bill" : "bills"}`
              : "No bill",
      state: openCount > 0 || draftBills > 0 ? "current" : issued.length > 0 ? "done" : "todo",
    },
    {
      id: "paid",
      label: "Paid",
      detail: issued.length === 0 ? "Nothing to pay yet" : due > 0 ? `${formatMoney(due)} due` : "Fully paid",
      state: issued.length === 0 ? "todo" : due > 0 ? "current" : "done",
    }
  );
  return steps;
}

/** Opens a new bill with the chosen orders filled in for staff to check. */
export function billHref(
  patientId: string,
  options: {
    appointmentId?: string | null;
    doctorId?: string | null;
    prescriptionId?: string | null;
    tests?: boolean;
    therapies?: boolean;
  } = {}
): string {
  const query = new URLSearchParams({ patientId });
  if (options.appointmentId) query.set("appointmentId", options.appointmentId);
  if (options.doctorId) query.set("doctorId", options.doctorId);
  if (options.prescriptionId) query.set("medicines", options.prescriptionId);
  if (options.appointmentId && options.tests) query.set("tests", "1");
  if (options.appointmentId && options.therapies) query.set("therapies", "1");
  return `/billing?${query}`;
}

export function visitBillHref(patientId: string, visit: PatientVisit, care: PatientCareSummary): string {
  const open = visitUnbilled(visit, care);
  return billHref(patientId, {
    appointmentId: visit.appointment?.id,
    doctorId: visit.appointment?.doctorId,
    prescriptionId: open.medicines[0]?.prescriptionId,
    tests: open.tests.length > 0,
    therapies: open.therapies.some((plan) => plan.isOpdOrder),
  });
}
