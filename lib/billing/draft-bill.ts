import { collectMedicineLinks } from "@/lib/patients/medicine-billing";
import type { GstMode } from "@/lib/indian-states";
import type { InvoiceItem, PaymentMode } from "@/types/hms";

const CATEGORIES: ReadonlyArray<InvoiceItem["category"]> = [
  "consultation",
  "procedure",
  "medicine",
  "lab_test",
  "nursing",
  "room_rent",
  "other",
];
const PAYMENT_MODES: ReadonlyArray<PaymentMode> = ["cash", "upi", "card", "netbanking", "insurance"];

/** The bill settings live in the invoice notes, which are also what the clinic prints. */
export function buildBillNotes(input: {
  placeOfSupply?: string | null;
  gstMode: GstMode;
  itemDiscountTotal: number;
  notes?: string | null;
}): string {
  return [
    input.placeOfSupply ? `Place of Supply: ${input.placeOfSupply}` : null,
    `GST Mode: ${input.gstMode.toUpperCase()}`,
    input.itemDiscountTotal > 0 ? `Item Discounts: ₹${input.itemDiscountTotal.toFixed(2)}` : null,
    input.notes || null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export interface DraftBillLine extends InvoiceItem {
  discount: number;
}

export interface DraftBill {
  id: string;
  invoiceNumber: string;
  updatedAt: string;
  invoiceDate: string;
  billingEntityId: string | null;
  items: DraftBillLine[];
  gstMode?: GstMode;
  placeOfSupply?: string;
  paymentOption?: "full" | "partial" | "unpaid";
  paymentMode?: PaymentMode;
}

function note(notes: string, label: string): string | undefined {
  const part = notes.split(" · ").find((p) => p.startsWith(`${label}: `));
  return part?.slice(label.length + 2).trim() || undefined;
}

function oneOf<T extends string>(value: string | undefined, allowed: readonly T[]): T | undefined {
  const v = value?.toLowerCase();
  return allowed.find((a) => a === v);
}

const amount = (...values: unknown[]): number => {
  for (const v of values) {
    if (v === null || v === undefined || v === "") continue;
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return 0;
};

/** Reads a saved draft back into the New Bill form. */
export function readDraftBill(invoice: {
  id: string;
  invoiceNumber: string;
  updatedAt: string;
  createdAt: string;
  billingEntityId?: string | null;
  notes?: string | null;
  items?: unknown;
}): DraftBill {
  const notes = invoice.notes ?? "";
  const gstMode = oneOf<GstMode>(note(notes, "GST Mode"), ["exclude", "include", "exempt"]);
  const rows = Array.isArray(invoice.items) ? (invoice.items as Array<Record<string, unknown>>) : [];

  const items = rows.map((row, idx): DraftBillLine => {
    const quantity = amount(row.quantity, 1);
    const unitPrice = amount(row.unitPrice);
    const discount = amount(
      row.discount,
      (quantity * unitPrice * amount(row.discountPercent)) / 100
    );
    return {
      id: typeof row.id === "string" && row.id ? row.id : `draft-${idx + 1}`,
      description: String(row.description || row.name || "Service"),
      category: oneOf(String(row.category ?? ""), CATEGORIES) ?? "other",
      quantity,
      unitPrice,
      gstRate: amount(row.gstRate, row.taxRate, row.taxRatePercent),
      discount: Math.round(discount * 100) / 100,
      amount: amount(row.total, row.amount),
      ...(typeof row.testOrderId === "string" ? { testOrderId: row.testOrderId } : {}),
      ...(typeof row.carePlanId === "string" ? { carePlanId: row.carePlanId } : {}),
      ...collectMedicineLinks([row])[0],
    };
  });

  return {
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    updatedAt: invoice.updatedAt,
    // Bills are dated in Indian time, as in the server's invoice date handling.
    invoiceDate: new Date(invoice.createdAt).toLocaleDateString("en-CA", {
      timeZone: "Asia/Kolkata",
    }),
    billingEntityId: invoice.billingEntityId ?? null,
    items,
    gstMode,
    placeOfSupply: note(notes, "Place of Supply"),
    paymentOption: oneOf(note(notes, "Payment Option"), ["full", "partial", "unpaid"] as const),
    paymentMode: oneOf(note(notes, "Mode"), PAYMENT_MODES),
  };
}
