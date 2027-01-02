import { parseDoseFrequency } from "@/utils/dose-parser";

/**
 * Bills could not point to a prescribed medicine before this day. Older medicines without a
 * link may well be billed, so they are never reported as unbilled.
 */
export const MEDICINE_LINKS_SINCE = "2027-01-02";

const DAY_MS = 86_400_000;

/** Where a prescribed item stands on its way from the doctor to the cashier. */
export type CareBillingStatus = "NOT_BILLED" | "DRAFT_BILL" | "BILLED" | "PAID" | "NOT_LINKED";

export interface MedicineLink {
  prescriptionId: string;
  /** Position in the prescription. It is stable, because an approved prescription is locked. */
  prescriptionItem: number;
}

export interface BillableMedicine extends MedicineLink {
  name: string;
  /** Null when the dose does not say how many, for example for eye drops. */
  quantity: number | null;
}

export interface BillForStatus {
  id: string;
  invoiceNumber: string;
  status: string;
  paymentStatus?: string | null;
  items: unknown;
}

export interface BilledOn {
  status: CareBillingStatus;
  invoiceId: string | null;
  invoiceNumber: string | null;
}

export const medicineLinkKey = (link: MedicineLink) =>
  `${link.prescriptionId}:${link.prescriptionItem}`;

/** The prescribed medicines that the lines of a bill stand for, each once. */
export function collectMedicineLinks(items: unknown): MedicineLink[] {
  if (!Array.isArray(items)) return [];
  const byKey = new Map<string, MedicineLink>();
  for (const item of items as Array<Partial<MedicineLink> | null>) {
    if (typeof item?.prescriptionId !== "string" || !Number.isInteger(item.prescriptionItem)) continue;
    const link = {
      prescriptionId: item.prescriptionId,
      prescriptionItem: item.prescriptionItem as number,
    };
    byKey.set(medicineLinkKey(link), link);
  }
  return [...byKey.values()];
}

/** True when two lines of one bill charge for the same prescribed medicine. */
export function hasRepeatedMedicine(items: unknown): boolean {
  if (!Array.isArray(items)) return false;
  const linked = items.filter((item) => collectMedicineLinks([item]).length > 0);
  return linked.length !== collectMedicineLinks(items).length;
}

export function billStatusOf(bill: Pick<BillForStatus, "status" | "paymentStatus">): CareBillingStatus | null {
  if (bill.status === "VOID") return null;
  if (bill.status === "DRAFT") return "DRAFT_BILL";
  return bill.status === "PAID" || bill.paymentStatus === "paid" ? "PAID" : "BILLED";
}

const RANK: Record<CareBillingStatus, number> = {
  NOT_LINKED: 0,
  NOT_BILLED: 0,
  DRAFT_BILL: 1,
  BILLED: 2,
  PAID: 3,
};

/** The bill of each linked medicine. An issued bill wins over a draft, a cancelled one is ignored. */
export function indexMedicineBills(bills: BillForStatus[]): Map<string, BilledOn> {
  const index = new Map<string, BilledOn>();
  for (const bill of bills) {
    const status = billStatusOf(bill);
    if (!status) continue;
    for (const link of collectMedicineLinks(bill.items)) {
      const key = medicineLinkKey(link);
      const known = index.get(key);
      if (known && RANK[known.status] >= RANK[status]) continue;
      index.set(key, { status, invoiceId: bill.id, invoiceNumber: bill.invoiceNumber });
    }
  }
  return index;
}

const clinicDay = (value: Date | string) =>
  new Date(value).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

export function medicineBilling(
  index: Map<string, BilledOn>,
  link: MedicineLink,
  prescribedAt: Date | string
): BilledOn {
  return (
    index.get(medicineLinkKey(link)) ?? {
      status: clinicDay(prescribedAt) < MEDICINE_LINKS_SINCE ? "NOT_LINKED" : "NOT_BILLED",
      invoiceId: null,
      invoiceNumber: null,
    }
  );
}

export type MedicineCourse =
  | { state: "DRAFT" }
  | { state: "ACTIVE"; dayNumber: number; daysLeft: number; endsOn: string }
  | { state: "COMPLETED"; endedOn: string }
  /** The doctor gave no number of days, so nobody can say when it ends. */
  | { state: "NO_END_DATE" };

/** How far the prescribed course is, counting the day of the prescription as day 1. */
export function medicineCourse(
  rx: { status: string; prescribedAt: Date | string },
  durationDays: number | null | undefined,
  now: Date = new Date()
): MedicineCourse {
  if (rx.status !== "APPROVED") return { state: "DRAFT" };
  if (!durationDays || durationDays <= 0) return { state: "NO_END_DATE" };
  const start = Date.parse(clinicDay(rx.prescribedAt));
  const today = Date.parse(clinicDay(now));
  const last = new Date(start + (durationDays - 1) * DAY_MS).toISOString().slice(0, 10);
  const daysLeft = Math.round((Date.parse(last) - today) / DAY_MS) + 1;
  if (daysLeft <= 0) return { state: "COMPLETED", endedOn: last };
  return {
    state: "ACTIVE",
    dayNumber: Math.max(1, Math.round((today - start) / DAY_MS) + 1),
    daysLeft,
    endsOn: last,
  };
}

const COUNTED = /\b(tab|tabs|tablet|tablets|cap|caps|capsule|capsules)\b/i;
const DOSE_PATTERN = /(^|\s)[\d.]+\s*-\s*[\d.]+\s*-\s*[\d.]+|\b(OD|BD|BID|TDS|TID|QID|HS|QHS)\b/i;

/**
 * Tablets or capsules needed for the whole course. Null for drops, ointments and syrups, and
 * whenever the dose is not written in a form that can be counted. It is never guessed.
 */
export function medicineQuantity(item: {
  brandName?: string | null;
  dosage?: string | null;
  frequency?: string | null;
  durationDays?: number | null;
}): number | null {
  if (!item.durationDays || item.durationDays <= 0) return null;
  const dosage = item.dosage ?? "";
  if (!COUNTED.test(`${item.brandName ?? ""} ${dosage}`)) return null;
  const pattern = [item.frequency ?? "", dosage].find((text) => DOSE_PATTERN.test(text));
  if (!pattern) return null;
  const dose = parseDoseFrequency(pattern.match(DOSE_PATTERN)![0], item.durationDays);
  // "2 tablets" with "BD" is two each time. In "1-0-1" the numbers already say how many.
  const each = /-/.test(dose.frequency) && /-/.test(pattern)
    ? 1
    : Number(/(\d+(?:\.\d+)?)\s*(?:tab|cap)/i.exec(dosage)?.[1] ?? 1);
  const total = Math.ceil(dose.dailyDoses * item.durationDays * each);
  return total > 0 ? total : null;
}
