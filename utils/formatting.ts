/**
 * Clinical and Financial Formatting Utilities
 */

/**
 * Formats a numeric amount in Indian Lakh / Crore numbering system (e.g. ₹ 1,45,200.00)
 */
export function formatCurrencyINR(amount: number | undefined | null): string {
  if (amount === undefined || amount === null || isNaN(amount)) return "₹0.00";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/**
 * Formats an Indian Mobile Number to standard display or WhatsApp E.164
 */
export function formatPhoneNumber(phone: string): { display: string; e164: string } {
  if (!phone) return { display: "", e164: "" };
  const digits = phone.replace(/\D/g, "");

  let normalized = digits;
  if (digits.length === 10) {
    normalized = `91${digits}`;
  } else if (digits.length === 12 && digits.startsWith("91")) {
    normalized = digits;
  }

  const national = normalized.length >= 10 ? normalized.slice(-10) : normalized;
  const display =
    national.length === 10
      ? `+91 ${national.slice(0, 5)} ${national.slice(5)}`
      : phone;

  return { display, e164: normalized };
}

/**
 * Formats patient age with gender (e.g. "45 Y / Male" or "8 M / Female")
 */
export function formatPatientDemographics(
  age?: number,
  gender?: string,
  dob?: string
): string {
  let displayAge = "";

  if (age !== undefined && age !== null) {
    displayAge = `${age} Y`;
  } else if (dob) {
    const birthDate = new Date(dob);
    const today = new Date();
    let calculatedAge = today.getFullYear() - birthDate.getFullYear();
    const m = today.getMonth() - birthDate.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
      calculatedAge--;
    }
    displayAge = `${calculatedAge} Y`;
  } else {
    displayAge = "Age N/A";
  }

  const displayGender = gender ? gender.charAt(0).toUpperCase() + gender.slice(1) : "";
  return displayGender ? `${displayAge} / ${displayGender}` : displayAge;
}

/**
 * Formats date to Indian clinical standard: DD-MMM-YYYY (e.g. 14-Nov-2026)
 */
export function formatClinicalDate(dateStr: string | Date | undefined | null): string {
  if (!dateStr) return "N/A";
  const date = typeof dateStr === "string" ? new Date(dateStr) : dateStr;
  if (isNaN(date.getTime())) return "N/A";

  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const day = String(date.getDate()).padStart(2, "0");
  const month = months[date.getMonth()];
  const year = date.getFullYear();

  return `${day}-${month}-${year}`;
}

const ONES = [
  "", "ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE",
  "TEN", "ELEVEN", "TWELVE", "THIRTEEN", "FOURTEEN", "FIFTEEN", "SIXTEEN",
  "SEVENTEEN", "EIGHTEEN", "NINETEEN",
];
const TENS = [
  "", "", "TWENTY", "THIRTY", "FORTY", "FIFTY", "SIXTY", "SEVENTY", "EIGHTY", "NINETY",
];

function twoDigitWords(n: number): string {
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o ? `${TENS[t]} ${ONES[o]}` : TENS[t];
}

function threeDigitWords(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  if (h && r) return `${ONES[h]} HUNDRED ${twoDigitWords(r)}`;
  if (h) return `${ONES[h]} HUNDRED`;
  return twoDigitWords(r);
}

/**
 * Converts a numeric INR amount into Indian numbering words (Crore / Lakh / Thousand / Hundred / Paise).
 */
export function amountInWordsINR(amount: number | undefined | null): string {
  if (amount === undefined || amount === null || !Number.isFinite(amount)) return "";
  const abs = Math.abs(amount);
  const rupees = Math.floor(abs);
  const paise = Math.round((abs - rupees) * 100);

  if (rupees === 0 && paise === 0) return "₹ ZERO ONLY";

  const parts: string[] = [];
  let rem = rupees;

  const crore = Math.floor(rem / 10000000);
  if (crore > 0) {
    parts.push(`${threeDigitWords(crore)} CRORE`);
    rem %= 10000000;
  }
  const lakh = Math.floor(rem / 100000);
  if (lakh > 0) {
    parts.push(`${twoDigitWords(lakh)} LAKH`);
    rem %= 100000;
  }
  const thousand = Math.floor(rem / 1000);
  if (thousand > 0) {
    parts.push(`${twoDigitWords(thousand)} THOUSAND`);
    rem %= 1000;
  }
  if (rem > 0) {
    parts.push(threeDigitWords(rem));
  }

  let result = parts.length > 0 ? `₹ ${parts.join(" ")}` : "₹ ZERO";
  if (paise > 0) {
    result += ` AND ${twoDigitWords(paise)} PAISE`;
  }
  return `${result} ONLY`;
}
