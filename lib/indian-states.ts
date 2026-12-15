export interface IndianStateOption {
  code: string;
  name: string;
}

export const INDIAN_STATES: IndianStateOption[] = [
  { code: "01", name: "Jammu & Kashmir" },
  { code: "02", name: "Himachal Pradesh" },
  { code: "03", name: "Punjab" },
  { code: "04", name: "Chandigarh" },
  { code: "05", name: "Uttarakhand" },
  { code: "06", name: "Haryana" },
  { code: "07", name: "Delhi" },
  { code: "08", name: "Rajasthan" },
  { code: "09", name: "Uttar Pradesh" },
  { code: "10", name: "Bihar" },
  { code: "11", name: "Sikkim" },
  { code: "12", name: "Arunachal Pradesh" },
  { code: "13", name: "Nagaland" },
  { code: "14", name: "Manipur" },
  { code: "15", name: "Mizoram" },
  { code: "16", name: "Tripura" },
  { code: "17", name: "Meghalaya" },
  { code: "18", name: "Assam" },
  { code: "19", name: "West Bengal" },
  { code: "20", name: "Jharkhand" },
  { code: "21", name: "Odisha" },
  { code: "22", name: "Chhattisgarh" },
  { code: "23", name: "Madhya Pradesh" },
  { code: "24", name: "Gujarat" },
  { code: "25", name: "Dadra & Nagar Haveli and Daman & Diu" },
  { code: "27", name: "Maharashtra" },
  { code: "28", name: "Andhra Pradesh (Old)" },
  { code: "29", name: "Karnataka" },
  { code: "30", name: "Goa" },
  { code: "31", name: "Lakshadweep" },
  { code: "32", name: "Kerala" },
  { code: "33", name: "Tamil Nadu" },
  { code: "34", name: "Puducherry" },
  { code: "35", name: "Andaman & Nicobar Islands" },
  { code: "36", name: "Telangana" },
  { code: "37", name: "Andhra Pradesh" },
  { code: "38", name: "Ladakh" },
];

export type GstMode = "exclude" | "include" | "exempt";

export interface LineGstComputation {
  grossAmount: number;
  discount: number;
  taxableValue: number;
  gstRate: number;
  gstAmount: number;
  lineTotal: number;
}

/**
 * Industry-standard Indian GST calculation for a single line item.
 */
export function computeLineItemGst(params: {
  quantity: number;
  unitPrice: number;
  discount?: number;
  gstRate?: number;
  gstMode: GstMode;
}): LineGstComputation {
  const qty = Math.max(0, Number(params.quantity) || 0);
  const rate = Math.max(0, Number(params.unitPrice) || 0);
  const grossAmount = round2(qty * rate);
  const discount = Math.min(grossAmount, Math.max(0, Number(params.discount) || 0));
  const netAfterDiscount = Math.max(0, round2(grossAmount - discount));
  const effectiveGstRate =
    params.gstMode === "exempt" ? 0 : Math.min(100, Math.max(0, Number(params.gstRate) || 0));

  if (params.gstMode === "exempt" || effectiveGstRate === 0) {
    return {
      grossAmount,
      discount,
      taxableValue: netAfterDiscount,
      gstRate: effectiveGstRate,
      gstAmount: 0,
      lineTotal: netAfterDiscount,
    };
  }

  if (params.gstMode === "include") {
    const taxableValue = round2(netAfterDiscount / (1 + effectiveGstRate / 100));
    const gstAmount = round2(netAfterDiscount - taxableValue);
    return {
      grossAmount,
      discount,
      taxableValue,
      gstRate: effectiveGstRate,
      gstAmount,
      lineTotal: netAfterDiscount,
    };
  }

  // "exclude"
  const taxableValue = netAfterDiscount;
  const gstAmount = round2((taxableValue * effectiveGstRate) / 100);
  const lineTotal = round2(taxableValue + gstAmount);
  return {
    grossAmount,
    discount,
    taxableValue,
    gstRate: effectiveGstRate,
    gstAmount,
    lineTotal,
  };
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function extractStateCode(placeOfSupply: string): string {
  const trimmed = placeOfSupply.trim();
  const codeMatch = trimmed.match(/^(\d{2})\b/);
  if (codeMatch) return codeMatch[1];
  const byName = INDIAN_STATES.find(
    (s) => s.name.toLowerCase() === trimmed.toLowerCase()
  );
  return byName?.code || "";
}
