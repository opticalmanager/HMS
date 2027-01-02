import {
  OPD_WORKUP_REASONS,
  createEmptyWorkupData,
  type AnyOpdWorkupData,
  type OpdWorkupReason,
} from "@/lib/validations/opd-workup";

import type { Draft, ServerCopy } from "@/lib/drafts/draft-sync";
import type { RxDraftContent } from "@/lib/validations/rx-draft";

export interface ServerOpdConsultationRecord {
  id: string;
  workupReason: OpdWorkupReason;
  workupDataJson?: Record<string, unknown> | null;
  status?: "DRAFT" | "FINALIZED" | string;
  updatedAt?: string;
}

export interface CachedWorkupSession {
  addedPages: OpdWorkupReason[];
  selectedReason: OpdWorkupReason;
  workupsByReason: Partial<Record<OpdWorkupReason, AnyOpdWorkupData>>;
  dirtyReasons: OpdWorkupReason[];
  /** Forms that only hold values copied from another form. They wait for a first edit. */
  prefilledReasons?: OpdWorkupReason[];
  /** For the forms with unsaved edits: the server's version that the edits started from. */
  bases?: Partial<Record<OpdWorkupReason, ServerCopy<AnyOpdWorkupData>>>;
  /** Lets edits be sent after the page has moved on to another patient. */
  patientId?: string;
  patientName?: string;
  doctorId?: string | null;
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
  strength?: string;
  medicineMasterId?: string;
  dosage: string;
  frequency: string;
  durationDays: number;
  instructions: string;
}

export interface CachedRxDraftTherapy {
  id: string;
  itemType?: "therapy" | "test";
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
  prescriptionId?: string;
  updatedAt: string;
  /** Has edits that the server does not have yet. */
  dirty?: boolean;
  base?: ServerCopy<RxDraftContent> | null;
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

/** Stands in when the browser refuses to store anything, so that typing still works. */
const inMemory = new Map<string, string>();

function readStoreMap<T>(storageKey: string): Record<string, T> {
  if (typeof window === "undefined") return {};
  try {
    const raw = inMemory.get(storageKey) ?? window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, T>)
      : {};
  } catch {
    return {};
  }
}

interface CacheEntry {
  updatedAt: string;
  dirty?: boolean;
  dirtyReasons?: OpdWorkupReason[];
}

const hasUnsavedEdits = (entry: CacheEntry) =>
  Boolean(entry.dirty) || Boolean(entry.dirtyReasons?.length);

function writeStoreMap<T extends CacheEntry>(storageKey: string, map: Record<string, T>): void {
  if (typeof window === "undefined") return;
  let entries = Object.entries(map);
  if (entries.length > MAX_CACHED_SESSIONS) {
    // Entries that are safe on the server go first, then the oldest.
    entries.sort(
      ([, a], [, b]) =>
        Number(hasUnsavedEdits(b)) - Number(hasUnsavedEdits(a)) || (a.updatedAt > b.updatedAt ? -1 : 1)
    );
    entries = entries.slice(0, MAX_CACHED_SESSIONS);
  }
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(entries)));
    inMemory.delete(storageKey);
  } catch {
    try {
      // Full. What the server already has can go.
      const unsaved = entries.filter(([, entry]) => hasUnsavedEdits(entry));
      window.localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(unsaved)));
      inMemory.delete(storageKey);
    } catch {
      inMemory.set(storageKey, JSON.stringify(Object.fromEntries(entries)));
    }
  }
}

/** Removes patient data that the server already has, when someone signs out or changes clinic. */
export function clearSavedDrafts(): void {
  for (const storageKey of [WORKUP_CACHE_STORAGE_KEY, RX_CACHE_STORAGE_KEY]) {
    const entries = Object.entries(readStoreMap<CacheEntry>(storageKey));
    const unsaved = entries.filter(([, entry]) => hasUnsavedEdits(entry));
    if (unsaved.length > 0) writeStoreMap(storageKey, Object.fromEntries(unsaved));
    else if (typeof window !== "undefined") {
      inMemory.delete(storageKey);
      window.localStorage.removeItem(storageKey);
    }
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
  const bases: CachedWorkupSession["bases"] = {};
  for (const reason of session.dirtyReasons) {
    const base = serverForms.get(`${scopeKey}|${reason}`) ?? map[scopeKey]?.bases?.[reason];
    if (base) bases[reason] = base;
  }
  map[scopeKey] = { ...session, bases };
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

/* ---------------------------------------------------------------------------------------------
 * What the server last confirmed, and the drafts as `DraftSync` reads and writes them.
 * ------------------------------------------------------------------------------------------- */

const serverForms = new Map<string, ServerCopy<AnyOpdWorkupData>>();

/** One form of one appointment. */
export const formKey = (scopeKey: string, reason: OpdWorkupReason) => `${scopeKey}|${reason}`;

export function splitFormKey(key: string): {
  scopeKey: string;
  appointmentId: string;
  reason: OpdWorkupReason;
} {
  const cut = key.lastIndexOf("|");
  const scopeKey = key.slice(0, cut);
  return {
    scopeKey,
    appointmentId: scopeKey.slice(scopeKey.indexOf(":") + 1),
    reason: key.slice(cut + 1) as OpdWorkupReason,
  };
}

export function readServerForm(key: string): ServerCopy<AnyOpdWorkupData> | null {
  return serverForms.get(key) ?? null;
}

export function forgetServerForm(key: string): void {
  serverForms.delete(key);
}

export function readFormDraft(key: string): Draft<AnyOpdWorkupData> | null {
  const { scopeKey, reason } = splitFormKey(key);
  const session = readCachedWorkupSession(scopeKey);
  const base = serverForms.get(key) ?? session?.bases?.[reason] ?? null;
  const data = session?.workupsByReason?.[reason] ?? base?.data;
  if (!data) return null;
  return {
    data,
    dirty: session?.dirtyReasons?.includes(reason) ?? false,
    base,
    editedAt: session?.updatedAt,
  };
}

export function writeFormDraft(key: string, draft: Draft<AnyOpdWorkupData>): void {
  const { scopeKey, reason } = splitFormKey(key);
  if (draft.base) serverForms.set(key, draft.base);
  const session = readCachedWorkupSession(scopeKey);
  // A form that was only looked at needs no copy in the browser.
  if (!session) return;
  const without = (reasons: OpdWorkupReason[] = []) => reasons.filter((r) => r !== reason);
  writeCachedWorkupSession(scopeKey, {
    ...session,
    addedPages: session.addedPages.includes(reason)
      ? session.addedPages
      : [...session.addedPages, reason],
    workupsByReason: { ...session.workupsByReason, [reason]: draft.data },
    dirtyReasons: draft.dirty
      ? [...without(session.dirtyReasons), reason]
      : without(session.dirtyReasons),
    prefilledReasons: without(session.prefilledReasons),
  });
}

/** Forms of this clinic with edits that never reached the server, for example after a crash. */
export function listUnsentForms(organizationId: string): string[] {
  const map = readStoreMap<CachedWorkupSession>(WORKUP_CACHE_STORAGE_KEY);
  return Object.entries(map)
    // Entries of the earlier version do not name the patient. They wait to be opened.
    .filter(([scopeKey, session]) => scopeKey.startsWith(`${organizationId}:`) && session.patientId)
    .flatMap(([scopeKey, session]) =>
      (session.dirtyReasons ?? [])
        .filter((reason) => !session.prefilledReasons?.includes(reason))
        .map((reason) => formKey(scopeKey, reason))
    );
}

export function rxContent(draft: CachedRxDraft): RxDraftContent {
  return {
    chiefComplaint: draft.chiefComplaint ?? "",
    symptoms: draft.symptoms ?? [],
    diagnosis: draft.diagnosis ?? "",
    followUpDays: draft.followUpDays ?? "",
    followUpInstructions: draft.followUpInstructions ?? "",
    clinicalAdvice: draft.clinicalAdvice ?? "",
    items: draft.items ?? [],
    therapies: draft.therapies ?? [],
    ...(draft.prescriptionId ? { prescriptionId: draft.prescriptionId } : {}),
  };
}

export function readRxDraft(scopeKey: string): Draft<RxDraftContent> | null {
  const cached = readCachedRxDraft(scopeKey);
  if (!cached) return null;
  return {
    data: rxContent(cached),
    // Drafts of the earlier version have no mark. They were never sent.
    dirty: cached.dirty ?? true,
    base: cached.base ?? null,
    editedAt: cached.updatedAt,
  };
}

export function writeRxDraft(scopeKey: string, draft: Draft<RxDraftContent>): void {
  writeCachedRxDraft(scopeKey, {
    ...draft.data,
    dirty: draft.dirty,
    base: draft.base,
    updatedAt: draft.editedAt ?? new Date().toISOString(),
  });
}
