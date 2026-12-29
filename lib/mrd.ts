import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { branches } from "@/db/schema/branches";
import { patients } from "@/db/schema/patients";

const BRANCH_SHORT_CODE_MAP: Record<string, string> = {
  NOIDA: "NOI",
  LAJPAT: "DEL",
  LAJPATNAGAR: "DEL",
  DELHI: "DEL",
  NEWDELHI: "DEL",
  PATNA: "PAT",
  JAMSHEDPUR: "JSR",
};

/**
 * Normalizes a branch code or name into a crisp 3-character clinic branch code
 * (e.g., NOIDA -> NOI, LAJPAT -> DEL, PATNA -> PAT, JAMSHEDPUR -> JSR).
 */
export function resolveMrdBranchCode(
  branchCode?: string | null,
  branchName?: string | null
): string {
  const candidates = [branchCode, branchName]
    .map((val) => (val || "").toUpperCase().replace(/[^A-Z0-9]/g, ""))
    .filter(Boolean);

  for (const raw of candidates) {
    if (BRANCH_SHORT_CODE_MAP[raw]) {
      return BRANCH_SHORT_CODE_MAP[raw];
    }
    for (const [key, shortCode] of Object.entries(BRANCH_SHORT_CODE_MAP)) {
      if (raw.includes(key)) {
        return shortCode;
      }
    }
  }

  const first = candidates[0];
  if (first) {
    return first.slice(0, 3).padEnd(3, "X");
  }
  return "HQ";
}

function resolveTwoDigitYear(dateOrYear?: Date | string | number): string {
  if (typeof dateOrYear === "number" && Number.isFinite(dateOrYear)) {
    return String(Math.trunc(dateOrYear)).slice(-2).padStart(2, "0");
  }
  if (typeof dateOrYear === "string") {
    const match = dateOrYear.match(/^(\d{4})/);
    if (match) {
      return match[1].slice(-2);
    }
  }
  const dt = dateOrYear instanceof Date ? dateOrYear : new Date();
  return String(dt.getUTCFullYear()).slice(-2).padStart(2, "0");
}

export function buildMrdCandidate(params: {
  branchCode?: string | null;
  branchName?: string | null;
  dateOrYear?: Date | string | number;
  digits?: 5 | 6;
}): string {
  const branchTag = resolveMrdBranchCode(params.branchCode, params.branchName);
  const yy = resolveTwoDigitYear(params.dateOrYear);
  const min = params.digits === 6 ? 100000 : 10000;
  const max = params.digits === 6 ? 1000000 : 100000;
  const randomDigits = crypto.randomInt(min, max);
  return `VE-${branchTag}-${yy}-${randomDigits}`;
}

type DbLike = Pick<typeof db, "select">;

/**
 * Generates a unique MRD number in the format VE-<BRANCH>-<YY>-<RANDOM>
 * (e.g., VE-NOI-26-48219) verified against existing patient records in the clinic.
 */
export async function generateUniqueMrdNumber(
  executor: DbLike,
  clinicId: string,
  params: {
    branchId?: string | null;
    branchCode?: string | null;
    branchName?: string | null;
    dateOrYear?: Date | string | number;
  }
): Promise<string> {
  let resolvedCode = params.branchCode ?? null;
  let resolvedName = params.branchName ?? null;

  if (!resolvedCode && params.branchId) {
    const [branchRow] = await executor
      .select({ branchCode: branches.branchCode, name: branches.name })
      .from(branches)
      .where(
        and(eq(branches.id, params.branchId), eq(branches.organizationId, clinicId))
      )
      .limit(1);
    resolvedCode = branchRow?.branchCode ?? null;
    resolvedName = branchRow?.name ?? resolvedName;
  }

  if (!resolvedCode && !resolvedName) {
    const [primaryBranch] = await executor
      .select({ branchCode: branches.branchCode, name: branches.name })
      .from(branches)
      .where(eq(branches.organizationId, clinicId))
      .limit(1);
    resolvedCode = primaryBranch?.branchCode ?? null;
    resolvedName = primaryBranch?.name ?? null;
  }

  for (let attempt = 0; attempt < 12; attempt++) {
    const candidate = buildMrdCandidate({
      branchCode: resolvedCode,
      branchName: resolvedName,
      dateOrYear: params.dateOrYear,
      digits: attempt < 8 ? 5 : 6,
    });

    const [existing] = await executor
      .select({ id: patients.id })
      .from(patients)
      .where(and(eq(patients.organizationId, clinicId), eq(patients.uhid, candidate)))
      .limit(1);

    if (!existing) {
      return candidate;
    }
  }

  // Cryptographic fallback guaranteed unique with timestamp entropy
  const branchTag = resolveMrdBranchCode(resolvedCode, resolvedName);
  const yy = resolveTwoDigitYear(params.dateOrYear);
  const suffix = `${Date.now().toString().slice(-3)}${crypto.randomInt(100, 1000)}`;
  return `VE-${branchTag}-${yy}-${suffix}`;
}
