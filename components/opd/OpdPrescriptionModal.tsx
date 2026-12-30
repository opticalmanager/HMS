"use client";

import * as React from "react";
import { findAllergyConflicts } from "@/lib/allergies";
import { mergeDictatedList, stated } from "@/lib/eva/rx-draft";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  CheckCircle2,
  Loader2,
  Pill,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  Trash2,
  X,
  Activity,
  Sparkles,
} from "lucide-react";
import { handleEnterNavigation } from "@/utils/form-navigation";
import {
  buildWorkupScopeKey,
  clearCachedRxDraft,
  readCachedRxDraft,
  writeCachedRxDraft,
  type CachedRxDraftItem,
  type CachedRxDraftTherapy,
} from "@/utils/opd-workup-cache";
import type { Appointment, Patient, PrescriptionItem } from "@/types/hms";
import { StaffMentionInput, type StaffMentionOption } from "@/components/notifications/StaffMentionInput";
import { dispatchStaffMentions } from "@/lib/notifications/dispatch-client";
import { toast } from "sonner";

export interface SavedRxRecord {
  id: string;
  appointmentId?: string | null;
  status: "DRAFT" | "APPROVED";
  chiefComplaint?: string | null;
  diagnosis?: string | null;
  itemsJson: Array<{
    brandName: string;
    genericName?: string | null;
    dosage: string;
    frequency: string;
    durationDays: number;
    instructions?: string;
  }>;
  createdAt: string;
}

interface CatalogMedicineOption {
  id: string;
  brandName: string;
  genericName?: string | null;
  strength?: string | null;
  defaultFrequency?: string | null;
  defaultDurationDays?: number | null;
  instructions?: string | null;
}

export interface EvaRxPrefillSeed {
  nonce: string;
  chiefComplaint?: string;
  diagnosis?: string;
  symptoms?: string[];
  clinicalAdvice?: string;
  followUpDays?: string;
  followUpInstructions?: string;
  remarks?: string;
  medicines?: Array<{
    brandName: string;
    dosage?: string;
    frequency?: string;
    durationDays?: number;
    instructions?: string;
  }>;
  therapies?: Array<{
    therapyName: string;
    frequency?: string;
    duration?: string;
    instructions?: string;
  }>;
  removeMedicines?: string[];
  removeTherapies?: string[];
  removeSymptoms?: string[];
}

/** Adds, changes and removes only what was dictated. */
function applyRxSeed(
  seed: EvaRxPrefillSeed,
  current: {
    symptoms: string[];
    items: CachedRxDraftItem[];
    therapies: CachedRxDraftTherapy[];
  }
) {
  const now = Date.now();
  const dropped = new Set((seed.removeSymptoms ?? []).map((s) => s.toLowerCase()));
  return {
    symptoms: Array.from(
      new Set([
        ...current.symptoms.filter((s) => !dropped.has(s.toLowerCase())),
        ...(seed.symptoms ?? []),
      ])
    ),
    medicines: mergeDictatedList({
      existing: current.items,
      spoken: seed.medicines,
      remove: seed.removeMedicines,
      nameOf: (item) => item.spokenName,
      spokenNameOf: (m) => m.brandName,
      update: (item, { dosage, frequency, durationDays, instructions }) => ({
        ...item,
        ...stated({ dosage, frequency, durationDays, instructions }),
      }),
      create: (m, idx): CachedRxDraftItem => ({
        id: `eva-med-${now}-${idx}`,
        spokenName: m.brandName,
        dosage: m.dosage || "",
        frequency: m.frequency || "",
        // 0 means the doctor did not say it. It is shown as missing and must be entered.
        durationDays: m.durationDays || 0,
        instructions: m.instructions || "",
      }),
    }),
    therapies: mergeDictatedList({
      existing: current.therapies,
      spoken: seed.therapies,
      remove: seed.removeTherapies,
      nameOf: (item) => item.therapyName,
      spokenNameOf: (t) => t.therapyName,
      update: (item, { frequency, duration, instructions }) => ({
        ...item,
        ...stated({ frequency, duration, instructions }),
      }),
      create: (t, idx): CachedRxDraftTherapy => ({
        id: `eva-th-${now}-${idx}`,
        therapyName: t.therapyName,
        frequency: t.frequency || "",
        duration: t.duration || "",
        instructions: t.instructions || "",
      }),
    }),
  };
}

interface OpdPrescriptionModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appointment: Appointment | null;
  patient: Patient | null;
  /** Allergies on the patient's record. Null while they are not loaded. */
  allergies?: string[] | null;
  allergyProblem?: string | null;
  initialChiefComplaint?: string;
  initialDiagnosis?: string;
  aiSeed?: EvaRxPrefillSeed | null;
  onAiSeedConsumed?: () => void;
  onSavedPrescription?: (items: PrescriptionItem[], diagnosis: string) => void;
  onOpenPrintRx?: (items: PrescriptionItem[], diagnosis: string) => void;
}

const MISSING_RX_FIELD = "border-amber-400 bg-amber-50";

const FREQ_PRESETS = ["1-0-1", "1-1-1", "0-0-1", "1-0-0", "OD", "BD", "TDS", "HS", "SOS"];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function OpdPrescriptionModal({
  open,
  onOpenChange,
  appointment,
  patient,
  allergies = null,
  allergyProblem = null,
  initialChiefComplaint = "",
  initialDiagnosis = "",
  aiSeed = null,
  onAiSeedConsumed,
  onSavedPrescription,
  onOpenPrintRx,
}: OpdPrescriptionModalProps) {
  const [chiefComplaint, setChiefComplaint] = React.useState("");
  const [symptoms, setSymptoms] = React.useState<string[]>([]);
  const [symptomDraft, setSymptomDraft] = React.useState("");
  const [diagnosis, setDiagnosis] = React.useState("");
  const [followUpDays, setFollowUpDays] = React.useState("7");
  const [followUpInstructions, setFollowUpInstructions] = React.useState("");
  const [clinicalAdvice, setClinicalAdvice] = React.useState("");
  const [items, setItems] = React.useState<CachedRxDraftItem[]>([]);
  const [therapies, setTherapies] = React.useState<CachedRxDraftTherapy[]>([]);
  const [therapyNameInput, setTherapyNameInput] = React.useState("");
  const [therapyFreqInput, setTherapyFreqInput] = React.useState("Daily");
  const [therapyDurationInput, setTherapyDurationInput] = React.useState("2 weeks");
  const [therapyInstrInput, setTherapyInstrInput] = React.useState("");
  const [rxRemarks, setRxRemarks] = React.useState("");
  const [mentionedStaff, setMentionedStaff] = React.useState<StaffMentionOption[]>([]);

  // Composer line-item state
  const [medQuery, setMedQuery] = React.useState("");
  const [pickedMedicine, setPickedMedicine] = React.useState<CatalogMedicineOption | null>(null);
  const [dosage, setDosage] = React.useState("1 tab / 1 drop");
  const [frequency, setFrequency] = React.useState("1-0-1");
  const [durationDays, setDurationDays] = React.useState("5");
  const [instructions, setInstructions] = React.useState("After food");

  const [catalogSuggestions, setCatalogSuggestions] = React.useState<CatalogMedicineOption[]>([]);
  const [searchingCatalog, setSearchingCatalog] = React.useState(false);

  const [savedRxList, setSavedRxList] = React.useState<SavedRxRecord[]>([]);
  const [loadingSaved, setLoadingSaved] = React.useState(false);
  const [isSaving, setIsSaving] = React.useState(false);
  const [approvingId, setApprovingId] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const scopeKey = appointment
    ? buildWorkupScopeKey(appointment.organizationId, appointment.id)
    : "";

  const isHydratingRef = React.useRef(false);
  // The draft that is loaded in the form. Loading replaces every field, so a dictated
  // prescription may only be added after it.
  const [hydratedKey, setHydratedKey] = React.useState<string | null>(null);
  const appliedSeedNonceRef = React.useRef<string | null>(null);
  const aiSeedRef = React.useRef<EvaRxPrefillSeed | null>(aiSeed);
  const onAiSeedConsumedRef = React.useRef(onAiSeedConsumed);
  React.useEffect(() => {
    aiSeedRef.current = aiSeed;
    onAiSeedConsumedRef.current = onAiSeedConsumed;
  }, [aiSeed, onAiSeedConsumed]);

  // Hydrate per-patient draft Rx and DB prescription history when opened or patient changes
  React.useEffect(() => {
    if (!open || !appointment) return;
    let active = true;

    const hydrate = async () => {
      isHydratingRef.current = true;
      await Promise.resolve();
      if (!active) return;

      setFeedback(null);
      setRxRemarks("");
      setMentionedStaff([]);
      const cached = readCachedRxDraft(scopeKey);
      if (cached) {
        setChiefComplaint(cached.chiefComplaint || initialChiefComplaint || "");
        setSymptoms(Array.isArray(cached.symptoms) ? cached.symptoms : []);
        setDiagnosis(cached.diagnosis || initialDiagnosis || "");
        setFollowUpDays(cached.followUpDays || "7");
        setFollowUpInstructions(cached.followUpInstructions || "");
        setClinicalAdvice(cached.clinicalAdvice || "");
        setItems(Array.isArray(cached.items) ? cached.items : []);
        setTherapies(Array.isArray(cached.therapies) ? cached.therapies : []);
      } else {
        setChiefComplaint(initialChiefComplaint || appointment.chiefComplaints || "");
        setSymptoms([]);
        setDiagnosis(initialDiagnosis || appointment.diagnosisSummary || "");
        setFollowUpDays("7");
        setFollowUpInstructions("");
        setClinicalAdvice("");
        setItems([]);
        setTherapies([]);
      }
      isHydratingRef.current = false;
      setHydratedKey(scopeKey);

      const patId = patient?.id || appointment.patientId;
      if (!patId || !UUID_RE.test(patId)) {
        setSavedRxList([]);
        return;
      }

      setLoadingSaved(true);
      try {
        const res = await fetch(
          `/api/crm/prescriptions?patientId=${encodeURIComponent(patId)}&limit=15`
        );
        const data = await res.json().catch(() => ({}));
        if (!active) return;
        if (data.success && Array.isArray(data.prescriptions)) {
          setSavedRxList(data.prescriptions);
        }
      } catch {
        // Ignore load failure
      } finally {
        if (active) setLoadingSaved(false);
      }
    };

    void hydrate();

    return () => {
      active = false;
      setHydratedKey(null);
    };
  }, [open, appointment, patient, scopeKey, initialChiefComplaint, initialDiagnosis]);

  const symptomsRef = React.useRef(symptoms);
  const itemsRef = React.useRef(items);
  const therapiesRef = React.useRef(therapies);
  React.useEffect(() => {
    symptomsRef.current = symptoms;
    itemsRef.current = items;
    therapiesRef.current = therapies;
  }, [symptoms, items, therapies]);

  // Apply Eva AI pre-fill seed deterministically using nonce (no setTimeout race)
  const aiSeedNonce = aiSeed?.nonce ?? null;
  React.useEffect(() => {
    if (!open || !aiSeedNonce || !scopeKey || hydratedKey !== scopeKey) return;
    if (appliedSeedNonceRef.current === aiSeedNonce) return;
    const seed = aiSeedRef.current;
    if (!seed || seed.nonce !== aiSeedNonce) return;
    appliedSeedNonceRef.current = aiSeedNonce;

    if (seed.chiefComplaint) setChiefComplaint(seed.chiefComplaint);
    if (seed.diagnosis) setDiagnosis(seed.diagnosis);
    if (seed.clinicalAdvice) setClinicalAdvice(seed.clinicalAdvice);
    if (seed.followUpDays) setFollowUpDays(seed.followUpDays);
    if (seed.followUpInstructions) setFollowUpInstructions(seed.followUpInstructions);
    if (seed.remarks) setRxRemarks(seed.remarks);
    const { symptoms: allSymptoms, medicines, therapies: allTherapies } = applyRxSeed(seed, {
      symptoms: symptomsRef.current,
      items: itemsRef.current,
      therapies: therapiesRef.current,
    });
    setSymptoms(allSymptoms);
    setItems(medicines.items);
    setTherapies(allTherapies.items);
    const notFound = [...medicines.notFound, ...allTherapies.notFound];
    if (notFound.length > 0) {
      setFeedback({
        type: "error",
        message: `Not on this prescription, so nothing was removed: ${notFound.join(", ")}.`,
      });
    }
    onAiSeedConsumedRef.current?.();
  }, [open, aiSeedNonce, scopeKey, hydratedKey]);

  // Persist unsaved Rx draft automatically per selected patient/appointment
  React.useEffect(() => {
    if (!open || !scopeKey || isHydratingRef.current) return;
    writeCachedRxDraft(scopeKey, {
      chiefComplaint,
      symptoms,
      diagnosis,
      followUpDays,
      followUpInstructions,
      clinicalAdvice,
      items,
      therapies,
      updatedAt: new Date().toISOString(),
    });
  }, [
    open,
    scopeKey,
    chiefComplaint,
    symptoms,
    diagnosis,
    followUpDays,
    followUpInstructions,
    clinicalAdvice,
    items,
    therapies,
  ]);

  // Debounced medicine catalog lookup
  React.useEffect(() => {
    const q = medQuery.trim();
    if (!open || q.length < 2) {
      return;
    }

    const timer = window.setTimeout(() => {
      setSearchingCatalog(true);
      fetch(`/api/crm/catalog/medicines?q=${encodeURIComponent(q)}&limit=8`)
        .then((res) => res.json())
        .then((data) => {
          if (data.success && Array.isArray(data.medicines)) {
            setCatalogSuggestions(data.medicines);
          }
        })
        .catch(() => {})
        .finally(() => setSearchingCatalog(false));
    }, 180);

    return () => window.clearTimeout(timer);
  }, [open, medQuery]);

  const visibleCatalogSuggestions =
    medQuery.trim().length >= 2 ? catalogSuggestions : [];

  const handleSelectCatalogMedicine = (med: CatalogMedicineOption) => {
    setMedQuery(med.brandName);
    setPickedMedicine(med);
    if (med.strength) setDosage(med.strength);
    if (med.defaultFrequency) setFrequency(med.defaultFrequency);
    if (med.defaultDurationDays) setDurationDays(String(med.defaultDurationDays));
    if (med.instructions) setInstructions(med.instructions);
    setCatalogSuggestions([]);
  };

  const handleAddLineItem = () => {
    const cleanName = medQuery.trim();
    if (!cleanName) return;
    const daysNum = Math.max(1, parseInt(durationDays, 10) || 5);
    const nextItem: CachedRxDraftItem = {
      id: `rx-line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      spokenName: cleanName,
      ...(pickedMedicine?.brandName === cleanName && pickedMedicine.genericName
        ? { genericName: pickedMedicine.genericName }
        : {}),
      dosage: dosage.trim() || "As directed",
      frequency: frequency.trim() || "1-0-1",
      durationDays: daysNum,
      instructions: instructions.trim() || "As advised",
    };
    setItems((prev) => [...prev, nextItem]);
    setMedQuery("");
    setCatalogSuggestions([]);
  };

  const handleRemoveLineItem = (id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  const buildPrintItems = (): PrescriptionItem[] =>
    items.map((item, idx) => ({
      id: item.id || `rx-${idx + 1}`,
      medicineName: item.spokenName,
      dosage: item.dosage,
      frequency: item.frequency,
      timing: "after_food",
      durationDays: item.durationDays,
      instructions: item.instructions,
      quantity: item.durationDays,
    }));

  const updateLineItem = (id: string, change: Partial<CachedRxDraftItem>) => {
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, ...change } : item)));
  };

  const handleSavePrescription = async (approveImmediately = false) => {
    if (!appointment) return;
    const incomplete = items.filter((i) => !i.dosage.trim() || !i.frequency.trim() || !i.durationDays);
    if (approveImmediately && incomplete.length > 0) {
      setFeedback({
        type: "error",
        message: `Enter the dosage, frequency and days for ${incomplete
          .map((i) => i.spokenName)
          .join(", ")} before approving.`,
      });
      return;
    }
    if (items.length === 0) {
      setFeedback({ type: "error", message: "Add at least one medicine before saving." });
      return;
    }

    const patId = patient?.id || appointment.patientId;
    const docId = appointment.doctorId;
    const apptId = UUID_RE.test(appointment.id) ? appointment.id : null;

    if (!UUID_RE.test(patId) || !UUID_RE.test(docId)) {
      setFeedback({
        type: "error",
        message: "Patient or practitioner record is not linked to PostgreSQL yet.",
      });
      return;
    }

    setIsSaving(true);
    setFeedback(null);
    try {
      const followUpNum = parseInt(followUpDays, 10);
      const res = await fetch("/api/crm/prescriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          doctorId: docId,
          patientId: patId,
          appointmentId: apptId,
          extraction: {
            transcript: `Manual OPD Rx for ${appointment.patientName || "Patient"}`,
            patientDetails: null,
            chiefComplaint: chiefComplaint.trim() || null,
            symptoms,
            diagnosis: diagnosis.trim() || null,
            medicines: items.map((i) => ({
              spokenName: i.spokenName,
              dosage: i.dosage,
              frequency: i.frequency,
              durationDays: i.durationDays,
              instructions: i.instructions,
              confidence: 1,
            })),
            therapies: therapies.map((t) => ({
              therapyName: t.therapyName,
              frequency: t.frequency,
              duration: t.duration,
              instructions: t.instructions,
              confidence: 1,
            })),
            billableItems: [],
            followUpDays: Number.isFinite(followUpNum) && followUpNum > 0 ? followUpNum : null,
            followUpInstructions: followUpInstructions.trim() || null,
            clinicalAdvice: clinicalAdvice.trim() || null,
            missingInfoWarnings: [],
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !data.prescription) {
        throw new Error(data.error || "Failed to save prescription draft.");
      }

      let finalRecord: SavedRxRecord = data.prescription;

      if (approveImmediately) {
        const approveRes = await fetch(`/api/crm/prescriptions/${finalRecord.id}/approve`, {
          method: "POST",
        });
        const approveData = await approveRes.json().catch(() => ({}));
        if (approveRes.ok && approveData.success && approveData.prescription) {
          finalRecord = approveData.prescription;
        } else {
          setFeedback({
            type: "success",
            message: `Saved as Draft Rx (Approval requires Doctor/Owner sign-off: ${
              approveData.error || "Unauthorized"
            }).`,
          });
        }
      }

      setSavedRxList((prev) => [finalRecord, ...prev]);
      if (mentionedStaff.length > 0) {
        try {
          const { sentCount } = await dispatchStaffMentions({
            recipientUserIds: mentionedStaff.map((s) => s.userId),
            message:
              rxRemarks.trim() ||
              `Prescription saved for ${appointment.patientName || "Patient"}`,
            sourcePage: "OPD Prescription",
            sourcePath: `/opd?patientId=${patId}&appointmentId=${appointment.id}`,
            patientId: patId,
            patientName: appointment.patientName ?? null,
            patientUhid: appointment.patientUhid ?? null,
            patientPhone: appointment.patientPhone ?? null,
            appointmentId: apptId,
            branchId: appointment.branchId ?? null,
            metadataJson: {
              doctorName: appointment.doctorName ?? null,
              department: "Prescription",
              tokenNumber: appointment.tokenNumber ?? null,
              appointmentDate: appointment.appointmentDate ?? null,
              timeSlot: appointment.timeSlot ?? null,
            },
          });
          if (sentCount > 0) {
            toast.success(`Notified ${sentCount} staff member${sentCount > 1 ? "s" : ""}`);
            setRxRemarks("");
            setMentionedStaff([]);
          }
        } catch {
          // Non-fatal
        }
      }
      const printList = buildPrintItems();
      onSavedPrescription?.(printList, diagnosis.trim());
      clearCachedRxDraft(scopeKey);
      setItems([]);
      if (finalRecord.status === "APPROVED" || !approveImmediately) {
        setFeedback({
          type: "success",
          message:
            finalRecord.status === "APPROVED"
              ? "Prescription approved. Use Send via WhatsApp below if you want to notify the patient."
              : "Draft prescription saved to patient record.",
        });
      }
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to save prescription.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleApproveSaved = async (rxId: string) => {
    setApprovingId(rxId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/crm/prescriptions/${rxId}/approve`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Approval failed");
      }
      setSavedRxList((prev) =>
        prev.map((rx) => (rx.id === rxId ? { ...rx, status: "APPROVED" } : rx))
      );
      setFeedback({ type: "success", message: "Prescription approved." });
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Could not approve prescription.",
      });
    } finally {
      setApprovingId(null);
    }
  };

  if (!appointment) return null;

  const allergyWarnings = [
    ...items.map((item) => ({
      name: item.spokenName,
      names: [item.spokenName, item.genericName],
    })),
    // Saving fills in the generic name, which can reveal a conflict that a brand name hides.
    ...savedRxList
      .filter((rx) => rx.status === "DRAFT")
      .flatMap((rx) => rx.itemsJson)
      .map((item) => ({ name: item.brandName, names: [item.brandName, item.genericName] })),
    ...(medQuery.trim().length >= 3
      ? [
          {
            name: medQuery.trim(),
            names: [
              medQuery,
              pickedMedicine?.brandName === medQuery.trim() ? pickedMedicine.genericName : null,
            ],
          },
        ]
      : []),
  ].flatMap(({ name, names }) =>
    findAllergyConflicts(allergies, names).map(
      (allergen) => `${name} may conflict with the patient's ${allergen} allergy.`
    )
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[92vh] flex flex-col p-0 overflow-hidden sm:rounded-2xl">
        <DialogHeader className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/80 shrink-0">
          <div className="flex items-center justify-between gap-2 pr-6">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-lg bg-indigo-50 text-indigo-600 border border-indigo-200 flex items-center justify-center">
                <Pill className="h-4 w-4" />
              </div>
              <div>
                <DialogTitle className="text-sm font-bold text-slate-900">
                  OPD Prescription (Rx) Composer
                </DialogTitle>
                <p className="text-[11px] text-slate-500">
                  {appointment.patientName} • {appointment.patientUhid || "Walk-In"} •{" "}
                  {appointment.doctorName}
                </p>
              </div>
            </div>
            <Badge variant="outline" className="font-mono text-[11px] bg-white">
              Token #{appointment.tokenNumber}
            </Badge>
          </div>
        </DialogHeader>

        {(allergyWarnings.length > 0 || allergyProblem) && (
          <div
            role="alert"
            className="px-5 py-2 border-b border-rose-300 bg-rose-50 text-xs font-semibold text-rose-800 space-y-0.5 shrink-0"
          >
            {Array.from(new Set(allergyWarnings)).map((warning) => (
              <p key={warning}>Allergy alert: {warning}</p>
            ))}
            {allergyProblem && <p>{allergyProblem}</p>}
          </div>
        )}

        <div
          onKeyDown={handleEnterNavigation}
          className="flex-1 overflow-y-auto p-5 space-y-4 text-xs"
        >
          {/* Clinical Context Summary Inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Chief Complaint
              </label>
              <Input
                value={chiefComplaint}
                onChange={(e) => setChiefComplaint(e.target.value)}
                placeholder="e.g. Blurring distance vision"
                className="h-8 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Provisional / Clinical Diagnosis
              </label>
              <Input
                value={diagnosis}
                onChange={(e) => setDiagnosis(e.target.value)}
                placeholder="e.g. Progressive Myopia / Dry Eye"
                className="h-8 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Follow-Up (Days)
              </label>
              <Input
                type="number"
                min={1}
                max={365}
                value={followUpDays}
                onChange={(e) => setFollowUpDays(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
          </div>

          {/* Multiple Symptoms Builder */}
          <div className="p-3 rounded-xl bg-slate-50/70 border border-slate-200 space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Activity className="h-3.5 w-3.5 text-blue-600" />
                Patient Symptoms ({symptoms.length})
              </span>
              <span className="font-normal normal-case text-slate-400">
                Type symptom &amp; press Enter to add multiple
              </span>
            </div>
            <div className="flex gap-1.5">
              <Input
                value={symptomDraft}
                onChange={(e) => setSymptomDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && symptomDraft.trim()) {
                    e.preventDefault();
                    const s = symptomDraft.trim();
                    if (!symptoms.some((x) => x.toLowerCase() === s.toLowerCase())) {
                      setSymptoms((prev) => [...prev, s]);
                    }
                    setSymptomDraft("");
                  }
                }}
                placeholder="e.g. Eye strain, Blurred vision, Photophobia..."
                className="h-8 text-xs bg-white"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const s = symptomDraft.trim();
                  if (s && !symptoms.some((x) => x.toLowerCase() === s.toLowerCase())) {
                    setSymptoms((prev) => [...prev, s]);
                  }
                  setSymptomDraft("");
                }}
                className="h-8 text-xs px-3 bg-white"
              >
                <Plus className="h-3.5 w-3.5 mr-1" />
                Add
              </Button>
            </div>
            {symptoms.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {symptoms.map((sym) => (
                  <span
                    key={sym}
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-800 border border-blue-200"
                  >
                    {sym}
                    <button
                      type="button"
                      onClick={() => setSymptoms((prev) => prev.filter((x) => x !== sym))}
                      className="text-blue-500 hover:text-rose-600 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Medicine Quick-Add Box */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center justify-between">
              <span>Add Medication / Eye Drops</span>
              <span className="font-normal normal-case text-slate-500">
                Draft auto-preserved per selected patient
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <div className="sm:col-span-5 relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
                <Input
                  value={medQuery}
                  onChange={(e) => setMedQuery(e.target.value)}
                  placeholder="Medicine / drop name (e.g. Refresh Tears)..."
                  className="h-8 text-xs pl-8 bg-white"
                />
                {searchingCatalog && (
                  <Loader2 className="h-3.5 w-3.5 text-slate-400 animate-spin absolute right-2.5 top-2.5" />
                )}

                {visibleCatalogSuggestions.length > 0 && (
                  <div className="absolute left-0 right-0 top-full mt-1 z-40 rounded-lg border border-slate-200 bg-white shadow-xl p-1 max-h-48 overflow-y-auto divide-y divide-slate-100">
                    {visibleCatalogSuggestions.map((med) => (
                      <button
                        key={med.id}
                        type="button"
                        onClick={() => handleSelectCatalogMedicine(med)}
                        className="w-full text-left px-2.5 py-1.5 hover:bg-blue-50 rounded text-xs cursor-pointer"
                      >
                        <div className="font-semibold text-slate-900">{med.brandName}</div>
                        <div className="text-[10px] text-slate-500">
                          {[med.genericName, med.strength, med.defaultFrequency]
                            .filter(Boolean)
                            .join(" • ")}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="sm:col-span-3">
                <Input
                  value={dosage}
                  onChange={(e) => setDosage(e.target.value)}
                  placeholder="Dosage (e.g. 1 drop)"
                  className="h-8 text-xs bg-white"
                />
              </div>

              <div className="sm:col-span-2">
                <Input
                  value={frequency}
                  onChange={(e) => setFrequency(e.target.value)}
                  placeholder="Freq (1-0-1)"
                  className="h-8 text-xs bg-white font-mono"
                />
              </div>

              <div className="sm:col-span-2">
                <Input
                  type="number"
                  min={1}
                  max={365}
                  value={durationDays}
                  onChange={(e) => setDurationDays(e.target.value)}
                  placeholder="Days"
                  className="h-8 text-xs bg-white"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[10px] font-semibold text-slate-500 mr-1">Quick Freq:</span>
              {FREQ_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setFrequency(preset)}
                  className={`px-2 py-0.5 rounded text-[10px] font-mono border transition-colors cursor-pointer ${
                    frequency === preset
                      ? "bg-indigo-600 text-white border-indigo-600"
                      : "bg-white text-slate-600 border-slate-200 hover:border-indigo-300"
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <Input
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="Instructions (e.g. Instill 1 drop in both eyes at bedtime)"
                className="h-8 text-xs bg-white flex-1"
              />
              <Button
                type="button"
                size="sm"
                onClick={handleAddLineItem}
                disabled={!medQuery.trim()}
                className="h-8 text-xs bg-indigo-600 hover:bg-indigo-700 gap-1 cursor-pointer shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Medicine
              </Button>
            </div>
          </div>

          {/* Current Draft Rx Table */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="font-bold text-slate-800 text-[11px] uppercase tracking-wider">
                Current Visit Draft Rx ({items.length})
              </span>
              {items.length > 0 && onOpenPrintRx && (
                <button
                  type="button"
                  onClick={() => onOpenPrintRx(buildPrintItems(), diagnosis.trim())}
                  className="text-[11px] font-semibold text-blue-600 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Printer className="h-3 w-3" /> Preview Print Rx
                </button>
              )}
            </div>

            {items.length === 0 ? (
              <div className="p-5 text-center text-slate-400 text-xs">
                No medicines added to this draft yet. Use the form above to add medications.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/70 border-b border-slate-100 text-slate-500 text-[11px]">
                  <tr>
                    <th className="py-2 px-3">Medicine</th>
                    <th className="py-2 px-2">Dosage</th>
                    <th className="py-2 px-2">Frequency</th>
                    <th className="py-2 px-2">Days</th>
                    <th className="py-2 px-3">Instructions</th>
                    <th className="py-2 px-2 w-8"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/50">
                      <td className="py-2 px-3 font-semibold text-slate-900">{item.spokenName}</td>
                      <td className="py-1.5 px-1">
                        <Input
                          value={item.dosage}
                          onChange={(e) => updateLineItem(item.id, { dosage: e.target.value })}
                          placeholder="Not stated"
                          aria-label={`Dosage for ${item.spokenName}`}
                          className={cn("h-7 text-xs", !item.dosage.trim() && MISSING_RX_FIELD)}
                        />
                      </td>
                      <td className="py-1.5 px-1">
                        <Input
                          value={item.frequency}
                          onChange={(e) => updateLineItem(item.id, { frequency: e.target.value })}
                          placeholder="Not stated"
                          aria-label={`Frequency for ${item.spokenName}`}
                          className={cn("h-7 text-xs", !item.frequency.trim() && MISSING_RX_FIELD)}
                        />
                      </td>
                      <td className="py-1.5 px-1 w-20">
                        <Input
                          type="number"
                          min={1}
                          max={365}
                          value={item.durationDays || ""}
                          onChange={(e) =>
                            updateLineItem(item.id, {
                              durationDays: Math.max(0, parseInt(e.target.value, 10) || 0),
                            })
                          }
                          placeholder="Days"
                          aria-label={`Days for ${item.spokenName}`}
                          className={cn("h-7 text-xs", !item.durationDays && MISSING_RX_FIELD)}
                        />
                      </td>
                      <td className="py-1.5 px-1">
                        <Input
                          value={item.instructions}
                          onChange={(e) => updateLineItem(item.id, { instructions: e.target.value })}
                          placeholder="Instructions"
                          aria-label={`Instructions for ${item.spokenName}`}
                          className="h-7 text-xs"
                        />
                      </td>
                      <td className="py-2 px-2 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveLineItem(item.id)}
                          className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                          title="Remove medicine"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Therapies / Exercises / Procedures Box */}
          <div className="p-3.5 rounded-xl bg-indigo-50/40 border border-indigo-200/70 space-y-2.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-900 flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
              <span>Therapies, Exercises &amp; Procedures ({therapies.length})</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <Input
                value={therapyNameInput}
                onChange={(e) => setTherapyNameInput(e.target.value)}
                placeholder="Therapy / exercise (e.g. Vision Therapy, Patching)"
                className="sm:col-span-4 h-8 text-xs bg-white"
              />
              <Input
                value={therapyFreqInput}
                onChange={(e) => setTherapyFreqInput(e.target.value)}
                placeholder="Frequency (e.g. 2 hrs/day)"
                className="sm:col-span-2 h-8 text-xs bg-white"
              />
              <Input
                value={therapyDurationInput}
                onChange={(e) => setTherapyDurationInput(e.target.value)}
                placeholder="Duration (e.g. 4 wks)"
                className="sm:col-span-2 h-8 text-xs bg-white"
              />
              <Input
                value={therapyInstrInput}
                onChange={(e) => setTherapyInstrInput(e.target.value)}
                placeholder="Instructions"
                className="sm:col-span-3 h-8 text-xs bg-white"
              />
              <Button
                type="button"
                onClick={() => {
                  const clean = therapyNameInput.trim();
                  if (!clean) return;
                  setTherapies((prev) => [
                    ...prev,
                    {
                      id: crypto.randomUUID(),
                      therapyName: clean,
                      frequency: therapyFreqInput.trim() || "Daily",
                      duration: therapyDurationInput.trim() || "2 weeks",
                      instructions: therapyInstrInput.trim(),
                    },
                  ]);
                  setTherapyNameInput("");
                  setTherapyInstrInput("");
                }}
                disabled={!therapyNameInput.trim()}
                className="sm:col-span-1 h-8 text-xs bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                <Plus className="h-3.5 w-3.5" />
              </Button>
            </div>
            {therapies.length > 0 && (
              <div className="space-y-1.5">
                {therapies.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-white border border-indigo-100 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-900">{t.therapyName}</span>
                      <span className="text-slate-500 ml-2">
                        {[t.frequency, t.duration, t.instructions].filter(Boolean).join(" • ")}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTherapies((prev) => prev.filter((x) => x.id !== t.id))}
                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Clinical Advice & Follow-Up Instructions */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Clinical Advice / Precautions
              </label>
              <Input
                value={clinicalAdvice}
                onChange={(e) => setClinicalAdvice(e.target.value)}
                placeholder="e.g. Limit screen exposure, wear prescribed glasses..."
                className="h-8 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Follow-Up Instructions / Red Flags
              </label>
              <Input
                value={followUpInstructions}
                onChange={(e) => setFollowUpInstructions(e.target.value)}
                placeholder="e.g. Review with old prescription after 7 days"
                className="h-8 text-xs"
              />
            </div>
          </div>

          {/* Staff Handoff / Rx Remarks (@mention) */}
          <div className="bg-slate-50/70 border border-slate-200 rounded-xl p-3 space-y-1.5">
            <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block">
              Rx Handoff & Remarks <span className="font-normal text-slate-400">(type @ to tag pharmacy / staff)</span>
            </label>
            <StaffMentionInput
              value={rxRemarks}
              onChange={(val, mentions) => {
                setRxRemarks(val);
                setMentionedStaff(mentions);
              }}
              placeholder="e.g. @Pharmacy please dispense lubricating drops & explain dosage..."
              onQuickNotify={async (mentions) => {
                const patId = patient?.id || appointment.patientId;
                const { sentCount } = await dispatchStaffMentions({
                  recipientUserIds: mentions.map((s) => s.userId),
                  message:
                    rxRemarks.trim() ||
                    `Prescription handoff for ${appointment.patientName || "Patient"}`,
                  sourcePage: "OPD Prescription",
                  sourcePath: `/opd?patientId=${patId}&appointmentId=${appointment.id}`,
                  patientId: UUID_RE.test(patId || "") ? patId : null,
                  patientName: appointment.patientName ?? null,
                  patientUhid: appointment.patientUhid ?? null,
                  patientPhone: appointment.patientPhone ?? null,
                  appointmentId: UUID_RE.test(appointment.id || "") ? appointment.id : null,
                  branchId: appointment.branchId ?? null,
                  metadataJson: {
                    doctorName: appointment.doctorName ?? null,
                    department: "Prescription",
                    tokenNumber: appointment.tokenNumber ?? null,
                    appointmentDate: appointment.appointmentDate ?? null,
                    timeSlot: appointment.timeSlot ?? null,
                  },
                });
                if (sentCount > 0) {
                  toast.success(`Notified ${sentCount} staff member${sentCount > 1 ? "s" : ""}`);
                  setRxRemarks("");
                  setMentionedStaff([]);
                }
              }}
              quickNotifyLabel="Notify Staff"
            />
          </div>

          {/* Saved Prescriptions in DB for Selected Patient */}
          {(loadingSaved || savedRxList.length > 0) && (
            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Saved Patient Prescriptions ({savedRxList.length})
              </div>
              {loadingSaved ? (
                <div className="text-xs text-slate-400 flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading saved prescriptions...
                </div>
              ) : (
                <div className="space-y-2">
                  {savedRxList.slice(0, 5).map((rx) => (
                    <div
                      key={rx.id}
                      className="p-2.5 rounded-xl border border-slate-200 bg-white flex items-start justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge
                            variant={rx.status === "APPROVED" ? "success" : "warning"}
                            className="text-[10px]"
                          >
                            {rx.status}
                          </Badge>
                          {rx.diagnosis && (
                            <span className="font-semibold text-slate-800 truncate">
                              Dx: {rx.diagnosis}
                            </span>
                          )}
                          <span className="text-[10px] text-slate-400 font-mono">
                            {new Date(rx.createdAt).toLocaleDateString("en-IN")}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600">
                          {rx.itemsJson
                            .map((i) => `${i.brandName} (${i.frequency}, ${i.durationDays}d)`)
                            .join(" • ")}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {rx.status === "DRAFT" && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={approvingId === rx.id}
                            onClick={() => void handleApproveSaved(rx.id)}
                            className="h-7 text-[11px] border-emerald-200 text-emerald-700 hover:bg-emerald-50 shrink-0 cursor-pointer"
                          >
                            {approvingId === rx.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <ShieldCheck className="h-3 w-3 mr-1" />
                            )}
                            Approve
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            const patId = patient?.id || appointment.patientId;
                            const phone = (patient?.phone || appointment.patientPhone || "").trim();
                            if (!patId || !phone || phone.replace(/\D/g, "").length < 10) {
                              setFeedback({
                                type: "error",
                                message: "Valid 10-digit patient mobile number is required to send WhatsApp.",
                              });
                              return;
                            }
                            try {
                              const res = await fetch("/api/crm/whatsapp/outbox", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  action: "send_patient_document",
                                  patientId: patId,
                                  recipientPhone: phone,
                                  documentType: "prescription",
                                  documentId: rx.id,
                                  branchId: appointment.branchId || null,
                                }),
                              });
                              const json = await res.json().catch(() => ({}));
                              if (!res.ok || !json.success) {
                                throw new Error(json.error || "Failed to send prescription on WhatsApp.");
                              }
                              setFeedback({
                                type: "success",
                                message: `Prescription sent to ${phone} via WhatsApp.`,
                              });
                            } catch (err) {
                              setFeedback({
                                type: "error",
                                message:
                                  err instanceof Error ? err.message : "Failed to send WhatsApp.",
                              });
                            }
                          }}
                          className="h-7 text-[11px] border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 shrink-0 cursor-pointer"
                        >
                          Send WhatsApp
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {feedback && (
          <div
            className={`px-5 py-2 border-t text-xs font-medium flex items-center gap-1.5 ${
              feedback.type === "error"
                ? "bg-rose-50 border-rose-200 text-rose-700"
                : "bg-emerald-50 border-emerald-200 text-emerald-700"
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>{feedback.message}</span>
          </div>
        )}

        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/80 flex items-center justify-between gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            className="h-8 text-xs cursor-pointer"
          >
            Close (Keep Draft)
          </Button>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isSaving || items.length === 0}
              onClick={() => void handleSavePrescription(false)}
              className="h-8 text-xs border-indigo-200 text-indigo-700 hover:bg-indigo-50 cursor-pointer"
            >
              {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null}
              Save Draft Rx
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={isSaving || items.length === 0}
              onClick={() => void handleSavePrescription(true)}
              className="h-8 text-xs bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
            >
              Save &amp; Approve Rx
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
