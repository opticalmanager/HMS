/** The reports a clinic can open. Each one is worked out on the server from saved records. */

export interface ReportColumn {
  header: string;
  key: string;
  align?: "left" | "center" | "right";
  sticky?: boolean;
}

export interface ReportCard {
  label: string;
  value: string;
  variant?: "default" | "paid" | "due" | "warning";
  hint?: string;
}

export type ReportRow = Record<string, string | number | null>;

export interface ReportResult {
  id: ReportId;
  columns: ReportColumn[];
  rows: ReportRow[];
  cards: ReportCard[];
  totals?: Record<string, string | number>;
  /** True when more records exist than fit in one report. Totals are left out then. */
  truncated: boolean;
  generatedAt: string;
}

export type ReportFilterKey = "period" | "doctor" | "mode" | "search";

interface ReportDefinition {
  title: string;
  description: string;
  /** Shows amounts, so it needs "View Financials" in Staff Access. */
  money: boolean;
  filters: ReportFilterKey[];
}

export const REPORTS = {
  bills: {
    title: "Bills",
    description: "Every issued bill of the period. Drafts are left out.",
    money: true,
    filters: ["period", "doctor", "search"],
  },
  bill_items: {
    title: "Bill items",
    description: "Every service and product on the bills of the period.",
    money: true,
    filters: ["period", "doctor", "search"],
  },
  receipts: {
    title: "Payments received",
    description: "Every payment recorded in the period, also for older bills.",
    money: true,
    filters: ["period", "mode", "search"],
  },
  collection_by_day: {
    title: "Collection by day",
    description: "Money received on each day, by payment mode.",
    money: true,
    filters: ["period"],
  },
  collected_by: {
    title: "Collected by",
    description: "Money received by each staff member.",
    money: true,
    filters: ["period", "mode"],
  },
  services: {
    title: "Sales by item",
    description: "How often each service or product was billed, and for how much.",
    money: true,
    filters: ["period", "doctor", "search"],
  },
  doctor_billing: {
    title: "Billing by doctor",
    description: "Bills linked to each doctor's appointments.",
    money: true,
    filters: ["period"],
  },
  discounts: {
    title: "Discounts given",
    description: "Bills of the period that carry a discount.",
    money: true,
    filters: ["period", "doctor", "search"],
  },
  dues: {
    title: "Unpaid bills",
    description: "Bills of the period that still have a balance.",
    money: true,
    filters: ["period", "doctor", "search"],
  },
  gst_by_rate: {
    title: "GST by rate",
    description: "Taxable value and GST for each rate and billing entity.",
    money: true,
    filters: ["period"],
  },
  gst_by_bill: {
    title: "GST by bill",
    description: "Taxable value and GST of each bill, for your accountant.",
    money: true,
    filters: ["period", "search"],
  },
  visits: {
    title: "Appointments",
    description: "Every appointment of the period with its status.",
    money: false,
    filters: ["period", "doctor", "search"],
  },
  doctor_visits: {
    title: "Visits by doctor",
    description: "Booked, completed, cancelled and missed appointments of each doctor.",
    money: false,
    filters: ["period"],
  },
  waiting_times: {
    title: "Waiting times",
    description: "Time from arrival to being called in, and with the doctor.",
    money: false,
    filters: ["period", "doctor", "search"],
  },
  busy_hours: {
    title: "Busy hours",
    description: "Appointments by hour of the day.",
    money: false,
    filters: ["period", "doctor"],
  },
  new_patients: {
    title: "New patients",
    description: "Patients registered in the period.",
    money: false,
    filters: ["period", "search"],
  },
  referrals: {
    title: "Referrals",
    description: "Where the patients registered in the period came from.",
    money: false,
    filters: ["period"],
  },
  medicines_prescribed: {
    title: "Medicines prescribed",
    description: "How often each medicine was prescribed, from approved prescriptions.",
    money: false,
    filters: ["period", "doctor", "search"],
  },
  stock_alerts: {
    title: "Stock to check",
    description: "Batches that have expired or expire within 90 days, and items at or below their reorder level.",
    money: false,
    filters: ["search"],
  },
} as const satisfies Record<string, ReportDefinition>;

export type ReportId = keyof typeof REPORTS;

export interface ReportCategory {
  id: string;
  title: string;
  icon: "Receipt" | "Coins" | "Landmark" | "Stethoscope" | "Users" | "Pill";
  reports: ReportId[];
}

export const REPORT_CATEGORIES: ReportCategory[] = [
  {
    id: "billing",
    title: "Billing",
    icon: "Receipt",
    reports: ["bills", "bill_items", "services", "doctor_billing", "discounts", "dues"],
  },
  {
    id: "collection",
    title: "Collection",
    icon: "Coins",
    reports: ["collection_by_day", "receipts", "collected_by"],
  },
  { id: "gst", title: "GST", icon: "Landmark", reports: ["gst_by_rate", "gst_by_bill"] },
  {
    id: "visits",
    title: "Appointments",
    icon: "Stethoscope",
    reports: ["visits", "doctor_visits", "waiting_times", "busy_hours"],
  },
  { id: "patients", title: "Patients", icon: "Users", reports: ["new_patients", "referrals"] },
  {
    id: "medicines",
    title: "Medicines",
    icon: "Pill",
    reports: ["medicines_prescribed", "stock_alerts"],
  },
];

export function getReport(id: ReportId): ReportDefinition {
  return REPORTS[id];
}

/** The categories a person may open. Without "View Financials" the money reports are left out. */
export function reportCategoriesFor(canSeeMoney: boolean): ReportCategory[] {
  return REPORT_CATEGORIES.map((category) => ({
    ...category,
    reports: category.reports.filter((id) => canSeeMoney || !REPORTS[id].money),
  })).filter((category) => category.reports.length > 0);
}

export type ReportPeriod = "today" | "yesterday" | "last7" | "last30" | "month" | "last_month" | "custom";

export const REPORT_PERIODS: Array<{ id: ReportPeriod; label: string }> = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "last7", label: "Last 7 days" },
  { id: "last30", label: "Last 30 days" },
  { id: "month", label: "This month" },
  { id: "last_month", label: "Last month" },
  { id: "custom", label: "Choose dates" },
];

export const MAX_REPORT_DAYS = 366;

function shiftDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** First and last day of a period, counted from the clinic's own `today` (YYYY-MM-DD). */
export function datesOfPeriod(
  period: Exclude<ReportPeriod, "custom">,
  today: string
): { from: string; to: string } {
  switch (period) {
    case "today":
      return { from: today, to: today };
    case "yesterday":
      return { from: shiftDays(today, -1), to: shiftDays(today, -1) };
    case "last7":
      return { from: shiftDays(today, -6), to: today };
    case "last30":
      return { from: shiftDays(today, -29), to: today };
    case "month":
      return { from: `${today.slice(0, 8)}01`, to: today };
    case "last_month": {
      const lastDay = shiftDays(`${today.slice(0, 8)}01`, -1);
      return { from: `${lastDay.slice(0, 8)}01`, to: lastDay };
    }
  }
}
