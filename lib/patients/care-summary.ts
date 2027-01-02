import type { CareBillingStatus, MedicineCourse } from "@/lib/patients/medicine-billing";

interface CareBill {
  status: CareBillingStatus;
  invoiceId: string | null;
  invoiceNumber: string | null;
}

export interface CareMedicine {
  prescriptionId: string;
  prescriptionItem: number;
  appointmentId: string | null;
  prescribedAt: string;
  doctorName: string | null;
  name: string;
  genericName: string | null;
  dosage: string;
  frequency: string;
  durationDays: number | null;
  instructions: string;
  /** Tablets or capsules for the whole course, null when it cannot be counted. */
  quantity: number | null;
  course: MedicineCourse;
  /** Null when this person may not see bills. */
  bill: CareBill | null;
}

export interface CareTest {
  id: string;
  appointmentId: string;
  name: string;
  orderedAt: string;
  isCancelled: boolean;
  bill: CareBill | null;
}

export interface CareTherapyPlan {
  id: string;
  consultationId: string | null;
  name: string;
  status: "DRAFT" | "ACTIVE" | "COMPLETED" | "CANCELLED";
  sessions: number;
  completedSessions: number;
  isWithdrawn: boolean;
  /** Ordered on the OPD form, so the bill form can fill it in for the visit. */
  isOpdOrder: boolean;
  createdAt: string;
  bill: CareBill | null;
}

export interface CareMoney {
  billed: number;
  paid: number;
  balanceDue: number;
  unpaidBills: number;
  draftBills: number;
}

/** What was prescribed and ordered for a patient, and how far each item is billed. */
export interface PatientCareSummary {
  medicines: CareMedicine[];
  tests: CareTest[];
  therapies: CareTherapyPlan[];
  /** Null when this person may not see bills. */
  money: CareMoney | null;
}

export const isCurrentMedicine = (medicine: CareMedicine) =>
  medicine.course.state === "ACTIVE" || medicine.course.state === "NO_END_DATE";

/** An approved medicine, wanted test or wanted therapy that nobody has put on a bill yet. */
export function unbilledItems(care: PatientCareSummary) {
  const isOpen = (bill: CareBill | null) => bill?.status === "NOT_BILLED";
  return {
    medicines: care.medicines.filter((m) => m.course.state !== "DRAFT" && isOpen(m.bill)),
    tests: care.tests.filter((t) => !t.isCancelled && isOpen(t.bill)),
    therapies: care.therapies.filter(
      (t) => !t.isWithdrawn && t.status !== "CANCELLED" && isOpen(t.bill)
    ),
  };
}
