import {
  OPD_WORKUP_REASONS,
  createEmptyWorkupData,
  type AnyOpdWorkupData,
  type OpdWorkupReason,
} from "@/lib/validations/opd-workup";

export interface ServerOpdConsultationRecord {
  id: string;
  workupReason: OpdWorkupReason;
  workupDataJson?: Record<string, unknown> | null;
  status?: "DRAFT" | "FINALIZED" | string;
}

export interface CachedWorkupSession {
  addedPages: OpdWorkupReason[];
  selectedReason: OpdWorkupReason;
  workupsByReason: Partial<Record<OpdWorkupReason, AnyOpdWorkupData>>;
  dirtyReasons: OpdWorkupReason[];
  updatedAt: string;
}

export interface MergedWorkupState {
  addedPages: OpdWorkupReason[];
  selectedReason: OpdWorkupReason;
  workupsByReason: Record<OpdWorkupReason, AnyOpdWorkupData>;
  dirtyReasons: OpdWorkupReason[];
  savedReasons: OpdWorkupReason[];
  consultationIdsByReason: Partial<Record<OpdWorkupReason, string>>;
  statusByReason: Partial<Record<OpdWorkupReason, "DRAFT" | "FINALIZED">>;
}

export interface CachedRxDraftItem {
  id: string;
  spokenName: string;
  /** Known when the medicine was picked from the catalog. Used for the allergy check. */
  genericName?: string;
  dosage: string;
  frequency: string;
  durationDays: number;
  instructions: string;
}

export interface CachedRxDraftTherapy {
  id: string;
  therapyName: string;
  frequency: string;
  duration: string;
  instructions: string;
}

export interface CachedRxDraft {
  chiefComplaint: string;
  symptoms?: string[];
  diagnosis: string;
  followUpDays: string;
  followUpInstructions?: string;
  clinicalAdvice?: string;
  items: CachedRxDraftItem[];
  therapies?: CachedRxDraftTherapy[];
  updatedAt: string;
}

const WORKUP_CACHE_STORAGE_KEY = "hms_opd_workup_drafts_v1";
const RX_CACHE_STORAGE_KEY = "hms_opd_rx_drafts_v1";
const MAX_CACHED_SESSIONS = 40;

export function buildWorkupScopeKey(
  organizationId: string | undefined | null,
  appointmentId: string
): string {
  return `${organizationId || "default"}:${appointmentId}`;
}

export function buildEmptyWorkupMap(): Record<OpdWorkupReason, AnyOpdWorkupData> {
  return {
    ORTHOPTICS_BV: createEmptyWorkupData("ORTHOPTICS_BV"),
    MYOPIA_CASE_SHEET: createEmptyWorkupData("MYOPIA_CASE_SHEET"),
    RGP_LENS: createEmptyWorkupData("RGP_LENS"),
    SCLERAL_LENS: createEmptyWorkupData("SCLERAL_LENS"),
    SOFT_CONTACT_LENS: createEmptyWorkupData("SOFT_CONTACT_LENS"),
    GENERAL_OPD: createEmptyWorkupData("GENERAL_OPD"),
    REFRACTION: createEmptyWorkupData("REFRACTION"),
    CASE_SHEET: createEmptyWorkupData("CASE_SHEET"),
  };
}

function isValidWorkupReason(val: unknown): val is OpdWorkupReason {
  return typeof val === "string" && (OPD_WORKUP_REASONS as readonly string[]).includes(val);
}

function readStoreMap<T>(storageKey: string): Record<string, T> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, T>)
      : {};
  } catch {
    return {};
  }
}

function writeStoreMap<T extends { updatedAt: string }>(
  storageKey: string,
  map: Record<string, T>
): void {
  if (typeof window === "undefined") return;
  try {
    const entries = Object.entries(map);
    if (entries.length > MAX_CACHED_SESSIONS) {
      entries.sort((a, b) => (a[1].updatedAt > b[1].updatedAt ? -1 : 1));
      const trimmed = Object.fromEntries(entries.slice(0, MAX_CACHED_SESSIONS));
      window.localStorage.setItem(storageKey, JSON.stringify(trimmed));
      return;
    }
    window.localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function readCachedWorkupSession(scopeKey: string): CachedWorkupSession | null {
  const map = readStoreMap<CachedWorkupSession>(WORKUP_CACHE_STORAGE_KEY);
  const entry = map[scopeKey];
  if (!entry || typeof entry !== "object") return null;
  return entry;
}

export function writeCachedWorkupSession(
  scopeKey: string,
  session: CachedWorkupSession
): void {
  const map = readStoreMap<CachedWorkupSession>(WORKUP_CACHE_STORAGE_KEY);
  map[scopeKey] = session;
  writeStoreMap(WORKUP_CACHE_STORAGE_KEY, map);
}

export function readCachedRxDraft(scopeKey: string): CachedRxDraft | null {
  const map = readStoreMap<CachedRxDraft>(RX_CACHE_STORAGE_KEY);
  return map[scopeKey] || null;
}

export function writeCachedRxDraft(scopeKey: string, draft: CachedRxDraft): void {
  const map = readStoreMap<CachedRxDraft>(RX_CACHE_STORAGE_KEY);
  map[scopeKey] = draft;
  writeStoreMap(RX_CACHE_STORAGE_KEY, map);
}

export function clearCachedRxDraft(scopeKey: string): void {
  const map = readStoreMap<CachedRxDraft>(RX_CACHE_STORAGE_KEY);
  if (!(scopeKey in map)) return;
  delete map[scopeKey];
  writeStoreMap(RX_CACHE_STORAGE_KEY, map);
}

/**
 * Merges DB-persisted multi-sheet consultations with unsaved local per-patient edits
 * so neither saved data nor active typing is ever lost across page/patient switches.
 */
export function mergeServerAndCachedWorkups(params: {
  serverConsultations: ServerOpdConsultationRecord[];
  inferredReason: OpdWorkupReason;
  cached: CachedWorkupSession | null;
}): MergedWorkupState {
  const { serverConsultations, inferredReason, cached } = params;
  const workupsByReason = buildEmptyWorkupMap();
  const addedSet = new Set<OpdWorkupReason>();
  const savedSet = new Set<OpdWorkupReason>();
  const consultationIdsByReason: Partial<Record<OpdWorkupReason, string>> = {};
  const statusByReason: Partial<Record<OpdWorkupReason, "DRAFT" | "FINALIZED">> = {};

  for (const row of serverConsultations) {
    if (!isValidWorkupReason(row.workupReason)) continue;
    const reason = row.workupReason;
    addedSet.add(reason);
    savedSet.add(reason);
    consultationIdsByReason[reason] = row.id;
    statusByReason[reason] = row.status === "FINALIZED" ? "FINALIZED" : "DRAFT";
    if (row.workupDataJson && typeof row.workupDataJson === "object") {
      workupsByReason[reason] = {
        ...createEmptyWorkupData(reason),
        ...row.workupDataJson,
      } as AnyOpdWorkupData;
    }
  }

  if (addedSet.size === 0) {
    addedSet.add(inferredReason);
  }

  const dirtySet = new Set<OpdWorkupReason>();
  if (cached) {
    if (Array.isArray(cached.addedPages)) {
      for (const reason of cached.addedPages) {
        if (isValidWorkupReason(reason)) {
          addedSet.add(reason);
        }
      }
    }

    const cachedDirty = Array.isArray(cached.dirtyReasons) ? cached.dirtyReasons : [];
    for (const reason of cachedDirty) {
      if (isValidWorkupReason(reason) && statusByReason[reason] !== "FINALIZED") {
        dirtySet.add(reason);
      }
    }

    if (cached.workupsByReason && typeof cached.workupsByReason === "object") {
      for (const reason of OPD_WORKUP_REASONS) {
        const cachedData = cached.workupsByReason[reason];
        if (!cachedData || typeof cachedData !== "object") continue;
        const shouldOverlay =
          statusByReason[reason] !== "FINALIZED" &&
          (dirtySet.has(reason) || !savedSet.has(reason));
        if (shouldOverlay) {
          workupsByReason[reason] = {
            ...createEmptyWorkupData(reason),
            ...cachedData,
          } as AnyOpdWorkupData;
          addedSet.add(reason);
        }
      }
    }
  }

  const addedPages = Array.from(addedSet);
  let selectedReason = inferredReason;
  if (cached && isValidWorkupReason(cached.selectedReason) && addedSet.has(cached.selectedReason)) {
    selectedReason = cached.selectedReason;
  } else if (serverConsultations[0] && isValidWorkupReason(serverConsultations[0].workupReason)) {
    selectedReason = serverConsultations[0].workupReason;
  } else if (!addedSet.has(selectedReason)) {
    selectedReason = addedPages[0];
  }

  return {
    addedPages,
    selectedReason,
    workupsByReason,
    dirtyReasons: Array.from(dirtySet),
    savedReasons: Array.from(savedSet),
    consultationIdsByReason,
    statusByReason,
  };
}
