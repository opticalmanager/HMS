import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { ClinicService } from "@/services/domain/clinic-service";
import type {
  ReportCard,
  ReportColumn,
  ReportId,
  ReportResult,
  ReportRow,
} from "@/lib/reports-catalog";

/** More rows than this are not useful on a screen, and would load the server for nothing. */
export const MAX_REPORT_ROWS = 5000;
const EXPIRY_ALERT_DAYS = 90;

export interface ReportInput {
  reportId: ReportId;
  /** Clinic-local days, YYYY-MM-DD, both included. */
  from: string;
  to: string;
  doctorId?: string | null;
  paymentMode?: string | null;
  search?: string | null;
  /** Branches to count, or null for the whole clinic. */
  branchIds: string[] | null;
}

interface Scope extends ReportInput {
  clinicId: string;
  timezone: string;
}

type Built = Pick<ReportResult, "columns" | "rows" | "cards" | "totals">;
type Totals = Record<string, number>;

const rupees = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const money = (value: number) => rupees.format(Math.round(value * 100) / 100);
const inr = (value: number) => `₹${money(value)}`;

const text = (header: string, key: string, sticky = false): ReportColumn => ({ header, key, sticky });
const right = (header: string, key: string): ReportColumn => ({ header, key, align: "right" });

async function query(statement: SQL): Promise<ReportRow[]> {
  const rows = await db.execute(statement);
  return rows as unknown as ReportRow[];
}

const num = (row: ReportRow, key: string) => Number(row[key]) || 0;

function sum(rows: ReportRow[], keys: string[]): Totals {
  const totals: Totals = {};
  for (const key of keys) totals[key] = rows.reduce((acc, row) => acc + num(row, key), 0);
  return totals;
}

/** Writes amounts with two decimals and leaves the other columns alone. */
function withMoney(rows: ReportRow[], keys: string[]): ReportRow[] {
  return rows.map((row) => {
    const shown = { ...row };
    for (const key of keys) shown[key] = money(num(row, key));
    return shown;
  });
}

function moneyTotals(totals: Totals, amounts: string[]): Record<string, string | number> {
  return Object.fromEntries(
    Object.entries(totals).map(([key, value]) => [key, amounts.includes(key) ? money(value) : value])
  );
}

function inBranches(column: SQL, branchIds: string[] | null): SQL {
  if (!branchIds) return sql``;
  if (branchIds.length === 0) return sql`AND false`;
  return sql`AND ${column} IN (${sql.join(
    branchIds.map((id) => sql`${id}::uuid`),
    sql`, `
  )})`;
}

/** Compares the stored moment with the clinic's own days, in a form an index can serve. */
function inPeriod(column: SQL, scope: Scope): SQL {
  return sql`AND ${column} >= (${scope.from}::date)::timestamp AT TIME ZONE ${scope.timezone}
    AND ${column} < (${scope.to}::date + 1)::timestamp AT TIME ZONE ${scope.timezone}`;
}

function contains(columns: SQL[], search: string | null | undefined): SQL {
  const wanted = search?.trim();
  if (!wanted) return sql``;
  const pattern = `%${wanted.replace(/[\\%_]/g, "\\$&")}%`;
  return sql`AND (${sql.join(
    columns.map((column) => sql`${column} ILIKE ${pattern}`),
    sql` OR `
  )})`;
}

const localTime = (column: SQL, scope: Scope, format = "DD Mon YYYY, HH12:MI AM") =>
  sql`to_char(${column} AT TIME ZONE ${scope.timezone}, ${format})`;

const LIMIT = sql`LIMIT ${MAX_REPORT_ROWS + 1}`;

/** Bills with their patient, doctor and discount. Line discounts live inside `items`. */
function billsFrom(scope: Scope, condition: SQL): SQL {
  const doctor = scope.doctorId ? sql`AND a.doctor_id = ${scope.doctorId}::uuid` : sql``;
  return sql`
    FROM invoices i
    LEFT JOIN patients p ON p.id = i.patient_id AND p.organization_id = i.organization_id
    LEFT JOIN appointments a ON a.id = i.appointment_id AND a.organization_id = i.organization_id
    LEFT JOIN doctors d ON d.id = a.doctor_id AND d.organization_id = i.organization_id
    LEFT JOIN profiles b ON b.id = i.biller_id AND b.organization_id = i.organization_id
    LEFT JOIN "user" bu ON bu.id = i.biller_id
    LEFT JOIN LATERAL (
      SELECT coalesce(sum(nullif(it->>'discount', '')::numeric), 0) AS line_discount
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(i.items) = 'array' THEN i.items ELSE '[]'::jsonb END) it
    ) x ON true
    WHERE i.organization_id = ${scope.clinicId}::uuid
      ${inPeriod(sql`i.created_at`, scope)}
      ${inBranches(sql`i.branch_id`, scope.branchIds)}
      ${doctor}
      ${condition}
      ${contains([sql`p.full_name`, sql`p.uhid`, sql`i.invoice_number`], scope.search)}`;
}

const ISSUED = sql`AND i.status IN ('ISSUED', 'PAID')`;

async function billRows(scope: Scope, condition: SQL): Promise<ReportRow[]> {
  return query(sql`
    SELECT i.invoice_number AS "billNo", ${localTime(sql`i.created_at`, scope)} AS "date",
      p.full_name AS "patientName", p.uhid AS "uhid", d.full_name AS "doctor", coalesce(bu.name, b.full_name) AS "biller",
      i.subtotal::float8 AS "taxable", (i.discount_total + x.line_discount)::float8 AS "discount",
      i.tax_total::float8 AS "gst", i.grand_total::float8 AS "total",
      i.amount_paid::float8 AS "paid", i.balance_due::float8 AS "balance",
      CASE i.payment_status WHEN 'paid' THEN 'PAID' WHEN 'partially_paid' THEN 'PARTIAL' ELSE 'UNPAID' END AS "status"
    ${billsFrom(scope, condition)}
    ORDER BY i.created_at DESC ${LIMIT}`);
}

const BILL_AMOUNTS = ["taxable", "discount", "gst", "total", "paid", "balance"];
const BILL_COLUMNS: ReportColumn[] = [
  text("Bill no.", "billNo", true),
  text("Date", "date"),
  text("Patient", "patientName"),
  text("UHID", "uhid"),
  text("Doctor", "doctor"),
  right("Discount", "discount"),
  right("Before GST", "taxable"),
  right("GST", "gst"),
  right("Total", "total"),
  right("Paid", "paid"),
  right("Balance", "balance"),
  text("Status", "status"),
  text("Billed by", "biller"),
];

function billReport(rows: ReportRow[], cards: (totals: Totals) => ReportCard[]): Built {
  const totals = sum(rows, BILL_AMOUNTS);
  return {
    columns: BILL_COLUMNS,
    rows: withMoney(rows, BILL_AMOUNTS),
    cards: cards(totals),
    totals: moneyTotals(totals, BILL_AMOUNTS),
  };
}

const PAYMENT_MODES: Record<string, string> = {
  cash: "Cash",
  upi: "UPI",
  card: "Card",
  netbanking: "Net banking",
  insurance: "Insurance",
};

function paymentsFrom(scope: Scope): SQL {
  return sql`
    FROM payments y
    LEFT JOIN invoices i ON i.id = y.invoice_id AND i.organization_id = y.organization_id
    LEFT JOIN patients p ON p.id = y.patient_id AND p.organization_id = y.organization_id
    LEFT JOIN profiles c ON c.id = y.collected_by AND c.organization_id = y.organization_id
    LEFT JOIN "user" cu ON cu.id = y.collected_by
    WHERE y.organization_id = ${scope.clinicId}::uuid
      ${inPeriod(sql`y.payment_timestamp`, scope)}
      ${inBranches(sql`y.branch_id`, scope.branchIds)}
      ${scope.paymentMode ? sql`AND y.payment_mode = ${scope.paymentMode}` : sql``}
      ${contains([sql`p.full_name`, sql`p.uhid`, sql`y.receipt_number`, sql`i.invoice_number`], scope.search)}`;
}

const modeSum = (mode: string) =>
  sql`coalesce(sum(y.amount) FILTER (WHERE y.payment_mode = ${mode}), 0)::float8`;

/** One column for each payment mode, for reports that split a collection. */
const MODE_COLUMNS = Object.entries(PAYMENT_MODES).map(([mode, label]) => right(label, mode));
const MODE_KEYS = Object.keys(PAYMENT_MODES);
const MODE_SUMS = sql.join(
  MODE_KEYS.map((mode) => sql`${modeSum(mode)} AS ${sql.identifier(mode)}`),
  sql`, `
);

function itemsFrom(scope: Scope): SQL {
  const doctor = scope.doctorId ? sql`AND a.doctor_id = ${scope.doctorId}::uuid` : sql``;
  return sql`
    FROM invoices i
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(i.items) = 'array' THEN i.items ELSE '[]'::jsonb END) it
    CROSS JOIN LATERAL (
      SELECT coalesce(nullif(trim(it->>'description'), ''), nullif(trim(it->>'name'), ''), 'Item') AS item,
        coalesce(nullif(it->>'quantity', '')::numeric, 1) AS quantity,
        coalesce(nullif(it->>'unitPrice', '')::numeric, 0) AS price,
        coalesce(nullif(it->>'discount', '')::numeric, 0) AS discount,
        coalesce(nullif(it->>'amount', '')::numeric, 0) AS taxable,
        coalesce(nullif(it->>'gstRate', ''), nullif(it->>'taxRate', ''), '0')::numeric AS rate,
        coalesce(nullif(it->>'taxAmount', '')::numeric, 0) AS gst,
        coalesce(nullif(it->>'total', '')::numeric, nullif(it->>'amount', '')::numeric, 0) AS total
    ) x
    LEFT JOIN patients p ON p.id = i.patient_id AND p.organization_id = i.organization_id
    LEFT JOIN appointments a ON a.id = i.appointment_id AND a.organization_id = i.organization_id
    LEFT JOIN doctors d ON d.id = a.doctor_id AND d.organization_id = i.organization_id
    WHERE i.organization_id = ${scope.clinicId}::uuid ${ISSUED}
      ${inPeriod(sql`i.created_at`, scope)}
      ${inBranches(sql`i.branch_id`, scope.branchIds)}
      ${doctor}`;
}

const ENTITY = sql`coalesce(i.billing_entity_snapshot_json->>'name', '')`;
const ENTITY_GSTIN = sql`coalesce(i.billing_entity_snapshot_json->>'gstin', '')`;

/** Appointments are filed under the clinic-local day in `appointment_date`. */
function visitsFrom(scope: Scope, condition: SQL = sql``): SQL {
  return sql`
    FROM appointments a
    LEFT JOIN patients p ON p.id = a.patient_id AND p.organization_id = a.organization_id
    LEFT JOIN doctors d ON d.id = a.doctor_id AND d.organization_id = a.organization_id
    LEFT JOIN branches br ON br.id = a.branch_id AND br.organization_id = a.organization_id
    LEFT JOIN appointment_types t ON t.id = a.appointment_type_id AND t.organization_id = a.organization_id
    WHERE a.organization_id = ${scope.clinicId}::uuid
      AND a.appointment_date >= ${scope.from} AND a.appointment_date <= ${scope.to}
      ${inBranches(sql`a.branch_id`, scope.branchIds)}
      ${scope.doctorId ? sql`AND a.doctor_id = ${scope.doctorId}::uuid` : sql``}
      ${condition}
      ${contains([sql`p.full_name`, sql`p.uhid`, sql`d.full_name`], scope.search)}`;
}

/** A patient belongs to a branch through the record itself or through a visit there. */
function patientInBranches(scope: Scope): SQL {
  if (!scope.branchIds) return sql``;
  if (scope.branchIds.length === 0) return sql`AND false`;
  return sql`AND (true ${inBranches(sql`p.branch_id`, scope.branchIds)}
    OR EXISTS (SELECT 1 FROM appointments a WHERE a.organization_id = p.organization_id
      AND a.patient_id = p.id ${inBranches(sql`a.branch_id`, scope.branchIds)}))`;
}

const STATUS_LABELS: Record<string, string> = {
  pending_approval: "Waiting for approval",
  scheduled: "Booked",
  arrived: "Arrived",
  in_consultation: "With doctor",
  completed: "COMPLETED",
  cancelled: "CANCELLED",
  no_show: "Did not come",
};

const count = (rows: ReportRow[], key: string, value: string) =>
  rows.filter((row) => row[key] === value).length;
const share = (part: number, whole: number) =>
  whole > 0 ? `${Math.round((part / whole) * 100)}%` : "0%";
const average = (rows: ReportRow[], key: string) => {
  const known = rows.filter((row) => row[key] !== null);
  return known.length ? Math.round(sum(known, [key])[key] / known.length) : null;
};
const hourLabel = (hour: number) => {
  const at = (h: number) => `${h % 12 || 12} ${h % 24 < 12 ? "AM" : "PM"}`;
  return `${at(hour)} to ${at(hour + 1)}`;
};

const BUILDERS: Record<ReportId, (scope: Scope) => Promise<Built>> = {
  async bills(scope) {
    const rows = await billRows(scope, ISSUED);
    return billReport(rows, (t) => [
      { label: "Bills", value: String(rows.length) },
      { label: "Billed", value: inr(t.total) },
      { label: "Paid", value: inr(t.paid), variant: "paid" },
      { label: "Still due", value: inr(t.balance), variant: "due" },
      { label: "GST", value: inr(t.gst) },
      { label: "Discount", value: inr(t.discount) },
    ]);
  },

  async dues(scope) {
    const rows = await billRows(scope, sql`${ISSUED} AND i.balance_due > 0`);
    return billReport(rows, (t) => [
      { label: "Unpaid bills", value: String(rows.length) },
      { label: "Still due", value: inr(t.balance), variant: "due" },
      { label: "Already paid on them", value: inr(t.paid), variant: "paid" },
    ]);
  },

  async discounts(scope) {
    const rows = await billRows(scope, sql`${ISSUED} AND (i.discount_total + x.line_discount) > 0`);
    return billReport(rows, (t) => [
      { label: "Bills with a discount", value: String(rows.length) },
      { label: "Discount given", value: inr(t.discount), variant: "warning" },
      { label: "Billed after discount", value: inr(t.total) },
    ]);
  },

  async bill_items(scope) {
    const rows = await query(sql`
      SELECT i.invoice_number AS "billNo", ${localTime(sql`i.created_at`, scope)} AS "date",
        p.full_name AS "patientName", d.full_name AS "doctor", x.item AS "item",
        x.quantity::float8 AS "quantity", x.price::float8 AS "price", x.discount::float8 AS "discount",
        x.taxable::float8 AS "taxable", x.rate::float8 AS "rate", x.gst::float8 AS "gst", x.total::float8 AS "total"
      ${itemsFrom(scope)}
      ${contains([sql`x.item`, sql`p.full_name`, sql`i.invoice_number`], scope.search)}
      ORDER BY i.created_at DESC ${LIMIT}`);
    const amounts = ["price", "discount", "taxable", "gst", "total"];
    const totals = sum(rows, ["quantity", "discount", "taxable", "gst", "total"]);
    return {
      columns: [
        text("Bill no.", "billNo", true),
        text("Date", "date"),
        text("Patient", "patientName"),
        text("Doctor", "doctor"),
        text("Item", "item"),
        right("Qty", "quantity"),
        right("Price", "price"),
        right("Discount", "discount"),
        right("Before GST", "taxable"),
        right("GST %", "rate"),
        right("GST", "gst"),
        right("Total", "total"),
      ],
      rows: withMoney(rows, amounts),
      cards: [
        { label: "Items billed", value: String(rows.length) },
        { label: "Total", value: inr(totals.total) },
        { label: "GST", value: inr(totals.gst) },
      ],
      totals: moneyTotals(totals, amounts),
    };
  },

  async services(scope) {
    const rows = await query(sql`
      SELECT min(x.item) AS "item", count(DISTINCT i.id)::int AS "bills", sum(x.quantity)::float8 AS "quantity",
        sum(x.discount)::float8 AS "discount", sum(x.taxable)::float8 AS "taxable",
        sum(x.gst)::float8 AS "gst", sum(x.total)::float8 AS "total"
      ${itemsFrom(scope)}
      ${contains([sql`x.item`], scope.search)}
      GROUP BY lower(x.item) ORDER BY sum(x.total) DESC ${LIMIT}`);
    const amounts = ["discount", "taxable", "gst", "total"];
    const totals = sum(rows, ["quantity", ...amounts]);
    return {
      columns: [
        text("Service or product", "item", true),
        right("Bills", "bills"),
        right("Qty", "quantity"),
        right("Discount", "discount"),
        right("Before GST", "taxable"),
        right("GST", "gst"),
        right("Total", "total"),
      ],
      rows: withMoney(rows, amounts),
      cards: [
        { label: "Different items", value: String(rows.length) },
        { label: "Total", value: inr(totals.total) },
        ...(rows[0] ? [{ label: "Highest sales", value: String(rows[0].item) }] : []),
      ],
      totals: moneyTotals(totals, amounts),
    };
  },

  async doctor_billing(scope) {
    const rows = await query(sql`
      SELECT coalesce(d.full_name, 'No appointment linked') AS "doctor", count(*)::int AS "bills",
        count(DISTINCT i.patient_id)::int AS "patients", sum(i.grand_total)::float8 AS "total",
        sum(i.amount_paid)::float8 AS "paid", sum(i.balance_due)::float8 AS "balance"
      ${billsFrom(scope, ISSUED)}
      GROUP BY d.id, d.full_name ORDER BY sum(i.grand_total) DESC ${LIMIT}`);
    const amounts = ["total", "paid", "balance"];
    const totals = sum(rows, ["bills", ...amounts]);
    return {
      columns: [
        text("Doctor", "doctor", true),
        right("Bills", "bills"),
        right("Patients", "patients"),
        right("Billed", "total"),
        right("Paid", "paid"),
        right("Balance", "balance"),
      ],
      rows: withMoney(rows, amounts),
      cards: [
        { label: "Bills", value: String(totals.bills) },
        { label: "Billed", value: inr(totals.total) },
        { label: "Paid", value: inr(totals.paid), variant: "paid" },
        { label: "Still due", value: inr(totals.balance), variant: "due" },
      ],
      totals: moneyTotals(totals, amounts),
    };
  },

  async receipts(scope) {
    const rows = await query(sql`
      SELECT y.receipt_number AS "receiptNo", ${localTime(sql`y.payment_timestamp`, scope)} AS "date",
        p.full_name AS "patientName", p.uhid AS "uhid", i.invoice_number AS "billNo",
        y.payment_mode AS "mode", y.transaction_reference AS "reference",
        y.amount::float8 AS "amount", coalesce(cu.name, c.full_name) AS "collectedBy"
      ${paymentsFrom(scope)}
      ORDER BY y.payment_timestamp DESC ${LIMIT}`);
    const totals = sum(rows, ["amount"]);
    return {
      columns: [
        text("Receipt no.", "receiptNo", true),
        text("Date", "date"),
        text("Patient", "patientName"),
        text("UHID", "uhid"),
        text("Bill no.", "billNo"),
        text("Mode", "mode"),
        text("Reference", "reference"),
        right("Amount", "amount"),
        text("Collected by", "collectedBy"),
      ],
      rows: withMoney(rows, ["amount"]).map((row) => ({
        ...row,
        mode: PAYMENT_MODES[String(row.mode)] ?? row.mode,
      })),
      cards: [
        { label: "Payments", value: String(rows.length) },
        { label: "Received", value: inr(totals.amount), variant: "paid" },
      ],
      totals: moneyTotals(totals, ["amount"]),
    };
  },

  async collection_by_day(scope) {
    const day = sql`(y.payment_timestamp AT TIME ZONE ${scope.timezone})::date`;
    const rows = await query(sql`
      SELECT to_char(x.day, 'DD Mon YYYY') AS "date", x.* FROM (
        SELECT ${day} AS day, count(*)::int AS "payments", ${MODE_SUMS}, sum(y.amount)::float8 AS "amount"
        ${paymentsFrom(scope)} GROUP BY 1
      ) x ORDER BY x.day DESC ${LIMIT}`);
    const amounts = [...MODE_KEYS, "amount"];
    const totals = sum(rows, ["payments", ...amounts]);
    return {
      columns: [text("Day", "date", true), right("Payments", "payments"), ...MODE_COLUMNS, right("Total", "amount")],
      rows: withMoney(rows, amounts),
      cards: [
        { label: "Received", value: inr(totals.amount), variant: "paid" },
        { label: "Cash", value: inr(totals.cash) },
        { label: "UPI", value: inr(totals.upi) },
        { label: "Card", value: inr(totals.card) },
      ],
      totals: moneyTotals(totals, amounts),
    };
  },

  async collected_by(scope) {
    const rows = await query(sql`
      SELECT coalesce(min(coalesce(cu.name, c.full_name)), 'Not recorded') AS "staff", count(*)::int AS "payments", ${MODE_SUMS},
        sum(y.amount)::float8 AS "amount"
      ${paymentsFrom(scope)} GROUP BY y.collected_by ORDER BY sum(y.amount) DESC ${LIMIT}`);
    const amounts = [...MODE_KEYS, "amount"];
    const totals = sum(rows, ["payments", ...amounts]);
    return {
      columns: [
        text("Staff member", "staff", true),
        right("Payments", "payments"),
        ...MODE_COLUMNS,
        right("Total", "amount"),
      ],
      rows: withMoney(rows, amounts),
      cards: [
        { label: "Received", value: inr(totals.amount), variant: "paid" },
        { label: "Payments", value: String(totals.payments) },
      ],
      totals: moneyTotals(totals, amounts),
    };
  },

  async gst_by_rate(scope) {
    const rows = await query(sql`
      SELECT ${ENTITY} AS "entity", ${ENTITY_GSTIN} AS "gstin", x.rate::float8 AS "rate",
        count(DISTINCT i.id)::int AS "bills", sum(x.taxable)::float8 AS "taxable",
        sum(x.gst)::float8 AS "gst", sum(x.total)::float8 AS "total"
      ${itemsFrom(scope)}
      GROUP BY 1, 2, 3 ORDER BY 1, 3 ${LIMIT}`);
    const amounts = ["taxable", "gst", "total"];
    const totals = sum(rows, amounts);
    return {
      columns: [
        text("Billing entity", "entity", true),
        text("GSTIN", "gstin"),
        right("GST %", "rate"),
        right("Bills", "bills"),
        right("Taxable value", "taxable"),
        right("GST", "gst"),
        right("Total", "total"),
      ],
      rows: withMoney(rows, amounts).map((row) => ({ ...row, entity: row.entity || "Clinic" })),
      cards: [
        { label: "Taxable value", value: inr(totals.taxable) },
        { label: "GST", value: inr(totals.gst) },
        { label: "Total", value: inr(totals.total) },
      ],
      totals: moneyTotals(totals, amounts),
    };
  },

  async gst_by_bill(scope) {
    const rows = await query(sql`
      SELECT i.invoice_number AS "billNo", ${localTime(sql`i.created_at`, scope, "DD Mon YYYY")} AS "date",
        p.full_name AS "patientName", ${ENTITY} AS "entity", ${ENTITY_GSTIN} AS "gstin",
        trim(substring(i.notes from 'Place of Supply: ([^·]+)')) AS "place",
        i.subtotal::float8 AS "taxable", i.tax_total::float8 AS "gst", i.grand_total::float8 AS "total"
      ${billsFrom(scope, ISSUED)}
      ORDER BY i.created_at ${LIMIT}`);
    const amounts = ["taxable", "gst", "total"];
    const totals = sum(rows, amounts);
    return {
      columns: [
        text("Bill no.", "billNo", true),
        text("Date", "date"),
        text("Patient", "patientName"),
        text("Billing entity", "entity"),
        text("GSTIN", "gstin"),
        text("Place of supply", "place"),
        right("Taxable value", "taxable"),
        right("GST", "gst"),
        right("Total", "total"),
      ],
      rows: withMoney(rows, amounts).map((row) => ({ ...row, entity: row.entity || "Clinic" })),
      cards: [
        { label: "Bills", value: String(rows.length) },
        { label: "Taxable value", value: inr(totals.taxable) },
        { label: "GST", value: inr(totals.gst) },
      ],
      totals: moneyTotals(totals, amounts),
    };
  },

  async visits(scope) {
    const rows = await query(sql`
      SELECT to_char(a.appointment_date::date, 'DD Mon YYYY') AS "date", a.time_slot AS "time",
        a.token_number AS "token", p.full_name AS "patientName", p.uhid AS "uhid",
        coalesce(p.phone, p.phone_e164) AS "phone", d.full_name AS "doctor", t.name AS "type",
        br.name AS "branch", a.status AS "status"
      ${visitsFrom(scope)}
      ORDER BY a.appointment_date DESC, a.slot_start DESC NULLS LAST ${LIMIT}`);
    return {
      columns: [
        text("Date", "date", true),
        text("Time", "time"),
        right("Token", "token"),
        text("Patient", "patientName"),
        text("UHID", "uhid"),
        text("Phone", "phone"),
        text("Doctor", "doctor"),
        text("Type", "type"),
        text("Branch", "branch"),
        text("Status", "status"),
      ],
      rows: rows.map((row) => ({ ...row, status: STATUS_LABELS[String(row.status)] ?? row.status })),
      cards: [
        { label: "Appointments", value: String(rows.length) },
        { label: "Completed", value: String(count(rows, "status", "completed")) },
        { label: "Cancelled", value: String(count(rows, "status", "cancelled")) },
        { label: "Did not come", value: String(count(rows, "status", "no_show")) },
      ],
    };
  },

  async doctor_visits(scope) {
    const status = (value: string) => sql`count(*) FILTER (WHERE a.status = ${value})::int`;
    const rows = await query(sql`
      SELECT coalesce(d.full_name, 'No doctor') AS "doctor", count(*)::int AS "total",
        ${status("completed")} AS "completed", ${status("cancelled")} AS "cancelled",
        ${status("no_show")} AS "missed", count(DISTINCT a.patient_id)::int AS "patients"
      ${visitsFrom(scope)}
      GROUP BY d.id, d.full_name ORDER BY count(*) DESC ${LIMIT}`);
    const totals = sum(rows, ["total", "completed", "cancelled", "missed"]);
    return {
      columns: [
        text("Doctor", "doctor", true),
        right("Appointments", "total"),
        right("Completed", "completed"),
        right("Cancelled", "cancelled"),
        right("Did not come", "missed"),
        right("Different patients", "patients"),
      ],
      rows,
      cards: [
        { label: "Appointments", value: String(totals.total) },
        { label: "Completed", value: String(totals.completed), hint: share(totals.completed, totals.total) },
        { label: "Cancelled", value: String(totals.cancelled), hint: share(totals.cancelled, totals.total) },
        { label: "Did not come", value: String(totals.missed), hint: share(totals.missed, totals.total) },
      ],
      totals,
    };
  },

  async waiting_times(scope) {
    const minutes = (until: SQL, since: SQL) =>
      sql`round(extract(epoch FROM ${until} - ${since}) / 60)::int`;
    const rows = await query(sql`
      SELECT to_char(a.appointment_date::date, 'DD Mon YYYY') AS "date", p.full_name AS "patientName",
        p.uhid AS "uhid", d.full_name AS "doctor", a.time_slot AS "booked",
        ${localTime(sql`a.arrival_recorded_at`, scope, "HH12:MI AM")} AS "arrived",
        ${localTime(sql`a.called_at`, scope, "HH12:MI AM")} AS "called",
        ${localTime(sql`a.completed_at`, scope, "HH12:MI AM")} AS "completed",
        ${minutes(sql`a.called_at`, sql`a.arrival_recorded_at`)} AS "waited",
        ${minutes(sql`a.completed_at`, sql`a.called_at`)} AS "withDoctor"
      ${visitsFrom(scope, sql`AND a.arrival_recorded_at IS NOT NULL`)}
      ORDER BY a.arrival_recorded_at DESC ${LIMIT}`);
    const waited = average(rows, "waited");
    const withDoctor = average(rows, "withDoctor");
    return {
      columns: [
        text("Date", "date", true),
        text("Patient", "patientName"),
        text("UHID", "uhid"),
        text("Doctor", "doctor"),
        text("Booked for", "booked"),
        text("Arrived", "arrived"),
        text("Called in", "called"),
        text("Completed", "completed"),
        right("Waited (min)", "waited"),
        right("With doctor (min)", "withDoctor"),
      ],
      rows,
      cards: [
        { label: "Patients who arrived", value: String(rows.length) },
        { label: "Average wait", value: waited === null ? "Not recorded" : `${waited} min` },
        { label: "Average with doctor", value: withDoctor === null ? "Not recorded" : `${withDoctor} min` },
      ],
    };
  },

  async busy_hours(scope) {
    const status = (value: string) => sql`count(*) FILTER (WHERE a.status = ${value})::int`;
    const hour = sql`extract(hour FROM a.slot_start AT TIME ZONE ${scope.timezone})::int`;
    const rows = await query(sql`
      SELECT x.* FROM (
        SELECT ${hour} AS "hour", count(*)::int AS "total", ${status("completed")} AS "completed",
          ${status("cancelled")} AS "cancelled", ${status("no_show")} AS "missed"
        ${visitsFrom(scope, sql`AND a.slot_start IS NOT NULL`)} GROUP BY 1
      ) x ORDER BY x."hour" ${LIMIT}`);
    const totals = sum(rows, ["total", "completed", "cancelled", "missed"]);
    const busiest = rows.reduce<ReportRow | null>(
      (best, row) => (!best || num(row, "total") > num(best, "total") ? row : best),
      null
    );
    return {
      columns: [
        text("Hour", "hour", true),
        right("Appointments", "total"),
        right("Share", "share"),
        right("Completed", "completed"),
        right("Cancelled", "cancelled"),
        right("Did not come", "missed"),
      ],
      rows: rows.map((row) => ({
        ...row,
        hour: hourLabel(num(row, "hour")),
        share: share(num(row, "total"), totals.total),
      })),
      cards: [
        { label: "Appointments", value: String(totals.total) },
        ...(busiest ? [{ label: "Busiest hour", value: hourLabel(num(busiest, "hour")) }] : []),
      ],
      totals,
    };
  },

  async new_patients(scope) {
    const rows = await query(sql`
      SELECT p.uhid AS "uhid", p.full_name AS "patientName", ${localTime(sql`p.created_at`, scope, "DD Mon YYYY")} AS "date",
        p.age AS "age", initcap(p.gender) AS "gender", coalesce(p.phone, p.phone_e164) AS "phone",
        p.city AS "city", p.referral_source AS "source", p.referring_doctor_name AS "referredBy"
      FROM patients p
      WHERE p.organization_id = ${scope.clinicId}::uuid AND p.merged_into_patient_id IS NULL
        ${inPeriod(sql`p.created_at`, scope)}
        ${patientInBranches(scope)}
        ${contains([sql`p.full_name`, sql`p.uhid`, sql`p.phone`, sql`p.city`], scope.search)}
      ORDER BY p.created_at DESC ${LIMIT}`);
    return {
      columns: [
        text("UHID", "uhid", true),
        text("Patient", "patientName", true),
        text("Registered", "date"),
        right("Age", "age"),
        text("Gender", "gender"),
        text("Phone", "phone"),
        text("City", "city"),
        text("Came through", "source"),
        text("Referred by", "referredBy"),
      ],
      rows,
      cards: [{ label: "New patients", value: String(rows.length) }],
    };
  },

  async referrals(scope) {
    const rows = await query(sql`
      SELECT coalesce(nullif(trim(p.referral_source), ''), 'Not recorded') AS "source",
        coalesce(nullif(trim(p.referring_doctor_name), ''), '') AS "referredBy",
        coalesce(nullif(trim(p.referring_clinic_name), ''), '') AS "clinic", count(*)::int AS "patients"
      FROM patients p
      WHERE p.organization_id = ${scope.clinicId}::uuid AND p.merged_into_patient_id IS NULL
        ${inPeriod(sql`p.created_at`, scope)}
        ${patientInBranches(scope)}
      GROUP BY 1, 2, 3 ORDER BY count(*) DESC ${LIMIT}`);
    const totals = sum(rows, ["patients"]);
    const known = rows.filter((row) => row.source !== "Not recorded");
    return {
      columns: [
        text("Came through", "source", true),
        text("Referring doctor", "referredBy"),
        text("Referring clinic", "clinic"),
        right("Patients", "patients"),
        right("Share", "share"),
      ],
      rows: rows.map((row) => ({ ...row, share: share(num(row, "patients"), totals.patients) })),
      cards: [
        { label: "New patients", value: String(totals.patients) },
        { label: "Source recorded", value: String(sum(known, ["patients"]).patients) },
      ],
      totals,
    };
  },

  async medicines_prescribed(scope) {
    const name = sql`coalesce(nullif(trim(m->>'brandName'), ''), nullif(trim(m->>'spokenName'), ''), nullif(trim(m->>'medicineName'), ''))`;
    const rows = await query(sql`
      SELECT min(${name}) AS "medicine", min(m->>'genericName') AS "generic",
        count(DISTINCT r.id)::int AS "prescriptions", count(DISTINCT r.patient_id)::int AS "patients"
      FROM prescriptions r
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(r.items_json) = 'array' THEN r.items_json ELSE '[]'::jsonb END) m
      WHERE r.organization_id = ${scope.clinicId}::uuid AND r.status = 'APPROVED'
        ${inPeriod(sql`r.created_at`, scope)}
        ${inBranches(sql`r.branch_id`, scope.branchIds)}
        ${scope.doctorId ? sql`AND r.doctor_id = ${scope.doctorId}::uuid` : sql``}
        AND ${name} IS NOT NULL
        ${contains([name, sql`m->>'genericName'`], scope.search)}
      GROUP BY lower(${name}) ORDER BY count(DISTINCT r.id) DESC ${LIMIT}`);
    return {
      columns: [
        text("Medicine", "medicine", true),
        text("Generic name", "generic"),
        right("Prescriptions", "prescriptions"),
        right("Patients", "patients"),
      ],
      rows,
      cards: [
        { label: "Different medicines", value: String(rows.length) },
        ...(rows[0] ? [{ label: "Most prescribed", value: String(rows[0].medicine) }] : []),
      ],
    };
  },

  async stock_alerts(scope) {
    const today = sql`(now() AT TIME ZONE ${scope.timezone})::date`;
    // Expiry is typed by hand, as YYYY-MM or YYYY-MM-DD. A month counts up to its last day.
    const rows = await query(sql`
      SELECT s.* FROM (
        SELECT n.name AS "item", n.sku AS "sku", n.rack_location AS "rack", b.batch_number AS "batch",
          b.expiry_date AS "expiry", b.quantity_in_stock AS "stock", n.reorder_level AS "reorder",
          CASE WHEN e.day < ${today} THEN 'EXPIRED' ELSE 'EXPIRES SOON' END AS "alertStatus",
          e.day AS sort_day
        FROM inventory_batches b
        JOIN inventory_items n ON n.id = b.item_id AND n.organization_id = b.organization_id
        CROSS JOIN LATERAL (SELECT CASE
          WHEN b.expiry_date ~ '^\\d{4}-(0[1-9]|1[0-2])-\\d{2}$' THEN to_date(b.expiry_date, 'YYYY-MM-DD')
          WHEN b.expiry_date ~ '^\\d{4}-(0[1-9]|1[0-2])$'
            THEN (to_date(b.expiry_date, 'YYYY-MM') + interval '1 month - 1 day')::date
        END AS day) e
        WHERE b.organization_id = ${scope.clinicId}::uuid AND b.quantity_in_stock > 0
          AND e.day <= ${today} + ${EXPIRY_ALERT_DAYS}::int
          ${inBranches(sql`n.branch_id`, scope.branchIds)}
          ${contains([sql`n.name`, sql`n.sku`, sql`b.batch_number`], scope.search)}
        UNION ALL
        SELECT n.name, n.sku, n.rack_location, NULL, NULL, coalesce(sum(b.quantity_in_stock), 0)::int,
          n.reorder_level, 'LOW STOCK', NULL
        FROM inventory_items n
        LEFT JOIN inventory_batches b ON b.item_id = n.id AND b.organization_id = n.organization_id
        WHERE n.organization_id = ${scope.clinicId}::uuid AND n.is_active = 'true'
          ${inBranches(sql`n.branch_id`, scope.branchIds)}
          ${contains([sql`n.name`, sql`n.sku`], scope.search)}
        GROUP BY n.id HAVING coalesce(sum(b.quantity_in_stock), 0) <= n.reorder_level
      ) s ORDER BY s.sort_day NULLS LAST, s."item" ${LIMIT}`);
    return {
      columns: [
        text("Item", "item", true),
        text("SKU", "sku"),
        text("Batch", "batch"),
        text("Expiry", "expiry"),
        right("In stock", "stock"),
        right("Reorder at", "reorder"),
        text("Rack", "rack"),
        text("Status", "alertStatus"),
      ],
      rows,
      cards: [
        { label: "Expired batches", value: String(count(rows, "alertStatus", "EXPIRED")), variant: "due" },
        { label: "Expire within 90 days", value: String(count(rows, "alertStatus", "EXPIRES SOON")), variant: "warning" },
        { label: "Low stock", value: String(count(rows, "alertStatus", "LOW STOCK")), variant: "warning" },
      ],
    };
  },
};

export class ReportService {
  static async run(clinicId: string, input: ReportInput): Promise<ReportResult> {
    const { timezone } = await ClinicService.getClinicProfile(clinicId);
    const built = await BUILDERS[input.reportId]({ ...input, clinicId, timezone });
    const truncated = built.rows.length > MAX_REPORT_ROWS;
    const shown = new Set(built.columns.map((column) => column.key));
    return {
      id: input.reportId,
      columns: built.columns,
      // Only what the table shows leaves the server.
      rows: built.rows
        .slice(0, MAX_REPORT_ROWS)
        .map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => shown.has(key)))),
      cards: truncated ? [] : built.cards,
      totals: truncated ? undefined : built.totals,
      truncated,
      generatedAt: new Date().toISOString(),
    };
  }
}
