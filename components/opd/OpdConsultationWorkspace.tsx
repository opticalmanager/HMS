"use client";

import * as React from "react";
import { announceFormsChanged } from "@/lib/eva/forms-changed";
import Link from "next/link";
import {
  Save,
  CheckCircle2,
  Printer,
  Receipt,
  Loader2,
  AlertCircle,
  Lock,
  Pencil,
  Pill,
  Sparkles,
  ArrowRight,
  User,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { OpdReasonSelector, type OpdExtraTab } from "@/components/opd/OpdReasonSelector";
import { StaffMentionInput, type StaffMentionOption } from "@/components/notifications/StaffMentionInput";
import { dispatchStaffMentions } from "@/lib/notifications/dispatch-client";
import {
  clearWorkupFields,
  describeFieldPath,
  describeHiddenRefractionFields,
  mergeWorkupPatch,
  normalizeWorkupPatch,
  workOutOnsetAge,
  summarizeWorkupValues,
} from "@/lib/eva/workup-patch";
import { useEvaPageBridge } from "@/components/copilot/EvaAssistantProvider";
import { toast } from "sonner";
import { OrthopticsBvForm } from "@/components/opd/workups/OrthopticsBvForm";
import { MyopiaCaseSheetForm } from "@/components/opd/workups/MyopiaCaseSheetForm";
import { RgpLensForm } from "@/components/opd/workups/RgpLensForm";
import { ScleralLensForm } from "@/components/opd/workups/ScleralLensForm";
import { SoftContactLensForm } from "@/components/opd/workups/SoftContactLensForm";
import { GeneralOpdForm } from "@/components/opd/workups/GeneralOpdForm";
import { AlsoRecordedFields } from "@/components/opd/workups/AlsoRecordedFields";
import { OpdAiHighlightProvider } from "@/components/opd/workups/OpdAiHighlightContext";
import {
  prefillWorkupFromSources,
  prefillWorkupFromAppointmentAndPatient,
} from "@/lib/opd-workup-autofill";
import { RefractionForm } from "@/components/opd/workups/RefractionForm";
import { CaseSheetForm } from "@/components/opd/workups/CaseSheetForm";
import {
  OPD_WORKUP_REASONS,
  OPD_WORKUP_META,
  createEmptyWorkupData,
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
  forgetServerForm,
  formKey,
  mergeServerAndCachedWorkups,
  readCachedWorkupSession,
  readFormDraft,
  readServerForm,
  splitFormKey,
  writeCachedWorkupSession,
  type ServerOpdConsultationRecord,
} from "@/utils/opd-workup-cache";
import type { SyncStatus } from "@/lib/drafts/draft-sync";
import { opdFormSync, toFormCopy } from "@/lib/drafts/opd-drafts";
import { useKeepFresh } from "@/hooks/useKeepFresh";
import { useStaffAccess } from "@/hooks/useStaffAccess";
import type { Appointment, Patient } from "@/types/hms";

interface OpdConsultationWorkspaceProps {
  appointment: Appointment;
  patient: Patient | null;
  onOpenBillingModal?: () => void;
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
  /**
   * EVA's page shows the prescription and the bill as tabs next to the forms. This is the
   * one that is open, or null while a form is shown. `children` holds what the tabs show.
   */
  openTab?: OpdExtraTab | null;
  /** A form was picked or filled, so it has to come to the front. */
  onShowForm?: () => void;
  children?: React.ReactNode;
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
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
  openTab,
  onShowForm,
  children,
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
  const { access } = useStaffAccess();
  const canEditFinalized = Boolean(
    access?.role === "owner" || access?.controls?.canApprovePrescriptions
  );
  const [statusByReason, setStatusByReason] = React.useState<
    Partial<Record<OpdWorkupReason, "DRAFT" | "FINALIZED">>
  >({});
  const [unlockedFinalizedKeys, setUnlockedFinalizedKeys] = React.useState<
    Record<string, boolean>
  >({});
  const unlockedKey = (reason: OpdWorkupReason) => `${appointment.id}::${reason}`;
  const isReasonUnlocked = (reason: OpdWorkupReason) =>
    Boolean(unlockedFinalizedKeys[unlockedKey(reason)]);
  const unlockedFinalizedRef = React.useRef<Record<string, boolean>>({});
  React.useEffect(() => {
    unlockedFinalizedRef.current = unlockedFinalizedKeys;
  }, [unlockedFinalizedKeys]);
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
  // Set once this appointment's saved forms are on screen. Eva AI waits for it before filling.
  const [readyAppointmentId, setReadyAppointmentId] = React.useState<string | null>(null);
  // Without the saved forms the page shows blank ones, which must not pass for empty records.
  const [loadProblem, setLoadProblem] = React.useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = React.useState(0);
  const [syncByReason, setSyncByReason] = React.useState<
    Partial<Record<OpdWorkupReason, { status: SyncStatus; message?: string }>>
  >({});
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
      setSyncByReason({});

      if (!isUuid) {
        setReadyAppointmentId(appointment.id);
        return;
      }

      setReadyAppointmentId(null);
      setLoadProblem(null);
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

          // Edits that are waiting here are joined with what others saved in the meantime.
          for (const row of serverConsultations) {
            opdFormSync.receive(formKey(scopeKey, row.workupReason), toFormCopy(row));
          }
          const merged = mergeServerAndCachedWorkups({
            serverConsultations: serverConsultations.map((row) => {
              const copy = readServerForm(formKey(scopeKey, row.workupReason));
              return copy
                ? {
                    ...row,
                    workupDataJson: copy.data as Record<string, unknown>,
                    status: copy.locked ? "FINALIZED" : "DRAFT",
                  }
                : row;
            }),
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
          setReadyAppointmentId(appointment.id);
          const untouched = readCachedWorkupSession(scopeKey)?.prefilledReasons ?? [];
          for (const reason of merged.dirtyReasons) {
            if (!untouched.includes(reason)) opdFormSync.edited(formKey(scopeKey, reason));
          }
        } else {
          setLoadProblem(
            res.status === 403
              ? "Your account cannot open this patient's saved OPD forms, so nothing can be filled or saved here."
              : "This patient's saved OPD forms could not be loaded. Wait before you enter anything. The page tries again by itself."
          );
        }
      } catch (err) {
        if (!active) return;
        setLoadProblem(
          "This patient's saved OPD forms could not be loaded. Check the connection. The page tries again by itself."
        );
        console.error("Failed to load OPD consultation:", err);
      } finally {
        if (active) setIsLoading(false);
      }
    };

    void loadAppointmentWorkups();

    return () => {
      active = false;
    };
  }, [appointment.id, scopeKey, isUuid, loadAttempt]);

  // What the background saving did: saved, joined with another computer's edits, or failed.
  React.useEffect(
    () =>
      opdFormSync.subscribe((event) => {
        const { scopeKey: changedScope, reason } = splitFormKey(event.key);
        const draft = changedScope === scopeKey ? readFormDraft(event.key) : null;
        if (!draft) return;
        const without = (reasons: OpdWorkupReason[]) => reasons.filter((r) => r !== reason);
        const withIt = (reasons: OpdWorkupReason[]) =>
          reasons.includes(reason) ? reasons : [...reasons, reason];

        dirtyReasonsRef.current = draft.dirty
          ? withIt(dirtyReasonsRef.current)
          : without(dirtyReasonsRef.current);
        setDirtyReasons(dirtyReasonsRef.current);
        setSyncByReason((prev) => ({
          ...prev,
          [reason]: { status: event.status, message: event.message },
        }));
        if (draft.base?.id) {
          const { id, locked } = draft.base;
          statusByReasonRef.current = {
            ...statusByReasonRef.current,
            [reason]: locked ? "FINALIZED" : "DRAFT",
          };
          setStatusByReason(statusByReasonRef.current);
          setSavedReasons(withIt);
          setConsultationIdsByReason((prev) => ({ ...prev, [reason]: id }));
        }
        if (event.dataChanged) {
          workupsRef.current = {
            ...workupsRef.current,
            [reason]: { ...createEmptyWorkupData(reason), ...draft.data } as AnyOpdWorkupData,
          };
          addedPagesRef.current = withIt(addedPagesRef.current);
          setWorkupsByReason(workupsRef.current);
          setAddedPages(addedPagesRef.current);
        }
      }),
    [scopeKey]
  );

  // Shows what was saved on another computer, without a reload.
  useKeepFresh(
    async () => {
      if (!isUuid) return;
      if (readyAppointmentId !== appointment.id) {
        if (loadProblem) setLoadAttempt((n) => n + 1);
        return;
      }
      const newest = OPD_WORKUP_REASONS.map(
        (reason) => readServerForm(formKey(scopeKey, reason))?.updatedAt ?? ""
      ).reduce((a, b) => (a > b ? a : b), "");
      const query = new URLSearchParams({
        appointmentId: appointment.id,
        changedSince: newest || new Date(0).toISOString(),
      });
      const data = await fetch(`/api/crm/opd/consultations?${query}`)
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null);
      if (!Array.isArray(data?.consultations)) return;
      for (const row of data.consultations as ServerOpdConsultationRecord[]) {
        opdFormSync.receive(formKey(scopeKey, row.workupReason), toFormCopy(row));
      }
    },
    { everyMs: 30_000 }
  );

  /** Null once this workspace is closed. */
  const openAppointmentIdRef = React.useRef<string | null>(null);
  React.useLayoutEffect(() => {
    openAppointmentIdRef.current = appointment?.id ?? null;
    return () => {
      openAppointmentIdRef.current = null;
    };
  }, [appointment?.id]);

  // Non-destructively sync Appointment & Patient registration details into open OPD forms
  React.useEffect(() => {
    if (isLoading) return;
    setWorkupsByReason((prev) => {
      let anyChanged = false;
      const next = { ...prev };
      for (const reason of addedPagesRef.current) {
        if (statusByReason[reason] === "FINALIZED") continue;
        const { nextData, changed } = prefillWorkupFromAppointmentAndPatient(
          reason,
          next[reason],
          appointment,
          patient
        );
        if (changed) {
          next[reason] = nextData;
          anyChanged = true;
        }
      }
      if (!anyChanged) return prev;
      workupsRef.current = next;
      return next;
    });
  }, [appointment, patient, isLoading, statusByReason]);

  const persistSnapshot = React.useCallback(
    (params: {
      nextAddedPages: OpdWorkupReason[];
      nextSelectedReason: OpdWorkupReason;
      nextWorkups: Record<OpdWorkupReason, AnyOpdWorkupData>;
      nextDirtyReasons: OpdWorkupReason[];
      /** The form the person, or Eva for them, changed. It is saved after a short pause. */
      edited?: OpdWorkupReason;
      /** A form that was only opened and got values from another form. Not saved by itself. */
      prefilled?: OpdWorkupReason;
    }) => {
      const { edited, prefilled } = params;
      const before = readCachedWorkupSession(scopeKey);
      const partialWorkups: Partial<Record<OpdWorkupReason, AnyOpdWorkupData>> = {};
      for (const reason of params.nextAddedPages) {
        partialWorkups[reason] = params.nextWorkups[reason];
      }
      writeCachedWorkupSession(scopeKey, {
        addedPages: params.nextAddedPages,
        selectedReason: params.nextSelectedReason,
        workupsByReason: partialWorkups,
        dirtyReasons: params.nextDirtyReasons,
        prefilledReasons: params.nextDirtyReasons.filter(
          (reason) =>
            reason !== edited &&
            (before?.prefilledReasons?.includes(reason) ||
              (reason === prefilled && !before?.dirtyReasons.includes(reason)))
        ),
        patientId: patient?.id || appointment.patientId,
        patientName: patient?.fullName || appointment.patientName,
        doctorId: appointment.doctorId || null,
        updatedAt: new Date().toISOString(),
      });
      if (edited && isUuid && readyAppointmentId === appointment.id) {
        opdFormSync.edited(formKey(scopeKey, edited));
      }
    },
    [
      scopeKey,
      isUuid,
      readyAppointmentId,
      appointment.id,
      appointment.patientId,
      appointment.patientName,
      appointment.doctorId,
      patient?.id,
      patient?.fullName,
    ]
  );

  const openOrSwitchPage = (reason: OpdWorkupReason) => {
    onShowForm?.();
    const nextAddedPages = addedPages.includes(reason)
      ? addedPages
      : [...addedPages, reason];

    let nextWorkups = workupsByReason;
    let nextDirtyReasons = dirtyReasons;

    if (statusByReason[reason] !== "FINALIZED") {
      const fromSources = prefillWorkupFromSources(
        reason,
        workupsByReason[reason],
        workupsByReason
      );
      const fromAppointment = prefillWorkupFromAppointmentAndPatient(
        reason,
        fromSources.nextData,
        appointment,
        patient
      );
      if (fromSources.changed || fromAppointment.changed) {
        nextWorkups = { ...workupsByReason, [reason]: fromAppointment.nextData };
        nextDirtyReasons = dirtyReasons.includes(reason)
          ? dirtyReasons
          : [...dirtyReasons, reason];
        setWorkupsByReason(nextWorkups);
        setDirtyReasons(nextDirtyReasons);
        if (fromSources.changed) {
          toast.info(`Auto-filled shared fields into ${OPD_WORKUP_META[reason].shortLabel}`);
        }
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
      prefilled: reason,
    });
  };

  const handleSelectReason = (reason: OpdWorkupReason) => {
    openOrSwitchPage(reason);
  };

  const handleAddPage = (reason: OpdWorkupReason) => {
    openOrSwitchPage(reason);
  };

  const handleRemovePage = async (reason: OpdWorkupReason) => {
    if (addedPages.length <= 1 || statusByReason[reason] === "FINALIZED") return;
    const label = OPD_WORKUP_META[reason].shortLabel;
    const hasEntries = dirtyReasons.includes(reason) || savedReasons.includes(reason);
    if (hasEntries && !window.confirm(`Remove "${label}" and everything entered on it?`)) return;

    const key = formKey(scopeKey, reason);
    await opdFormSync.forget(key);
    const savedId = readServerForm(key)?.id;
    if (savedId) {
      const res = await fetch(`/api/crm/opd/consultations/${savedId}`, { method: "DELETE" }).catch(
        () => null
      );
      if (!res?.ok && res?.status !== 404) {
        const data = await res?.json().catch(() => null);
        setFeedback({ type: "error", message: data?.error || `${label} could not be removed.` });
        return;
      }
    }
    forgetServerForm(key);
    setSavedReasons((prev) => prev.filter((r) => r !== reason));
    setConsultationIdsByReason((prev) => ({ ...prev, [reason]: undefined }));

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
      edited: selectedReason,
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
    workupReadyAppointmentId: readyAppointmentId,
    workupLoadProblem: loadProblem,
    activeWorkupReason: selectedReason,
    availableWorkupReasons: [...OPD_WORKUP_REASONS],
    activeWorkupStatus: statusByReason[selectedReason] || "DRAFT",
    dirtyWorkups: dirtyReasons,
    filledFieldKeys: activeFilledFieldKeys,
    onSwitchOrAddWorkup: (reason) => {
      if (!OPD_WORKUP_REASONS.includes(reason)) return false;
      onShowForm?.();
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
        prefilled: reason,
      });
      return true;
    },
    ...(onOpenPrescriptionModal ? { onOpenPrescription: () => handleOpenPrescription() } : {}),
    onSaveWorkup: async () => {
      const curReason = selectedReasonRef.current;
      if (
        statusByReasonRef.current[curReason] === "FINALIZED" &&
        !unlockedFinalizedRef.current[`${appointment.id}::${curReason}`]
      ) {
        return {
          ok: false,
          error: "This form is finalized. Click Edit Finalized to unlock and save changes.",
        };
      }
      const savedId = await handleSave();
      return savedId
        ? { ok: true, label: "Saved OPD form" }
        : { ok: false, error: "The form was not saved. See the message on the form." };
    },
    getFormValues: () => summarizeWorkupValues(workupsRef.current[selectedReasonRef.current]),
    onPatchWorkup: (patch, workupReason, summary, overwrite, clear) => {
      const targetReason: OpdWorkupReason =
        workupReason && OPD_WORKUP_REASONS.includes(workupReason)
          ? workupReason
          : selectedReasonRef.current;
      const formLabel = OPD_WORKUP_META[targetReason].shortLabel;
      if (
        statusByReasonRef.current[targetReason] === "FINALIZED" &&
        !unlockedFinalizedRef.current[`${appointment.id}::${targetReason}`]
      ) {
        return {
          ok: false,
          error: `${formLabel} is finalized. Click Edit Finalized to amend it, or add a new form tab.`,
        };
      }

      const onset =
        targetReason === "MYOPIA_CASE_SHEET"
          ? workOutOnsetAge(patch, patient?.age || appointment?.patientAge)
          : { patch, note: "" };
      const { patch: cleanPatch, unplaced } = normalizeWorkupPatch(targetReason, onset.patch);
      const unplacedNote =
        unplaced.length > 0
          ? `Not filled, please enter by hand: ${unplaced
              .slice(0, 4)
              .map((u) => `${describeFieldPath(u.path)} "${u.value.slice(0, 60)}"`)
              .join(", ")}${unplaced.length > 4 ? ` and ${unplaced.length - 4} more` : ""}.`
          : "";
      const removal = clear?.length
        ? clearWorkupFields({
            reason: targetReason,
            current: workupsRef.current[targetReason],
            defaults: createEmptyWorkupData(targetReason),
            paths: clear,
          })
        : null;
      const hasPatch = Object.keys(cleanPatch).length > 0;
      const removalNote = removal?.unknown.length
        ? `Not found on the form, so not cleared: ${removal.unknown.map(describeFieldPath).join(", ")}.`
        : "";
      if (!hasPatch && !removal?.cleared.length) {
        return {
          ok: false,
          error:
            [unplacedNote, removalNote].filter(Boolean).join(" ") ||
            `No fields matched the ${formLabel} form.`,
        };
      }

      const before = {
        workup: workupsRef.current[targetReason],
        addedPages: addedPagesRef.current,
        selectedReason: selectedReasonRef.current,
        dirtyReasons: dirtyReasonsRef.current,
      };

      const commit = (
        nextAddedPages: OpdWorkupReason[],
        nextSelectedReason: OpdWorkupReason,
        nextWorkup: AnyOpdWorkupData,
        nextDirtyReasons: OpdWorkupReason[]
      ) => {
        onShowForm?.();
        const nextWorkups = { ...workupsRef.current, [targetReason]: nextWorkup };
        addedPagesRef.current = nextAddedPages;
        selectedReasonRef.current = nextSelectedReason;
        workupsRef.current = nextWorkups;
        dirtyReasonsRef.current = nextDirtyReasons;
        setAddedPages(nextAddedPages);
        setSelectedReason(nextSelectedReason);
        setWorkupsByReason(nextWorkups);
        setDirtyReasons(nextDirtyReasons);
        setFeedback(null);
        persistSnapshot({
          nextAddedPages,
          nextSelectedReason,
          nextWorkups,
          nextDirtyReasons,
          edited: targetReason,
        });
      };

      const apply = (patchToApply: Record<string, unknown>, force: boolean) => {
        const merged = mergeWorkupPatch({
          reason: targetReason,
          current: workupsRef.current[targetReason],
          defaults: createEmptyWorkupData(targetReason),
          patch: patchToApply,
          overwrite: force,
        });
        if (merged.appliedPaths.length > 0) {
          commit(
            Array.from(new Set([...addedPagesRef.current, targetReason])),
            targetReason,
            merged.next,
            Array.from(new Set([...dirtyReasonsRef.current, targetReason]))
          );
          addHighlights(targetReason, merged.appliedPaths);
        }
        return merged;
      };

      // The message with the button can outlive this patient on the screen.
      const patientAtStart = openAppointmentIdRef.current;
      const ifStillOpen = (change: () => void) => () => {
        if (openAppointmentIdRef.current === patientAtStart) change();
        else toast.warning(`Nothing was changed. That ${formLabel} belongs to another patient, so open that patient first.`);
      };

      const showUndo = () =>
        toast.info(`Eva updated ${formLabel}`, {
          action: {
            label: "Undo",
            onClick: ifStillOpen(() =>
              commit(
                before.addedPages,
                before.selectedReason,
                before.workup,
                // The filled values may be saved already, so taking them back has to be saved too.
                Array.from(new Set([...before.dirtyReasons, targetReason]))
              )
            ),
          },
        });

      if (removal && removal.cleared.length > 0) {
        commit(
          Array.from(new Set([...addedPagesRef.current, targetReason])),
          targetReason,
          removal.next,
          Array.from(new Set([...dirtyReasonsRef.current, targetReason]))
        );
      }
      const { appliedPaths, conflicts, conflictPatch } = apply(cleanPatch, overwrite === true);
      const changed = appliedPaths.length > 0 || Boolean(removal?.cleared.length);
      if (changed) showUndo();

      let conflictNote = "";
      if (conflicts.length > 0) {
        const preview = conflicts
          .slice(0, 3)
          .map((c) => `${describeFieldPath(c.path)}: "${c.existingValue}" → "${c.proposedValue}"`)
          .join("; ");
        conflictNote = `Kept ${conflicts.length} value(s) already on the form (${preview}). Tap Overwrite to replace them.`;
        toast.warning(conflictNote, {
          duration: 15000,
          action: {
            label: `Overwrite (${conflicts.length})`,
            onClick: ifStillOpen(() => {
              apply(conflictPatch, true);
              showUndo();
            }),
          },
        });
      }

      const hiddenNote =
        targetReason === "REFRACTION" ? describeHiddenRefractionFields(appliedPaths) : "";
      const error = [conflictNote, unplacedNote, removalNote, hiddenNote].filter(Boolean).join(" ");
      return {
        ok: changed,
        ...(onset.note ? { label: [summary?.replace(/[.\s]+$/, ""), onset.note].filter(Boolean).join(". ") } : {}),
        ...(error ? { error } : {}),
      };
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

    // Read the live refs: Eva AI can fill a form and save it before the next render.
    const addedPages = addedPagesRef.current;
    const selectedReason = selectedReasonRef.current;
    const workupsByReason = workupsRef.current;
    const dirtyReasons = dirtyReasonsRef.current;

    const candidateSet = new Set<OpdWorkupReason>();
    const statusByReason = statusByReasonRef.current;
    const unlocked = unlockedFinalizedRef.current;
    for (const reason of dirtyReasons) {
      if (statusByReason[reason] !== "FINALIZED" || unlocked[`${appointment.id}::${reason}`]) {
        candidateSet.add(reason);
      }
    }
    if (
      statusByReason[selectedReason] !== "FINALIZED" ||
      unlocked[`${appointment.id}::${selectedReason}`]
    ) {
      candidateSet.add(selectedReason);
    }

    const reasonsToSave = Array.from(candidateSet);
    if (reasonsToSave.length === 0) {
      return consultationIdsByReason[selectedReason] || null;
    }

    setIsSaving(true);
    setFeedback(null);
    // The save reads the browser copy, which a form without edits does not have yet.
    persistSnapshot({
      nextAddedPages: addedPages,
      nextSelectedReason: selectedReason,
      nextWorkups: workupsByReason,
      nextDirtyReasons: dirtyReasons,
    });
    const results = await Promise.all(
      reasonsToSave.map((reason) =>
        opdFormSync.saveNow(formKey(scopeKey, reason), { force: true })
      )
    );
    setIsSaving(false);

    const labelOf = (reason: OpdWorkupReason) => OPD_WORKUP_META[reason].shortLabel;
    const failed = reasonsToSave.find((_, index) => !results[index]);
    if (failed) {
      const { status, message } = opdFormSync.status(formKey(scopeKey, failed));
      setFeedback({
        type: "error",
        message:
          status === "offline"
            ? "No connection. What you typed is kept here and saved when the connection is back."
            : message || `${labelOf(failed)} was finalized on another computer.`,
      });
      return null;
    }
    const amendedReasons = reasonsToSave.filter(
      (reason) =>
        statusByReason[reason] === "FINALIZED" && unlocked[`${appointment.id}::${reason}`]
    );
    if (amendedReasons.length > 0) {
      setUnlockedFinalizedKeys((prev) => {
        const next = { ...prev };
        for (const r of amendedReasons) delete next[`${appointment.id}::${r}`];
        return next;
      });
    }
    setFeedback({
      type: "success",
      message:
        amendedReasons.length > 0
          ? `${reasonsToSave.map(labelOf).join(" & ")} updated and saved to patient record.`
          : `${reasonsToSave.map(labelOf).join(" & ")} saved to patient record.`,
    });
    if (mentionedStaff.length > 0) {
      void sendStaffHandoffNotifications();
    }
    return readServerForm(formKey(scopeKey, selectedReason))?.id || null;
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
    if (!targetId || dirtyReasonsRef.current.length > 0) {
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
      announceFormsChanged();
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
  const isEditingFinalized = activeStatus === "FINALIZED" && isReasonUnlocked(selectedReason);
  const isReadOnly = activeStatus === "FINALIZED" && !isEditingFinalized;
  const handleUnlockFinalized = () => {
    if (!canEditFinalized) return;
    setUnlockedFinalizedKeys((prev) => ({ ...prev, [unlockedKey(selectedReason)]: true }));
    setFeedback(null);
  };
  const handleCancelFinalizedEdit = () => {
    const serverCopy = readServerForm(formKey(scopeKey, selectedReason));
    if (serverCopy?.data) {
      setWorkupsByReason((prev) => ({
        ...prev,
        [selectedReason]: serverCopy.data as AnyOpdWorkupData,
      }));
    }
    setDirtyReasons((prev) => prev.filter((r) => r !== selectedReason));
    setUnlockedFinalizedKeys((prev) => {
      const next = { ...prev };
      delete next[unlockedKey(selectedReason)];
      return next;
    });
    setFeedback(null);
  };
  const isActiveDirty = dirtyReasons.includes(selectedReason);
  const activeConsultationId = consultationIdsByReason[selectedReason] || null;
  const hasAnyDirty = dirtyReasons.length > 0;
  const syncStates = dirtyReasons.map((reason) => syncByReason[reason]);
  const syncStatuses = syncStates.map((state) => state?.status);
  const saveProblem = syncStates.find((state) => state?.status === "refused")?.message;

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
      {/* 1. Upper OPD Toolbar: Quick Bills + Add Medical Page (+) + Added Pages Switcher */}
      <OpdReasonSelector
        selectedReason={selectedReason}
        addedPages={addedPages}
        onSelectReason={handleSelectReason}
        onAddPage={handleAddPage}
        onRemovePage={(reason) => void handleRemovePage(reason)}
        savedReasons={savedReasons}
        dirtyReasons={dirtyReasons}
        statusByReason={statusByReason}
        appointmentTypeName={appointmentTypeName}
        onOpenPrescriptionModal={onOpenPrescriptionModal ? handleOpenPrescription : undefined}
        onOpenBillingModal={onOpenBillingModal}
        rxCount={rxCount}
        billCount={billCount}
        openTab={openTab}
      />

      {/* 2. Scrollable Active Workup Form Canvas (Enter moves to next field across all forms) */}
      <div
        hidden={Boolean(openTab)}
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
            {loadProblem ? (
              <p
                role="alert"
                className="mb-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
              >
                {loadProblem}
              </p>
            ) : null}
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
            <AlsoRecordedFields
              key={`${appointment.id}:${selectedReason}`}
              reason={selectedReason}
              data={workupsByReason[selectedReason]}
              onChange={updateCurrentWorkup}
              readOnly={isReadOnly}
            />
          </OpdAiHighlightProvider>
        )}
      </div>

      {/* 2. Clean Sticky Bottom Action Bar (status + @tag handoff + actions) */}
      <div
        className={cn(
          "bg-white border border-slate-300/85 rounded-xl px-3 py-2 shadow-xs ring-1 ring-slate-900/[0.03] flex flex-wrap items-center justify-between gap-2 shrink-0",
          openTab && "hidden"
        )}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {isEditingFinalized ? (
            <Badge className="bg-amber-50 text-amber-800 border border-amber-300 text-[11px] gap-1 shrink-0">
              <Pencil className="h-3 w-3" />
              Editing Finalized
            </Badge>
          ) : isReadOnly ? (
            <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] gap-1 shrink-0">
              <Lock className="h-3 w-3" />
              Finalized
            </Badge>
          ) : saveProblem ? (
            <Badge
              role="alert"
              title={saveProblem}
              className="bg-rose-50 text-rose-700 border border-rose-200 text-[11px] max-w-[320px] truncate"
            >
              Not saved: {saveProblem}
            </Badge>
          ) : isActiveDirty || hasAnyDirty ? (
            <Badge
              role="status"
              className="bg-amber-50 text-amber-700 border border-amber-200 text-[11px] shrink-0"
            >
              {syncStatuses.includes("offline")
                ? "No connection. Kept here, saves when it is back"
                : syncStatuses.includes("saving")
                  ? "Saving…"
                  : "Not saved yet"}
            </Badge>
          ) : activeConsultationId ? (
            <Badge
              role="status"
              className="bg-blue-50 text-blue-700 border border-blue-200 text-[11px] shrink-0"
            >
              Draft saved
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

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {onOpenPrescriptionModal && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleOpenPrescription()}
              className="h-8 px-2.5 text-xs font-semibold gap-1.5 border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100 hover:border-indigo-300 cursor-pointer"
              title="Open Prescription (Rx)"
            >
              <Pill className="h-3.5 w-3.5 shrink-0" />
              <span>Rx</span>
              {rxCount > 0 && (
                <span className="rounded-full bg-indigo-600 px-1.5 text-[10px] font-bold text-white leading-4">
                  {rxCount}
                </span>
              )}
            </Button>
          )}
          {onOpenBillingModal && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenBillingModal()}
              className="h-8 px-2.5 text-xs font-semibold gap-1.5 border-emerald-200 bg-emerald-50/70 text-emerald-700 hover:bg-emerald-100 hover:border-emerald-300 cursor-pointer"
              title="Open Billing / Invoice"
            >
              <Receipt className="h-3.5 w-3.5 shrink-0" />
              <span>Bill</span>
              {billCount > 0 && (
                <span className="rounded-full bg-emerald-600 px-1.5 text-[10px] font-bold text-white leading-4">
                  {billCount}
                </span>
              )}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenPrintModal(selectedReason)}
            className="h-8 px-2.5 text-xs font-medium gap-1.5 border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
            title="Select sections & print OPD form"
          >
            <Printer className="h-3.5 w-3.5 text-slate-600 shrink-0" />
            <span className="hidden md:inline">Print</span>
          </Button>
          <Button
            asChild
            type="button"
            variant="outline"
            size="sm"
            className="h-8 px-2.5 text-xs font-medium gap-1.5 border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            <Link href={`/patients/${appointment.patientId}`} title="Open full patient profile">
              <User className="h-3.5 w-3.5 text-blue-600 shrink-0" />
              <span className="hidden xl:inline">Profile</span>
            </Link>
          </Button>

          {(canEditFinalized || !isReadOnly) && (
            <div className="hidden sm:block h-5 w-px bg-slate-200 mx-0.5 shrink-0" />
          )}

          {isReadOnly && canEditFinalized && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleUnlockFinalized}
              className="h-8 px-3 text-xs font-semibold gap-1.5 border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 hover:border-amber-400 shadow-2xs cursor-pointer"
              title="Unlock this finalized form to make an audited clinical amendment"
            >
              <Pencil className="h-3.5 w-3.5 shrink-0" />
              <span>Edit Finalized</span>
            </Button>
          )}
          {isEditingFinalized && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCancelFinalizedEdit}
                disabled={isSaving}
                className="h-8 px-2.5 text-xs font-medium gap-1 border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                <X className="h-3.5 w-3.5 shrink-0" />
                <span>Cancel</span>
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleSave}
                disabled={isSaving}
                className="h-8 px-3 text-xs font-semibold gap-1.5 bg-amber-600 hover:bg-amber-700 text-white shadow-xs cursor-pointer"
              >
                {isSaving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                ) : (
                  <Save className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>Save Changes</span>
              </Button>
            </>
          )}
          {!isReadOnly && !isEditingFinalized && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleSave}
                disabled={isSaving || isFinalizing}
                className="h-8 px-2.5 text-xs font-semibold gap-1.5 border-blue-200 text-blue-700 hover:bg-blue-50 cursor-pointer"
              >
                {isSaving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                ) : (
                  <Save className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>
                  {dirtyReasons.length > 1
                    ? `Save All (${dirtyReasons.length})`
                    : "Save Draft"}
                </span>
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleFinalize}
                disabled={isSaving || isFinalizing}
                className="h-8 px-3 text-xs font-semibold gap-1.5 bg-blue-600 hover:bg-blue-700 text-white shadow-xs cursor-pointer"
              >
                {isFinalizing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>Finalize &amp; Complete</span>
              </Button>
            </>
          )}
        </div>
      </div>

      {children}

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
                {onOpenPrintRx && (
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
