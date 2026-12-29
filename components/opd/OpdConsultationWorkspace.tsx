"use client";

import * as React from "react";
import Link from "next/link";
import {
  Save,
  CheckCircle2,
  Printer,
  Receipt,
  Loader2,
  AlertCircle,
  Lock,
  Sparkles,
  ArrowRight,
  User,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { OpdReasonSelector } from "@/components/opd/OpdReasonSelector";
import { StaffMentionInput, type StaffMentionOption } from "@/components/notifications/StaffMentionInput";
import { dispatchStaffMentions } from "@/lib/notifications/dispatch-client";
import { useEvaPageBridge } from "@/components/copilot/EvaAssistantProvider";
import { toast } from "sonner";
import { OrthopticsBvForm } from "@/components/opd/workups/OrthopticsBvForm";
import { MyopiaCaseSheetForm } from "@/components/opd/workups/MyopiaCaseSheetForm";
import { RgpLensForm } from "@/components/opd/workups/RgpLensForm";
import { ScleralLensForm } from "@/components/opd/workups/ScleralLensForm";
import { SoftContactLensForm } from "@/components/opd/workups/SoftContactLensForm";
import { GeneralOpdForm } from "@/components/opd/workups/GeneralOpdForm";
import { OpdAiHighlightProvider } from "@/components/opd/workups/OpdAiHighlightContext";
import { prefillWorkupFromSources } from "@/lib/opd-workup-autofill";
import { z } from "zod";
import { RefractionForm } from "@/components/opd/workups/RefractionForm";
import { CaseSheetForm } from "@/components/opd/workups/CaseSheetForm";
import {
  OPD_WORKUP_REASONS,
  OPD_WORKUP_META,
  createEmptyWorkupData,
  orthopticsBvSchema,
  myopiaCaseSheetSchema,
  rgpLensSchema,
  scleralLensSchema,
  softContactLensSchema,
  generalOpdSchema,
  refractionSchema,
  caseSheetSchema,
  type OpdWorkupReason,
  type AnyOpdWorkupData,
  type OrthopticsBvData,
  type MyopiaCaseSheetData,
  type RgpLensData,
  type ScleralLensData,
  type SoftContactLensData,
  type GeneralOpdData,
  type RefractionData,
  type CaseSheetData,
} from "@/lib/validations/opd-workup";
import {
  buildEmptyWorkupMap,
  buildWorkupScopeKey,
  mergeServerAndCachedWorkups,
  readCachedWorkupSession,
  writeCachedWorkupSession,
  type ServerOpdConsultationRecord,
} from "@/utils/opd-workup-cache";
import type { Appointment, Patient } from "@/types/hms";

interface OpdConsultationWorkspaceProps {
  appointment: Appointment;
  patient: Patient | null;
  onOpenBillingModal: () => void;
  onOpenPrescriptionModal?: (context?: { chiefComplaint?: string; diagnosis?: string }) => void;
  onOpenPrintModal: (reason?: OpdWorkupReason) => void;
  onOpenPrintRx?: (reason?: OpdWorkupReason) => void;
  onOpenPrintBill?: () => void;
  onActiveReasonChange?: (reason: OpdWorkupReason) => void;
  onWorkupsSnapshotChange?: (
    appointmentId: string,
    workups: Record<OpdWorkupReason, AnyOpdWorkupData>
  ) => void;
  onAppointmentUpdated?: () => void;
  rxCount?: number;
  billCount?: number;
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

const WORKUP_SCHEMA_BY_REASON: Record<OpdWorkupReason, z.ZodTypeAny> = {
  ORTHOPTICS_BV: orthopticsBvSchema,
  MYOPIA_CASE_SHEET: myopiaCaseSheetSchema,
  RGP_LENS: rgpLensSchema,
  SCLERAL_LENS: scleralLensSchema,
  SOFT_CONTACT_LENS: softContactLensSchema,
  GENERAL_OPD: generalOpdSchema,
  REFRACTION: refractionSchema,
  CASE_SHEET: caseSheetSchema,
};

function unwrapZodObjectSchema(schema: z.ZodTypeAny): z.ZodObject<z.ZodRawShape> | null {
  let current: z.ZodTypeAny = schema;
  while (current) {
    if (current instanceof z.ZodObject) return current;
    if (
      current instanceof z.ZodDefault ||
      current instanceof z.ZodOptional ||
      current instanceof z.ZodNullable
    ) {
      current = current._def.innerType;
      continue;
    }
    break;
  }
  return null;
}

/**
 * Recursively strips unknown/hallucinated keys from incoming AI workup patches
 * using the target OpdWorkupReason Zod schema so invalid keys are never merged
 * into React state or localStorage.
 */
function filterPatchByZodSchema(
  schema: z.ZodTypeAny,
  patch: Record<string, unknown>,
  pathPrefix: string,
  strippedKeys: string[]
): Record<string, unknown> {
  const objectSchema = unwrapZodObjectSchema(schema);
  if (!objectSchema) return patch;

  const shape = objectSchema.shape;
  const filtered: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const fieldSchema = shape[key];
    const fullPath = pathPrefix ? `${pathPrefix}.${key}` : key;
    if (!fieldSchema) {
      strippedKeys.push(fullPath);
      continue;
    }
    if (isPlainRecord(value)) {
      const nestedObj = unwrapZodObjectSchema(fieldSchema);
      if (nestedObj) {
        const nestedFiltered = filterPatchByZodSchema(nestedObj, value, fullPath, strippedKeys);
        if (Object.keys(nestedFiltered).length > 0) {
          filtered[key] = nestedFiltered;
        }
        continue;
      }
    }
    filtered[key] = value;
  }
  return filtered;
}

function collectFilledFieldKeys(
  obj: unknown,
  prefix = "",
  out: string[] = []
): string[] {
  if (!isPlainRecord(obj)) return out;
  for (const [key, value] of Object.entries(obj)) {
    if (value === null || value === undefined) continue;
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") {
      if (value.trim().length > 0) out.push(path);
    } else if (typeof value === "number" || typeof value === "boolean") {
      if (value !== false && value !== 0) out.push(path);
    } else if (Array.isArray(value)) {
      if (value.length > 0) {
        const hasNonEmpty = value.some((item) => {
          if (typeof item === "string") return item.trim().length > 0;
          if (typeof item === "boolean") return item;
          if (isPlainRecord(item)) {
            return collectFilledFieldKeys(item, "", []).length > 0;
          }
          return item !== null && item !== undefined;
        });
        if (hasNonEmpty) out.push(path);
      }
    } else if (isPlainRecord(value)) {
      collectFilledFieldKeys(value, path, out);
    }
  }
  return out;
}

interface FieldConflict {
  path: string;
  existingValue: string;
  proposedValue: string;
}

function partitionPatchConflicts(
  base: unknown,
  patch: Record<string, unknown>,
  pathPrefix = "",
  conflicts: FieldConflict[] = [],
  appliedPaths: string[] = []
): { safePatch: Record<string, unknown>; conflicts: FieldConflict[]; appliedPaths: string[] } {
  const safePatch: Record<string, unknown> = {};
  const baseRec = isPlainRecord(base) ? base : {};

  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const fullPath = pathPrefix ? `${pathPrefix}.${key}` : key;
    const prevVal = baseRec[key];

    if (isPlainRecord(value) && isPlainRecord(prevVal)) {
      const nested = partitionPatchConflicts(prevVal, value, fullPath, conflicts, appliedPaths);
      if (Object.keys(nested.safePatch).length > 0) {
        safePatch[key] = nested.safePatch;
      }
      continue;
    }

    if (typeof value === "string" && typeof prevVal === "string") {
      const existingTrim = prevVal.trim();
      const nextTrim = value.trim();
      if (existingTrim.length > 0 && nextTrim.length > 0 && existingTrim !== nextTrim) {
        conflicts.push({
          path: fullPath,
          existingValue: existingTrim,
          proposedValue: nextTrim,
        });
        continue;
      }
    }

    safePatch[key] = value;
    appliedPaths.push(fullPath);
  }

  return { safePatch, conflicts, appliedPaths };
}

function collectLeafPaths(patch: Record<string, unknown>, prefix = "", out: string[] = []): string[] {
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const fullPath = prefix ? `${prefix}.${key}` : key;
    if (isPlainRecord(value)) {
      collectLeafPaths(value, fullPath, out);
    } else {
      out.push(fullPath);
    }
  }
  return out;
}

function deepMergeWorkupPatch<T>(base: T, patch: Record<string, unknown>): T {
  const result: Record<string, unknown> = isPlainRecord(base) ? { ...base } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const prevVal = result[key];
    if (isPlainRecord(prevVal) && isPlainRecord(value)) {
      result[key] = deepMergeWorkupPatch(prevVal, value);
    } else {
      result[key] = value;
    }
  }
  return result as T;
}

export function OpdConsultationWorkspace({
  appointment,
  patient,
  onOpenBillingModal,
  onOpenPrescriptionModal,
  onOpenPrintModal,
  onOpenPrintRx,
  onOpenPrintBill,
  onActiveReasonChange,
  onWorkupsSnapshotChange,
  onAppointmentUpdated,
  rxCount = 0,
  billCount = 0,
}: OpdConsultationWorkspaceProps) {
  const scopeKey = React.useMemo(
    () => buildWorkupScopeKey(appointment.organizationId, appointment.id),
    [appointment.organizationId, appointment.id]
  );

  const [addedPages, setAddedPages] = React.useState<OpdWorkupReason[]>(["GENERAL_OPD"]);
  const [selectedReason, setSelectedReason] = React.useState<OpdWorkupReason>("GENERAL_OPD");
  const [savedReasons, setSavedReasons] = React.useState<OpdWorkupReason[]>([]);
  const [dirtyReasons, setDirtyReasons] = React.useState<OpdWorkupReason[]>([]);
  const [consultationIdsByReason, setConsultationIdsByReason] = React.useState<
    Partial<Record<OpdWorkupReason, string>>
  >({});
  const [statusByReason, setStatusByReason] = React.useState<
    Partial<Record<OpdWorkupReason, "DRAFT" | "FINALIZED">>
  >({});
  const [appointmentTypeName, setAppointmentTypeName] = React.useState<string | null>(null);
  const [workupsByReason, setWorkupsByReason] =
    React.useState<Record<OpdWorkupReason, AnyOpdWorkupData>>(buildEmptyWorkupMap);
  const [highlightedByReason, setHighlightedByReason] = React.useState<
    Partial<Record<OpdWorkupReason, string[]>>
  >({});
  const highlightTimersRef = React.useRef<Partial<Record<OpdWorkupReason, number>>>({});

  const addHighlights = React.useCallback((reason: OpdWorkupReason, paths: string[]) => {
    if (paths.length === 0) return;
    setHighlightedByReason((prev) => ({
      ...prev,
      [reason]: Array.from(new Set([...(prev[reason] || []), ...paths])),
    }));
    const existingTimer = highlightTimersRef.current[reason];
    if (existingTimer) window.clearTimeout(existingTimer);
    highlightTimersRef.current[reason] = window.setTimeout(() => {
      setHighlightedByReason((prev) => {
        if (!prev[reason]) return prev;
        const next = { ...prev };
        delete next[reason];
        return next;
      });
      delete highlightTimersRef.current[reason];
    }, 5000);
  }, []);

  const clearFieldHighlight = React.useCallback(
    (fieldPath: string) => {
      setHighlightedByReason((prev) => {
        const current = prev[selectedReason];
        if (!current || !current.includes(fieldPath)) return prev;
        return {
          ...prev,
          [selectedReason]: current.filter((p) => p !== fieldPath),
        };
      });
    },
    [selectedReason]
  );

  React.useEffect(() => {
    const timers = highlightTimersRef.current;
    return () => {
      for (const id of Object.values(timers)) {
        if (id) window.clearTimeout(id);
      }
    };
  }, []);

  const activeHighlightedFields = React.useMemo(
    () => new Set(highlightedByReason[selectedReason] || []),
    [highlightedByReason, selectedReason]
  );

  // Live refs keep sequential Eva AI actions in the same tick atomic (no stale closure clobber)
  const addedPagesRef = React.useRef<OpdWorkupReason[]>(addedPages);
  const selectedReasonRef = React.useRef<OpdWorkupReason>(selectedReason);
  const workupsRef = React.useRef<Record<OpdWorkupReason, AnyOpdWorkupData>>(workupsByReason);
  const dirtyReasonsRef = React.useRef<OpdWorkupReason[]>(dirtyReasons);
  const statusByReasonRef = React.useRef<Partial<Record<OpdWorkupReason, "DRAFT" | "FINALIZED">>>(
    statusByReason
  );
  React.useEffect(() => {
    addedPagesRef.current = addedPages;
    selectedReasonRef.current = selectedReason;
    workupsRef.current = workupsByReason;
    dirtyReasonsRef.current = dirtyReasons;
    statusByReasonRef.current = statusByReason;
  }, [addedPages, selectedReason, workupsByReason, dirtyReasons, statusByReason]);

  const [isLoading, setIsLoading] = React.useState(false);
  const [isSaving, setIsSaving] = React.useState(false);
  const [isFinalizing, setIsFinalizing] = React.useState(false);
  const [completionModalOpen, setCompletionModalOpen] = React.useState(false);
  const [handoffNote, setHandoffNote] = React.useState("");
  const [mentionedStaff, setMentionedStaff] = React.useState<StaffMentionOption[]>([]);
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const isUuid = React.useMemo(
    () =>
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        appointment.id
      ),
    [appointment.id]
  );

  React.useEffect(() => {
    onActiveReasonChange?.(selectedReason);
  }, [selectedReason, onActiveReasonChange]);

  React.useEffect(() => {
    onWorkupsSnapshotChange?.(appointment.id, workupsByReason);
  }, [appointment.id, workupsByReason, onWorkupsSnapshotChange]);

  // Load saved consultations + per-patient local drafts whenever selected patient/appointment changes
  React.useEffect(() => {
    let active = true;

    const loadAppointmentWorkups = async () => {
      const cached = readCachedWorkupSession(scopeKey);
      const localMerged = mergeServerAndCachedWorkups({
        serverConsultations: [],
        inferredReason: "GENERAL_OPD",
        cached,
      });

      setAddedPages(localMerged.addedPages);
      setSelectedReason(localMerged.selectedReason);
      setWorkupsByReason(localMerged.workupsByReason);
      setDirtyReasons(localMerged.dirtyReasons);
      setSavedReasons([]);
      setConsultationIdsByReason({});
      setStatusByReason({});
      setAppointmentTypeName(null);
      setFeedback(null);

      if (!isUuid) {
        return;
      }

      setIsLoading(true);
      try {
        const res = await fetch(
          `/api/crm/opd/consultations?appointmentId=${encodeURIComponent(appointment.id)}`
        );
        const data = await res.json().catch(() => ({}));
        if (!active) return;

        if (data.success) {
          const inferredReason: OpdWorkupReason = OPD_WORKUP_REASONS.includes(
            data.inferredReason
          )
            ? data.inferredReason
            : "GENERAL_OPD";
          setAppointmentTypeName(data.appointmentTypeName || null);

          const serverConsultations: ServerOpdConsultationRecord[] = Array.isArray(
            data.consultations
          )
            ? data.consultations
            : data.consultation
            ? [data.consultation]
            : [];

          const merged = mergeServerAndCachedWorkups({
            serverConsultations,
            inferredReason,
            cached: readCachedWorkupSession(scopeKey),
          });

          setAddedPages(merged.addedPages);
          setSelectedReason(merged.selectedReason);
          setWorkupsByReason(merged.workupsByReason);
          setDirtyReasons(merged.dirtyReasons);
          setSavedReasons(merged.savedReasons);
          setConsultationIdsByReason(merged.consultationIdsByReason);
          setStatusByReason(merged.statusByReason);
        }
      } catch (err) {
        if (!active) return;
        console.error("Failed to load OPD consultation:", err);
      } finally {
        if (active) setIsLoading(false);
      }
    };

    void loadAppointmentWorkups();

    return () => {
      active = false;
    };
  }, [appointment.id, scopeKey, isUuid]);

  const persistSnapshot = React.useCallback(
    (params: {
      nextAddedPages: OpdWorkupReason[];
      nextSelectedReason: OpdWorkupReason;
      nextWorkups: Record<OpdWorkupReason, AnyOpdWorkupData>;
      nextDirtyReasons: OpdWorkupReason[];
    }) => {
      const partialWorkups: Partial<Record<OpdWorkupReason, AnyOpdWorkupData>> = {};
      for (const reason of params.nextAddedPages) {
        partialWorkups[reason] = params.nextWorkups[reason];
      }
      writeCachedWorkupSession(scopeKey, {
        addedPages: params.nextAddedPages,
        selectedReason: params.nextSelectedReason,
        workupsByReason: partialWorkups,
        dirtyReasons: params.nextDirtyReasons,
        updatedAt: new Date().toISOString(),
      });
    },
    [scopeKey]
  );

  const openOrSwitchPage = (reason: OpdWorkupReason) => {
    const nextAddedPages = addedPages.includes(reason)
      ? addedPages
      : [...addedPages, reason];

    let nextWorkups = workupsByReason;
    let nextDirtyReasons = dirtyReasons;

    if (statusByReason[reason] !== "FINALIZED") {
      const { nextData, changed } = prefillWorkupFromSources(
        reason,
        workupsByReason[reason],
        workupsByReason
      );
      if (changed) {
        nextWorkups = { ...workupsByReason, [reason]: nextData };
        nextDirtyReasons = dirtyReasons.includes(reason)
          ? dirtyReasons
          : [...dirtyReasons, reason];
        setWorkupsByReason(nextWorkups);
        setDirtyReasons(nextDirtyReasons);
        toast.info(`Auto-filled shared fields into ${OPD_WORKUP_META[reason].shortLabel}`);
      }
    }

    setAddedPages(nextAddedPages);
    setSelectedReason(reason);
    setFeedback(null);
    persistSnapshot({
      nextAddedPages,
      nextSelectedReason: reason,
      nextWorkups,
      nextDirtyReasons,
    });
  };

  const handleSelectReason = (reason: OpdWorkupReason) => {
    openOrSwitchPage(reason);
  };

  const handleAddPage = (reason: OpdWorkupReason) => {
    openOrSwitchPage(reason);
  };

  const handleRemovePage = (reason: OpdWorkupReason) => {
    if (addedPages.length <= 1) return;
    if (savedReasons.includes(reason) || statusByReason[reason] === "FINALIZED") return;
    if (
      dirtyReasons.includes(reason) &&
      !window.confirm(
        `Remove "${OPD_WORKUP_META[reason].shortLabel}" and discard its unsaved entries?`
      )
    ) {
      return;
    }

    const nextAddedPages = addedPages.filter((r) => r !== reason);
    const nextSelectedReason =
      selectedReason === reason ? nextAddedPages[0] : selectedReason;
    const nextDirtyReasons = dirtyReasons.filter((r) => r !== reason);
    const nextWorkups = {
      ...workupsByReason,
      [reason]: createEmptyWorkupData(reason),
    };

    setAddedPages(nextAddedPages);
    setSelectedReason(nextSelectedReason);
    setDirtyReasons(nextDirtyReasons);
    setWorkupsByReason(nextWorkups);
    setFeedback(null);

    persistSnapshot({
      nextAddedPages,
      nextSelectedReason,
      nextWorkups,
      nextDirtyReasons,
    });
  };

  const updateCurrentWorkup = (nextData: AnyOpdWorkupData) => {
    const nextAddedPages = addedPages.includes(selectedReason)
      ? addedPages
      : [...addedPages, selectedReason];
    const nextWorkups = {
      ...workupsByReason,
      [selectedReason]: nextData,
    };
    const nextDirtyReasons = dirtyReasons.includes(selectedReason)
      ? dirtyReasons
      : [...dirtyReasons, selectedReason];

    setAddedPages(nextAddedPages);
    setWorkupsByReason(nextWorkups);
    setDirtyReasons(nextDirtyReasons);
    setFeedback(null);

    persistSnapshot({
      nextAddedPages,
      nextSelectedReason: selectedReason,
      nextWorkups,
      nextDirtyReasons,
    });
  };

  const activeFilledFieldKeys = React.useMemo(
    () => collectFilledFieldKeys(workupsByReason[selectedReason]),
    [workupsByReason, selectedReason]
  );

  // Expose live workup tabs & non-destructive atomic deep-patch capability to Eva AI
  useEvaPageBridge("opd-workspace", {
    pageLabel: "OPD Console",
    activeAppointmentId: appointment.id,
    activePatientId: patient?.id || appointment.patientId,
    activePatientName: patient?.fullName || appointment.patientName || null,
    activeWorkupReason: selectedReason,
    availableWorkupReasons: [...OPD_WORKUP_REASONS],
    activeWorkupStatus: statusByReason[selectedReason] || "DRAFT",
    dirtyWorkups: dirtyReasons,
    filledFieldKeys: activeFilledFieldKeys,
    onSwitchOrAddWorkup: (reason) => {
      if (!OPD_WORKUP_REASONS.includes(reason)) return false;
      const curAdded = addedPagesRef.current;
      const nextAddedPages = curAdded.includes(reason) ? curAdded : [...curAdded, reason];
      let nextWorkups = workupsRef.current;
      let nextDirtyReasons = dirtyReasonsRef.current;
      if (statusByReasonRef.current[reason] !== "FINALIZED") {
        const { nextData, changed } = prefillWorkupFromSources(
          reason,
          workupsRef.current[reason],
          workupsRef.current
        );
        if (changed) {
          nextWorkups = { ...workupsRef.current, [reason]: nextData };
          nextDirtyReasons = nextDirtyReasons.includes(reason)
            ? nextDirtyReasons
            : [...nextDirtyReasons, reason];
          workupsRef.current = nextWorkups;
          dirtyReasonsRef.current = nextDirtyReasons;
          setWorkupsByReason(nextWorkups);
          setDirtyReasons(nextDirtyReasons);
        }
      }
      addedPagesRef.current = nextAddedPages;
      selectedReasonRef.current = reason;
      setAddedPages(nextAddedPages);
      setSelectedReason(reason);
      setFeedback(null);
      persistSnapshot({
        nextAddedPages,
        nextSelectedReason: reason,
        nextWorkups,
        nextDirtyReasons,
      });
      return true;
    },
    onPatchWorkup: (patch, workupReason) => {
      const targetReason: OpdWorkupReason =
        workupReason && OPD_WORKUP_REASONS.includes(workupReason)
          ? workupReason
          : selectedReasonRef.current;
      if (statusByReasonRef.current[targetReason] === "FINALIZED") {
        const msg = `${OPD_WORKUP_META[targetReason].shortLabel} is finalized and locked. Add a new form tab to record more findings.`;
        toast.error(msg);
        return { ok: false, error: msg };
      }
      const strippedKeys: string[] = [];
      const sanitizedPatch = filterPatchByZodSchema(
        WORKUP_SCHEMA_BY_REASON[targetReason],
        patch,
        "",
        strippedKeys
      );
      if (strippedKeys.length > 0) {
        console.warn(
          `[Eva OPD] Stripped unknown patch keys for ${targetReason}:`,
          strippedKeys
        );
      }
      if (Object.keys(sanitizedPatch).length === 0) {
        const msg = `No valid fields matched for ${OPD_WORKUP_META[targetReason].shortLabel}.`;
        toast.error(msg);
        return { ok: false, error: msg };
      }
      const prevWorkup = workupsRef.current[targetReason];
      const prevAddedPages = addedPagesRef.current;
      const prevSelectedReason = selectedReasonRef.current;
      const prevDirtyReasons = dirtyReasonsRef.current;

      const applyPatchData = (patchToApply: Record<string, unknown>, highlightPaths: string[]) => {
        const curAdded = addedPagesRef.current;
        const nextAddedPages = curAdded.includes(targetReason)
          ? curAdded
          : [...curAdded, targetReason];
        const mergedData = deepMergeWorkupPatch(workupsRef.current[targetReason], patchToApply);
        if (targetReason === "GENERAL_OPD" && "clinicalHistoryTags" in patchToApply) {
          const canonicalTags = [
            "No prior ocular surgery",
            "Spectacle wearer",
            "Contact lens wearer",
            "Family history of glaucoma",
            "Hypertensive",
            "Diabetic",
            "No known drug allergies",
          ];
          const rawTags = patchToApply.clinicalHistoryTags;
          const incoming = Array.isArray(rawTags)
            ? rawTags.map((t) => String(t).trim()).filter(Boolean)
            : typeof rawTags === "string" && rawTags.trim()
            ? rawTags.split(",").map((t) => t.trim()).filter(Boolean)
            : [];
          const normalizedIncoming = incoming.map((tag) => {
            const lower = tag.toLowerCase();
            return canonicalTags.find((c) => c.toLowerCase() === lower) || tag;
          });
          const existing = Array.isArray(
            (workupsRef.current.GENERAL_OPD as GeneralOpdData).clinicalHistoryTags
          )
            ? (workupsRef.current.GENERAL_OPD as GeneralOpdData).clinicalHistoryTags
            : [];
          (mergedData as GeneralOpdData).clinicalHistoryTags = Array.from(
            new Set([...existing, ...normalizedIncoming])
          );
        }
        const nextWorkups = {
          ...workupsRef.current,
          [targetReason]: mergedData,
        };
        const curDirty = dirtyReasonsRef.current;
        const nextDirtyReasons = curDirty.includes(targetReason)
          ? curDirty
          : [...curDirty, targetReason];

        addedPagesRef.current = nextAddedPages;
        selectedReasonRef.current = targetReason;
        workupsRef.current = nextWorkups;
        dirtyReasonsRef.current = nextDirtyReasons;

        setAddedPages(nextAddedPages);
        setSelectedReason(targetReason);
        setWorkupsByReason(nextWorkups);
        setDirtyReasons(nextDirtyReasons);
        setFeedback(null);
        addHighlights(targetReason, highlightPaths);

        persistSnapshot({
          nextAddedPages,
          nextSelectedReason: targetReason,
          nextWorkups,
          nextDirtyReasons,
        });
      };

      const { safePatch, conflicts, appliedPaths } = partitionPatchConflicts(
        prevWorkup,
        sanitizedPatch
      );

      if (Object.keys(safePatch).length > 0) {
        applyPatchData(safePatch, appliedPaths);
      }

      if (conflicts.length > 0) {
        const preview = conflicts
          .slice(0, 2)
          .map((c) => `${c.path}: "${c.existingValue}" → "${c.proposedValue}"`)
          .join("; ");
        toast.warning(
          `Skipped ${conflicts.length} existing field(s) to protect your notes (${preview})`,
          {
            duration: 10000,
            action: {
              label: `Overwrite (${conflicts.length})`,
              onClick: () => {
                applyPatchData(sanitizedPatch, collectLeafPaths(sanitizedPatch));
                toast.success(`Eva updated ${OPD_WORKUP_META[targetReason].shortLabel}`, {
                  action: {
                    label: "Undo",
                    onClick: () => {
                      const restoredWorkups = { ...workupsRef.current, [targetReason]: prevWorkup };
                      addedPagesRef.current = prevAddedPages;
                      selectedReasonRef.current = prevSelectedReason;
                      workupsRef.current = restoredWorkups;
                      dirtyReasonsRef.current = prevDirtyReasons;
                      setAddedPages(prevAddedPages);
                      setSelectedReason(prevSelectedReason);
                      setWorkupsByReason(restoredWorkups);
                      setDirtyReasons(prevDirtyReasons);
                      persistSnapshot({
                        nextAddedPages: prevAddedPages,
                        nextSelectedReason: prevSelectedReason,
                        nextWorkups: restoredWorkups,
                        nextDirtyReasons: prevDirtyReasons,
                      });
                    },
                  },
                });
              },
            },
          }
        );
        return Object.keys(safePatch).length > 0
          ? true
          : {
              ok: false,
              error: `Skipped ${conflicts.length} field(s) that already have doctor-entered values. Click Overwrite on the warning toast to replace them.`,
            };
      }

      toast.info(`Eva updated ${OPD_WORKUP_META[targetReason].shortLabel}`, {
        action: {
          label: "Undo",
          onClick: () => {
            const restoredWorkups = { ...workupsRef.current, [targetReason]: prevWorkup };
            addedPagesRef.current = prevAddedPages;
            selectedReasonRef.current = prevSelectedReason;
            workupsRef.current = restoredWorkups;
            dirtyReasonsRef.current = prevDirtyReasons;
            setAddedPages(prevAddedPages);
            setSelectedReason(prevSelectedReason);
            setWorkupsByReason(restoredWorkups);
            setDirtyReasons(prevDirtyReasons);
            persistSnapshot({
              nextAddedPages: prevAddedPages,
              nextSelectedReason: prevSelectedReason,
              nextWorkups: restoredWorkups,
              nextDirtyReasons: prevDirtyReasons,
            });
          },
        },
      });
      return true;
    },
  });

  const handleSave = async (): Promise<string | null> => {
    if (!isUuid) {
      setFeedback({
        type: "error",
        message: "Please select a database-backed appointment to save.",
      });
      return null;
    }

    const candidateSet = new Set<OpdWorkupReason>();
    for (const reason of dirtyReasons) {
      if (statusByReason[reason] !== "FINALIZED") {
        candidateSet.add(reason);
      }
    }
    if (statusByReason[selectedReason] !== "FINALIZED") {
      candidateSet.add(selectedReason);
    }

    const reasonsToSave = Array.from(candidateSet);
    if (reasonsToSave.length === 0) {
      return consultationIdsByReason[selectedReason] || null;
    }

    setIsSaving(true);
    setFeedback(null);
    try {
      const results = await Promise.all(
        reasonsToSave.map(async (reason) => {
          const payload = {
            appointmentId: appointment.id,
            patientId: patient?.id || appointment.patientId,
            doctorId: appointment.doctorId || null,
            workupReason: reason,
            workupData: workupsByReason[reason],
          };

          const res = await fetch("/api/crm/opd/consultations", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.success || !data.consultation) {
            throw new Error(
              data.error || `Failed to save ${OPD_WORKUP_META[reason].shortLabel}.`
            );
          }
          return { reason, consultation: data.consultation as ServerOpdConsultationRecord };
        })
      );

      const nextIds = { ...consultationIdsByReason };
      const nextSavedSet = new Set(savedReasons);
      const nextStatusByReason = { ...statusByReason };

      for (const { reason, consultation } of results) {
        nextIds[reason] = consultation.id;
        nextSavedSet.add(reason);
        nextStatusByReason[reason] =
          consultation.status === "FINALIZED" ? "FINALIZED" : "DRAFT";
      }

      const savedThisCall = new Set(reasonsToSave);
      const nextDirtyReasons = dirtyReasons.filter((r) => !savedThisCall.has(r));

      setConsultationIdsByReason(nextIds);
      setSavedReasons(Array.from(nextSavedSet));
      setStatusByReason(nextStatusByReason);
      setDirtyReasons(nextDirtyReasons);

      persistSnapshot({
        nextAddedPages: addedPages,
        nextSelectedReason: selectedReason,
        nextWorkups: workupsByReason,
        nextDirtyReasons,
      });

      const savedLabels = reasonsToSave
        .map((r) => OPD_WORKUP_META[r].shortLabel)
        .join(" & ");
      setFeedback({
        type: "success",
        message: `${savedLabels} saved to patient record.`,
      });

      if (mentionedStaff.length > 0) {
        void sendStaffHandoffNotifications();
      }

      return nextIds[selectedReason] || results[0]?.consultation.id || null;
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Network error while saving OPD workup.",
      });
      return null;
    } finally {
      setIsSaving(false);
    }
  };

  const handleFinalize = async () => {
    if (!isUuid) {
      setFeedback({
        type: "error",
        message: "This appointment is not synced with PostgreSQL yet.",
      });
      return;
    }

    let targetId = consultationIdsByReason[selectedReason] || null;
    if (!targetId || dirtyReasons.length > 0) {
      targetId = await handleSave();
      if (!targetId) return;
    }

    setIsFinalizing(true);
    setFeedback(null);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 20000);
    try {
      const res = await fetch(`/api/crm/opd/consultations/${targetId}/finalize`, {
        method: "POST",
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setFeedback({
          type: "error",
          message: data.error || "Failed to finalize consultation.",
        });
        return;
      }

      const nextStatusByReason: Partial<Record<OpdWorkupReason, "DRAFT" | "FINALIZED">> = {
        ...statusByReason,
      };
      for (const reason of addedPages) {
        if (savedReasons.includes(reason) || reason === selectedReason) {
          nextStatusByReason[reason] = "FINALIZED";
        }
      }
      setStatusByReason(nextStatusByReason);
      setDirtyReasons([]);
      persistSnapshot({
        nextAddedPages: addedPages,
        nextSelectedReason: selectedReason,
        nextWorkups: workupsByReason,
        nextDirtyReasons: [],
      });
      setFeedback({
        type: "success",
        message: "Patient records added successfully & consultation finalized.",
      });
      if (mentionedStaff.length > 0) {
        void sendStaffHandoffNotifications();
      }
      setCompletionModalOpen(true);
      onAppointmentUpdated?.();
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === "AbortError";
      setFeedback({
        type: "error",
        message: isAbort
          ? "Finalization timed out. Please check your connection and try again."
          : "Network error while finalizing consultation.",
      });
    } finally {
      window.clearTimeout(timeoutId);
      setIsFinalizing(false);
    }
  };

  const activeStatus = statusByReason[selectedReason] || "DRAFT";
  const isReadOnly = activeStatus === "FINALIZED";
  const isActiveDirty = dirtyReasons.includes(selectedReason);
  const activeConsultationId = consultationIdsByReason[selectedReason] || null;
  const hasAnyDirty = dirtyReasons.length > 0;

  const isPatientUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    appointment.patientId || ""
  );

  const sendStaffHandoffNotifications = React.useCallback(
    async (overrideStaff?: StaffMentionOption[]) => {
      const targets = overrideStaff ?? mentionedStaff;
      if (targets.length === 0) return;
      try {
        const { sentCount } = await dispatchStaffMentions({
          recipientUserIds: targets.map((s) => s.userId),
          message:
            handoffNote.trim() ||
            `OPD handoff on ${appointment.patientName || "Patient"} (${OPD_WORKUP_META[selectedReason].shortLabel})`,
          sourcePage: "OPD Clinical",
          sourcePath: `/opd?patientId=${appointment.patientId}&appointmentId=${appointment.id}`,
          patientId: isPatientUuid ? appointment.patientId : null,
          patientName: appointment.patientName ?? null,
          patientUhid: appointment.patientUhid ?? null,
          patientPhone: appointment.patientPhone ?? null,
          appointmentId: isUuid ? appointment.id : null,
          branchId: appointment.branchId ?? null,
          metadataJson: {
            doctorName: appointment.doctorName ?? null,
            department: OPD_WORKUP_META[selectedReason].shortLabel,
            tokenNumber: appointment.tokenNumber ?? null,
            appointmentDate: appointment.appointmentDate ?? null,
            timeSlot: appointment.timeSlot ?? null,
          },
        });
        if (sentCount > 0) {
          toast.success(`Notified ${sentCount} staff member${sentCount > 1 ? "s" : ""}`);
          setHandoffNote("");
          setMentionedStaff([]);
        }
      } catch {
        toast.error("Failed to send staff notification");
      }
    },
    [
      mentionedStaff,
      handoffNote,
      appointment,
      selectedReason,
      isPatientUuid,
      isUuid,
    ]
  );

  const handleOpenPrescription = () => {
    const generalData = workupsByReason.GENERAL_OPD as GeneralOpdData | undefined;
    const refractionData = workupsByReason.REFRACTION as RefractionData | undefined;
    const caseSheetData = workupsByReason.CASE_SHEET as CaseSheetData | undefined;
    const myopiaData = workupsByReason.MYOPIA_CASE_SHEET as MyopiaCaseSheetData | undefined;
    const caseSheetComplaints = caseSheetData?.chiefComplaints
      ?.filter((c) => c.complaint.trim())
      .map((c) =>
        [
          c.complaint.trim(),
          c.eye ? `(${c.eye})` : "",
          c.durationValue ? `${c.durationValue} ${c.durationUnit}` : "",
        ]
          .filter(Boolean)
          .join(" ")
      )
      .join(", ");
    const chiefComplaint =
      generalData?.chiefComplaint ||
      caseSheetComplaints ||
      caseSheetData?.chiefComplaintsNotes ||
      (workupsByReason.ORTHOPTICS_BV as OrthopticsBvData | undefined)?.chiefComplaints ||
      appointment.chiefComplaints ||
      "";
    const diagnosis =
      generalData?.diagnosisSummary ||
      refractionData?.refractionDiagnosis ||
      myopiaData?.antiMyopiaStrategy ||
      appointment.diagnosisSummary ||
      "";
    onOpenPrescriptionModal?.({ chiefComplaint, diagnosis });
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 gap-2 overflow-hidden">
      {/* 1. Upper OPD Toolbar: Quick Rx/Bills + Add Medical Page (+) + Added Pages Switcher */}
      <OpdReasonSelector
        selectedReason={selectedReason}
        addedPages={addedPages}
        onSelectReason={handleSelectReason}
        onAddPage={handleAddPage}
        onRemovePage={handleRemovePage}
        savedReasons={savedReasons}
        dirtyReasons={dirtyReasons}
        statusByReason={statusByReason}
        appointmentTypeName={appointmentTypeName}
        onOpenPrescriptionModal={onOpenPrescriptionModal ? handleOpenPrescription : undefined}
        onOpenBillingModal={onOpenBillingModal}
        rxCount={rxCount}
        billCount={billCount}
      />

      {/* 2. Scrollable Active Workup Form Canvas (Enter moves to next field across all forms) */}
      <div
        className="flex-1 overflow-y-auto rounded-xl border border-slate-300/80 bg-slate-100/65 p-2 sm:p-3 min-h-0"
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.ctrlKey || e.metaKey || e.altKey) return;
          const target = e.target as HTMLElement | null;
          if (!target) return;
          const tag = target.tagName;
          // Keep native Enter behavior for multi-line textareas and buttons
          if (tag === "TEXTAREA" || tag === "BUTTON" || tag === "A") return;
          if (tag !== "INPUT" && tag !== "SELECT") return;
          if (tag === "INPUT") {
            const type = (target as HTMLInputElement).type;
            if (type === "checkbox" || type === "radio" || type === "submit" || type === "button") {
              return;
            }
          }

          const container = e.currentTarget;
          const focusables = Array.from(
            container.querySelectorAll<HTMLElement>(
              'input:not([disabled]):not([type="hidden"]):not([tabindex="-1"]), select:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]):not([tabindex="-1"])'
            )
          ).filter((el) => el.offsetParent !== null);

          const currentIndex = focusables.indexOf(target);
          if (currentIndex === -1) return;

          const nextIndex = e.shiftKey ? currentIndex - 1 : currentIndex + 1;
          const nextEl = focusables[nextIndex];
          if (nextEl) {
            e.preventDefault();
            nextEl.focus();
            if (nextEl.tagName === "INPUT" && (nextEl as HTMLInputElement).type === "text") {
              (nextEl as HTMLInputElement).select?.();
            }
          }
        }}
      >
        {isLoading ? (
          <div className="h-48 flex items-center justify-center gap-2 text-xs text-slate-500 bg-white rounded-xl border border-slate-200">
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
            <span>Loading patient workup pages...</span>
          </div>
        ) : (
          <OpdAiHighlightProvider
            highlightedFields={activeHighlightedFields}
            clearFieldHighlight={clearFieldHighlight}
          >
            {selectedReason === "ORTHOPTICS_BV" && (
              <OrthopticsBvForm
                data={workupsByReason.ORTHOPTICS_BV as OrthopticsBvData}
                onChange={updateCurrentWorkup}
                readOnly={isReadOnly}
              />
            )}
            {selectedReason === "MYOPIA_CASE_SHEET" && (
              <MyopiaCaseSheetForm
                data={workupsByReason.MYOPIA_CASE_SHEET as MyopiaCaseSheetData}
                onChange={updateCurrentWorkup}
                readOnly={isReadOnly}
              />
            )}
            {selectedReason === "RGP_LENS" && (
              <RgpLensForm
                data={workupsByReason.RGP_LENS as RgpLensData}
                onChange={updateCurrentWorkup}
                readOnly={isReadOnly}
              />
            )}
            {selectedReason === "SCLERAL_LENS" && (
              <ScleralLensForm
                data={workupsByReason.SCLERAL_LENS as ScleralLensData}
                onChange={updateCurrentWorkup}
                readOnly={isReadOnly}
              />
            )}
            {selectedReason === "SOFT_CONTACT_LENS" && (
              <SoftContactLensForm
                data={workupsByReason.SOFT_CONTACT_LENS as SoftContactLensData}
                onChange={updateCurrentWorkup}
                readOnly={isReadOnly}
              />
            )}
            {selectedReason === "GENERAL_OPD" && (
              <GeneralOpdForm
                data={workupsByReason.GENERAL_OPD as GeneralOpdData}
                onChange={updateCurrentWorkup}
                readOnly={isReadOnly}
                patientName={patient?.fullName || appointment.patientName}
                patientAge={patient?.age}
                patientGender={patient?.gender}
                patientPlace={patient?.city || patient?.address || ""}
                consultationDate={appointment.appointmentDate}
                onOpenElaboratedHistorySheet={() => openOrSwitchPage("CASE_SHEET")}
              />
            )}
            {selectedReason === "REFRACTION" && (
              <RefractionForm
                data={workupsByReason.REFRACTION as RefractionData}
                onChange={updateCurrentWorkup}
                readOnly={isReadOnly}
                onSave={() => void handleSave()}
                isSaving={isSaving}
              />
            )}
            {selectedReason === "CASE_SHEET" && (
              <CaseSheetForm
                data={workupsByReason.CASE_SHEET as CaseSheetData}
                onChange={updateCurrentWorkup}
                readOnly={isReadOnly}
                onSave={() => void handleSave()}
                isSaving={isSaving}
              />
            )}
          </OpdAiHighlightProvider>
        )}
      </div>

      {/* 2. Clean Sticky Bottom Action Bar (status + @tag handoff + actions) */}
      <div className="bg-white border border-slate-300/85 rounded-xl px-3 py-2 shadow-xs ring-1 ring-slate-900/[0.03] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {isReadOnly ? (
            <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] gap-1 shrink-0">
              <Lock className="h-3 w-3" />
              Finalized
            </Badge>
          ) : isActiveDirty || hasAnyDirty ? (
            <Badge className="bg-amber-50 text-amber-700 border border-amber-200 text-[11px] shrink-0">
              Unsaved Changes{dirtyReasons.length > 1 ? ` (${dirtyReasons.length} pages)` : ""}
            </Badge>
          ) : activeConsultationId ? (
            <Badge className="bg-blue-50 text-blue-700 border border-blue-200 text-[11px] shrink-0">
              Draft Saved ({savedReasons.length}{" "}
              {savedReasons.length === 1 ? "page" : "pages"})
            </Badge>
          ) : (
            <Badge className="bg-slate-100 text-slate-600 border border-slate-200 text-[11px] gap-1 shrink-0">
              <Sparkles className="h-3 w-3" />
              {OPD_WORKUP_META[selectedReason].shortLabel}
            </Badge>
          )}

          {feedback && (
            <span
              className={`text-xs font-medium flex items-center gap-1 truncate min-w-0 max-w-[220px] ${
                feedback.type === "error" ? "text-rose-600" : "text-emerald-700"
              }`}
            >
              {feedback.type === "error" ? (
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              )}
              {feedback.message}
            </span>
          )}

          <div className="flex-1 min-w-0">
            <StaffMentionInput
              value={handoffNote}
              onChange={(val, mentions) => {
                setHandoffNote(val);
                setMentionedStaff(mentions);
              }}
              placeholder="Tag staff for handoff…"
              onQuickNotify={(mentions) => sendStaffHandoffNotifications(mentions)}
              quickNotifyLabel="Send"
              compact
            />
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenPrintModal(selectedReason)}
            className="h-8 text-xs gap-1.5 border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
            title="Select sections & print OPD form"
          >
            <Printer className="h-3.5 w-3.5 text-slate-600" />
            <span className="hidden sm:inline">Print</span>
          </Button>
          <Button
            asChild
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1.5 border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            <Link href={`/patients/${appointment.patientId}`}>
              <User className="h-3.5 w-3.5 text-blue-600" />
              <span className="hidden sm:inline">Patient Detail</span>
            </Link>
          </Button>
          {!isReadOnly && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleSave}
                disabled={isSaving || isFinalizing}
                className="h-8 text-xs gap-1.5 border-blue-200 text-blue-700 hover:bg-blue-50 cursor-pointer"
              >
                {isSaving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                {dirtyReasons.length > 1
                  ? `Save All Drafts (${dirtyReasons.length})`
                  : "Save Draft"}
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleFinalize}
                disabled={isSaving || isFinalizing}
                className="h-8 text-xs gap-1.5 bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
              >
                {isFinalizing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                Finalize &amp; Complete
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Post-Finalization Completion Modal */}
      <Dialog open={completionModalOpen} onOpenChange={setCompletionModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              Patient Records Added Successfully
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Consultation for <strong>{appointment.patientName}</strong> has been finalized and saved to their clinical record.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
              <p className="text-[11px] font-semibold text-emerald-800">
                Finalized Medical Pages ({addedPages.length}):
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {addedPages.map((reason) => (
                  <Badge
                    key={reason}
                    variant="outline"
                    className="border-emerald-300 bg-white text-[11px] font-semibold text-emerald-800"
                  >
                    {OPD_WORKUP_META[reason].shortLabel}
                  </Badge>
                ))}
              </div>
            </div>

            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-[11px] font-semibold text-slate-700">
                Finalized Printouts (using Clinic Print Settings):
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setCompletionModalOpen(false);
                    onOpenPrintModal(selectedReason);
                  }}
                  className="h-8 text-xs gap-1.5 border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print Finalized Case Paper
                </Button>
                {rxCount > 0 && onOpenPrintRx && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setCompletionModalOpen(false);
                      onOpenPrintRx(selectedReason);
                    }}
                    className="h-8 text-xs gap-1.5 border-blue-200 bg-white text-blue-700 hover:bg-blue-50"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Print Finalized Rx
                  </Button>
                )}
                {billCount > 0 && onOpenPrintBill && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setCompletionModalOpen(false);
                      onOpenPrintBill();
                    }}
                    className="h-8 text-xs gap-1.5 border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50"
                  >
                    <Receipt className="h-3.5 w-3.5" />
                    Print Finalized Bill
                  </Button>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCompletionModalOpen(false)}
              className="h-8 text-xs"
            >
              Stay in OPD
            </Button>
            <Button asChild type="button" size="sm" className="h-8 text-xs gap-1.5 bg-blue-600 hover:bg-blue-700">
              <Link href={`/patients/${appointment.patientId}`}>
                <span>Go to Patient Detail Page</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
