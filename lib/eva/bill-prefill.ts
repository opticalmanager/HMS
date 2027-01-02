import type { InvoiceItem } from "@/types/hms";
import type { SpokenBillItem } from "@/modules/ai/copilot/tool-registry";

export interface BillCatalogEntry {
  title: string;
  category: InvoiceItem["category"];
  unitPrice: number;
  gstRate: number;
}

export interface BillLine extends InvoiceItem {
  discount: number;
}

function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !["the", "for", "of", "and", "charge", "charges", "fee", "fees"].includes(w));
}

function findInCatalog(
  description: string,
  catalog: BillCatalogEntry[],
  exactOnly = false
): { entry?: BillCatalogEntry; ambiguous: boolean } {
  const wanted = words(description);
  if (wanted.length === 0) return { ambiguous: false };
  const exact = catalog.filter((c) => words(c.title).join(" ") === wanted.join(" "));
  const pool =
    exact.length > 0 || exactOnly
      ? exact
      : catalog.filter((c) => {
          const title = words(c.title);
          return wanted.every((w) => title.includes(w));
        });
  const prices = new Set(pool.map((c) => c.unitPrice));
  return prices.size === 1 ? { entry: pool[0], ambiguous: false } : { ambiguous: pool.length > 1 };
}

const CATEGORY: Record<NonNullable<SpokenBillItem["category"]>, InvoiceItem["category"]> = {
  consultation: "consultation",
  procedure: "procedure",
  diagnostic: "lab_test",
  optical: "medicine",
  pharmacy: "medicine",
};

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/**
 * Turns dictated bill items into invoice lines for a person to review.
 *
 * A missing price is taken from the clinic's own price list and never guessed. Anything a
 * person has to check is returned in `warnings`.
 */
export function buildBillLines(params: {
  spoken: SpokenBillItem[];
  catalog: BillCatalogEntry[];
  /** Lines on the bill now. `untouched` means only the automatic consultation line is there. */
  current: BillLine[];
  untouched: boolean;
  addToExisting?: boolean;
  discountPercent?: number;
  idPrefix: string;
}): { lines: BillLine[]; warnings: string[] } {
  const { spoken, catalog, current, untouched, addToExisting, discountPercent = 0, idPrefix } = params;
  const warnings: string[] = [];
  const isConsultation = (item: { category?: string; description: string }) =>
    item.category === "consultation" || /\bconsultation\b/i.test(item.description);
  const automaticConsultation = untouched ? current.find(isConsultation) : undefined;

  const added = spoken.map((item, idx): BillLine => {
    // A prescribed medicine is never swapped for one with a similar name.
    const found = findInCatalog(item.description, catalog, Boolean(item.prescriptionId));
    const consultation = isConsultation(item) ? automaticConsultation : undefined;
    const listPrice = found.entry?.unitPrice ?? consultation?.unitPrice;
    const unitPrice = item.unitPrice ?? listPrice ?? 0;
    if (item.unitPrice === undefined && !listPrice) {
      warnings.push(
        found.ambiguous
          ? `"${item.description}" matches several services with different prices, so enter its price.`
          : item.testOrderId || item.carePlanId || item.prescriptionId
            ? `"${item.description}" is not in your price list, so enter its price.`
            : `No price was spoken or found for "${item.description}", so enter it.`
      );
    } else if (
      item.unitPrice !== undefined &&
      found.entry &&
      found.entry.unitPrice > 0 &&
      found.entry.unitPrice !== item.unitPrice
    ) {
      warnings.push(
        `${found.entry.title} is ${rupees(found.entry.unitPrice)} in your price list, but ${rupees(item.unitPrice)} was spoken.`
      );
    }
    const quantity = item.quantity ?? 1;
    const gross = quantity * unitPrice;
    const discount = Math.round(gross * discountPercent) / 100;
    return {
      id: `${idPrefix}-${idx}`,
      description: item.prescriptionId
        ? item.description
        : (consultation?.description ?? found.entry?.title ?? item.description),
      category: found.entry?.category ?? (item.category ? CATEGORY[item.category] : "procedure"),
      quantity,
      unitPrice,
      gstRate: found.entry?.gstRate ?? 0,
      discount,
      amount: Math.max(0, gross - discount),
      ...(item.testOrderId ? { testOrderId: item.testOrderId } : {}),
      ...(item.carePlanId ? { carePlanId: item.carePlanId } : {}),
      ...(item.prescriptionId && item.prescriptionItem !== undefined
        ? { prescriptionId: item.prescriptionId, prescriptionItem: item.prescriptionItem }
        : {}),
    };
  });

  // A new bill holds only what was dictated. The automatic consultation line would
  // otherwise charge the patient twice, or for something nobody mentioned.
  const keep =
    untouched && (!addToExisting || spoken.some(isConsultation))
      ? current.filter((line) => line !== automaticConsultation)
      : current;
  const fresh = added.filter(
    (line) =>
      !keep.some((k) =>
        line.prescriptionId
          ? k.prescriptionId === line.prescriptionId && k.prescriptionItem === line.prescriptionItem
          : k.description.toLowerCase() === line.description.toLowerCase() &&
            k.unitPrice === line.unitPrice &&
            k.quantity === line.quantity
      )
  );
  if (!untouched && !addToExisting && keep.length > 0) {
    warnings.push("The items were added to those already on this bill.");
  }
  if (discountPercent > 0 && keep.length > 0) {
    warnings.push("The discount was applied only to the items just added.");
  }
  return { lines: [...keep, ...fresh], warnings };
}
