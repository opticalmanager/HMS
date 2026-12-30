"use client";

import { findAllergyConflicts } from "@/lib/allergies";
import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Pill,
  Plus,
  Trash2,
  Save,
  CheckCircle2,
  AlertTriangle,
  Printer,
  Search,
  Receipt,
  Clock,
  ShieldAlert,
  Loader2,
  FileCheck2,
  Copy,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { UniversalPrintModal } from "@/components/print/UniversalPrintModal";
import { cn } from "@/lib/utils";
import { useEvaPageBridge } from "@/components/copilot/EvaAssistantProvider";
import { applyRxSeed, stated } from "@/lib/eva/rx-draft";
import { readSwrCache } from "@/lib/client-swr";
import { DraftStatus } from "@/components/opd/DraftStatus";
import { useRxDraft } from "@/hooks/useRxDraft";
import { useOpdDraftSaving } from "@/hooks/useOpdDraftSaving";
import { useStaffAccess } from "@/hooks/useStaffAccess";
import { emptyRxDraft, type RxDraftContent } from "@/lib/validations/rx-draft";
import { buildWorkupScopeKey } from "@/utils/opd-workup-cache";
import { getLocalDateStr } from "@/utils/appointment-time";

interface RxLineItem {
  id: string;
  medicineMasterId?: string | null;
  brandName: string;
  genericName?: string | null;
  strength?: string | null;
  dosage: string;
  frequency: string;
  durationDays: number;
  instructions: string;
}

interface CatalogMedicine {
  id: string;
  brandName: string;
  genericName?: string | null;
  strength?: string | null;
  dosageForm?: string | null;
  defaultDosage?: string | null;
  defaultFrequency?: string | null;
  defaultDurationDays?: number | null;
}

interface PatientInfo {
  id: string;
  fullName: string;
  uhid: string;
  phone: string;
  gender?: string | null;
  age?: number | null;
  address?: string | null;
  allergies?: string[];
}

interface DoctorInfo {
  id: string;
  fullName: string;
  specialty: string;
  roleTitle?: string | null;
}

interface SavedPrescription {
  id: string;
  status: "DRAFT" | "APPROVED";
  chiefComplaint: string | null;
  diagnosis: string | null;
  itemsJson: Array<{
    brandName: string;
    genericName?: string;
    dosage: string;
    frequency: string;
    durationDays: number;
    instructions?: string;
  }>;
  followUpDate: string | null;
  followUpInstructions?: string | null;
  advice?: string | null;
  symptomsJson?: string[] | null;
  therapiesJson?: Array<{
    therapyName: string;
    frequency?: string;
    duration?: string;
    instructions?: string;
  }> | null;
  createdAt: string;
  approvedAt: string | null;
}

type OtherRxParts = Pick<
  RxDraftContent,
  "symptoms" | "therapies" | "clinicalAdvice" | "followUpInstructions"
>;
const NO_OTHER_PARTS: OtherRxParts = {
  symptoms: [],
  therapies: [],
  clinicalAdvice: "",
  followUpInstructions: "",
};

const DAY_MS = 86_400_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The follow-up is shown as a date and stored in days, as on the OPD prescription pop-up. */
const daysUntil = (day: string) =>
  Math.round((Date.parse(day) - Date.parse(getLocalDateStr())) / DAY_MS);
function dateInDays(days: string): string {
  const count = parseInt(days, 10);
  if (!(count > 0)) return "";
  const date = new Date();
  date.setDate(date.getDate() + count);
  return getLocalDateStr(date);
}

const FREQUENCY_PRESETS = [
  "1-0-1",
  "1-1-1",
  "1-0-0",
  "0-0-1",
  "OD",
  "BD",
  "TDS",
  "QID",
  "HS",
  "SOS",
];

/** Symptoms, therapies and advice that came from the OPD pop-up. They are saved with it. */
function OtherParts({
  parts,
  onChange,
  locked,
}: {
  parts: OtherRxParts;
  onChange: (parts: OtherRxParts) => void;
  locked: boolean;
}) {
  const lines = [
    { key: "symptoms", label: "Symptoms", text: parts.symptoms.join(", ") },
    {
      key: "therapies",
      label: "Therapies",
      text: parts.therapies
        .map((t) => [t.therapyName, t.frequency, t.duration, t.instructions].filter(Boolean).join(", "))
        .join("; "),
    },
    { key: "clinicalAdvice", label: "Advice", text: parts.clinicalAdvice },
    { key: "followUpInstructions", label: "Follow-up instructions", text: parts.followUpInstructions },
  ] as const;
  const filled = lines.filter((line) => line.text.trim());
  if (filled.length === 0) return null;
  return (
    <dl className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs space-y-1">
      {filled.map(({ key, label, text }) => (
        <div key={key} className="flex items-start gap-2">
          <dt className="font-semibold text-slate-600 shrink-0">{label}:</dt>
          <dd className="flex-1 text-slate-800">{text}</dd>
          {!locked && (
            <button
              type="button"
              aria-label={`Remove ${label.toLowerCase()}`}
              onClick={() => onChange({ ...parts, [key]: NO_OTHER_PARTS[key] })}
              className="p-1 -m-1 text-slate-400 hover:text-rose-600"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      ))}
    </dl>
  );
}

function OpdPrescriptionContent() {
  const searchParams = useSearchParams();
  const patientId = searchParams.get("patientId") || "";
  const appointmentId = searchParams.get("appointmentId") || "";
  const doctorIdParam = searchParams.get("doctorId") || "";
  const initialComplaint = searchParams.get("chiefComplaint") || "";
  const initialDiagnosis = searchParams.get("diagnosis") || "";

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [approving, setApproving] = useState(false);

  const [patient, setPatient] = useState<PatientInfo | null>(null);
  const [doctors, setDoctors] = useState<DoctorInfo[]>([]);
  const [selectedDoctorId, setSelectedDoctorId] = useState(doctorIdParam);
  const [history, setHistory] = useState<SavedPrescription[]>([]);

  const [activeRxId, setActiveRxId] = useState<string | null>(null);
  const [activeStatus, setActiveStatus] = useState<"NEW" | "DRAFT" | "APPROVED">("NEW");
  const [chiefComplaint, setChiefComplaint] = useState(initialComplaint);
  const [diagnosis, setDiagnosis] = useState(initialDiagnosis);
  const [followUpDate, setFollowUpDate] = useState("");
  const [items, setItems] = useState<RxLineItem[]>([]);
  // Dictated medicines with a missing dosage, frequency or duration, shown with entry boxes.
  // Written in the OPD pop-up or by Eva. This page shows and saves them, but does not edit them.
  const [otherParts, setOtherParts] = useState<OtherRxParts>(NO_OTHER_PARTS);
  const [editingIds, setEditingIds] = useState<ReadonlySet<string>>(new Set());

  // Medicine master search
  const [medQuery, setMedQuery] = useState("");
  const [medResults, setMedResults] = useState<CatalogMedicine[]>([]);
  const [searchingMeds, setSearchingMeds] = useState(false);

  // Quick-add draft item
  const [draftBrand, setDraftBrand] = useState("");
  const [draftGeneric, setDraftGeneric] = useState("");
  const [draftMasterId, setDraftMasterId] = useState<string | null>(null);
  const [draftStrength, setDraftStrength] = useState("");
  const [draftDosage, setDraftDosage] = useState("");
  const [draftFrequency, setDraftFrequency] = useState("1-0-1");
  const [draftDuration, setDraftDuration] = useState(5);
  const [draftInstructions, setDraftInstructions] = useState("");

  const [printOpen, setPrintOpen] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const notify = (type: "success" | "error", text: string) => {
    setFeedback({ type, text });
    setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  };

  const { access } = useStaffAccess();
  const clinicId = access?.clinicId ?? null;
  useOpdDraftSaving(clinicId);
  const followUpDays = followUpDate && daysUntil(followUpDate) > 0 ? String(daysUntil(followUpDate)) : "";
  const content: RxDraftContent = {
    chiefComplaint,
    diagnosis,
    followUpDays,
    ...otherParts,
    items: items.map((item) => ({
      id: item.id,
      spokenName: item.brandName,
      ...(item.genericName ? { genericName: item.genericName } : {}),
      ...(item.strength ? { strength: item.strength } : {}),
      ...(item.medicineMasterId ? { medicineMasterId: item.medicineMasterId } : {}),
      dosage: item.dosage,
      frequency: item.frequency,
      durationDays: item.durationDays,
      instructions: item.instructions,
    })),
    ...(activeStatus === "DRAFT" && activeRxId ? { prescriptionId: activeRxId } : {}),
  };
  const {
    readyKey,
    status: draftStatus,
    finish: finishDraft,
  } = useRxDraft({
    scopeKey: clinicId && UUID_RE.test(appointmentId) ? buildWorkupScopeKey(clinicId, appointmentId) : null,
    active: activeStatus !== "APPROVED",
    content,
    start: emptyRxDraft({ chiefComplaint: initialComplaint, diagnosis: initialDiagnosis }),
    apply: ({ symptoms, therapies, clinicalAdvice, followUpInstructions, ...draft }) => {
      setChiefComplaint(draft.chiefComplaint);
      setDiagnosis(draft.diagnosis);
      setFollowUpDate(dateInDays(draft.followUpDays));
      setOtherParts({ symptoms, therapies, clinicalAdvice, followUpInstructions });
      setItems(draft.items.map(({ spokenName, ...item }) => ({ ...item, brandName: spokenName })));
      setActiveRxId(draft.prescriptionId ?? null);
      setActiveStatus(draft.prescriptionId ? "DRAFT" : "NEW");
    },
    onSavedElsewhere: () => {
      notify("success", "This prescription was saved on another computer. It is in the list.");
      void loadContext();
    },
  });

  const loadContext = useCallback(async () => {
    setLoading(true);
    try {
      const [patRes, docRes, rxRes] = await Promise.all([
        patientId ? fetch(`/api/crm/patients/${patientId}`) : Promise.resolve(null),
        fetch("/api/crm/doctors"),
        patientId
          ? fetch(`/api/crm/prescriptions?patientId=${patientId}&limit=20`)
          : Promise.resolve(null),
      ]);

      if (patRes && patRes.ok) {
        const patData = await patRes.json();
        if (patData?.patient) {
          setPatient(patData.patient);
        }
      }

      if (docRes.ok) {
        const docData = await docRes.json();
        const docList: DoctorInfo[] = docData?.doctors || [];
        setDoctors(docList);
        if (!selectedDoctorId && docList.length > 0) {
          setSelectedDoctorId(docList[0].id);
        }
      }

      if (rxRes && rxRes.ok) {
        const rxData = await rxRes.json();
        setHistory(rxData?.prescriptions || []);
      }
    } catch {
      notify("error", "Failed to load patient prescription context.");
    } finally {
      setLoading(false);
    }
  }, [patientId, selectedDoctorId]);

  useEffect(() => {
    void loadContext();
  }, [loadContext]);

  // Debounced medicine master lookup
  useEffect(() => {
    const q = medQuery.trim();
    if (q.length < 2) {
      setMedResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearchingMeds(true);
      try {
        const res = await fetch(
          `/api/crm/catalog/medicines?q=${encodeURIComponent(q)}&limit=10`
        );
        if (res.ok) {
          const data = await res.json();
          setMedResults(data.medicines || data.items || []);
        }
      } catch {
        // ignore
      } finally {
        setSearchingMeds(false);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [medQuery]);

  const allergyWarnings = useMemo(() => {
    return items.flatMap((item) =>
      findAllergyConflicts(patient?.allergies, [item.brandName, item.genericName]).map(
        (allergen) =>
          `Allergy Alert: "${item.brandName}" may conflict with documented allergy "${allergen}".`
      )
    );
  }, [patient?.allergies, items]);

  const handlePickCatalogMedicine = (med: CatalogMedicine) => {
    setDraftBrand(med.brandName);
    setDraftGeneric(med.genericName || "");
    setDraftMasterId(med.id);
    setDraftStrength(med.strength || "");
    if (med.defaultDosage) setDraftDosage(med.defaultDosage);
    if (med.defaultFrequency) setDraftFrequency(med.defaultFrequency);
    if (med.defaultDurationDays) setDraftDuration(med.defaultDurationDays);
    setMedQuery("");
    setMedResults([]);
  };

  const handleAddMedicine = () => {
    if (!draftBrand.trim()) {
      notify("error", "Enter a medicine name before adding.");
      return;
    }
    const id = `rx-item-${crypto.randomUUID()}`;
    setItems((prev) => [
      ...prev,
      {
        id,
        medicineMasterId: draftMasterId,
        brandName: draftBrand.trim(),
        genericName: draftGeneric.trim() || null,
        strength: draftStrength.trim() || null,
        dosage: draftDosage.trim(),
        frequency: draftFrequency,
        durationDays: Math.max(1, Number(draftDuration) || 5),
        instructions: draftInstructions.trim(),
      },
    ]);
    setDraftBrand("");
    setDraftGeneric("");
    setDraftMasterId(null);
    setDraftStrength("");
    // The next medicine must not take these over without anyone noticing.
    setDraftDosage("");
    setDraftInstructions("");
    if (!draftDosage.trim()) setEditingIds((prev) => new Set([...prev, id]));
  };

  const handleSaveDraft = async (): Promise<string | null> => {
    if (!patientId || !selectedDoctorId) {
      notify("error", "Patient and Doctor are required to save a prescription.");
      return null;
    }
    if (items.length === 0) {
      notify("error", "Add at least one medicine to save the prescription.");
      return null;
    }

    setSaving(true);
    const therapies = otherParts.therapies.map(
      ({ therapyName, frequency, duration, instructions }) => ({
        therapyName,
        frequency,
        duration,
        instructions,
      })
    );
    try {
      if (activeRxId && activeStatus === "DRAFT") {
        const res = await fetch(`/api/crm/prescriptions/${activeRxId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chiefComplaint: chiefComplaint.trim() || null,
            diagnosis: diagnosis.trim() || null,
            followUpDate: followUpDate || null,
            symptoms: otherParts.symptoms,
            therapies,
            advice: otherParts.clinicalAdvice.trim() || null,
            followUpInstructions: otherParts.followUpInstructions.trim() || null,
            items: items.map((i) => ({
              spokenName: i.brandName,
              brandName: i.brandName,
              genericName: i.genericName ?? null,
              medicineMasterId: i.medicineMasterId ?? null,
              strength: i.strength ?? null,
              dosage: i.dosage,
              frequency: i.frequency,
              durationDays: i.durationDays,
              instructions: i.instructions,
            })),
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || "Failed to update prescription draft");
        }
        finishDraft(content);
        notify("success", "Prescription draft saved.");
        await loadContext();
        return activeRxId;
      }

      const res = await fetch("/api/crm/prescriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          doctorId: selectedDoctorId,
          patientId,
          appointmentId: appointmentId || null,
          extraction: {
            transcript: "Prescription written on the prescription page",
            chiefComplaint: chiefComplaint.trim() || null,
            symptoms: otherParts.symptoms,
            diagnosis: diagnosis.trim() || null,
            medicines: items.map((i) => ({
              spokenName: i.brandName,
              dosage: i.dosage,
              frequency: i.frequency,
              durationDays: i.durationDays,
              instructions: i.instructions,
              confidence: 1,
            })),
            therapies: therapies.map((t) => ({ ...t, confidence: 1 })),
            billableItems: [],
            followUpDays: followUpDays ? Number(followUpDays) : null,
            followUpInstructions: otherParts.followUpInstructions.trim() || null,
            clinicalAdvice: otherParts.clinicalAdvice.trim() || null,
            missingInfoWarnings: [],
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to create prescription draft");
      }
      const createdId = data.prescription?.id as string;
      setActiveRxId(createdId);
      setActiveStatus("DRAFT");
      finishDraft({ ...content, prescriptionId: createdId });
      notify("success", "Prescription draft saved.");
      await loadContext();
      return createdId;
    } catch (err) {
      notify(
        "error",
        err instanceof Error ? err.message : "Failed to save prescription"
      );
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleApproveAndSign = async () => {
    if (incompleteItems.length > 0) {
      notify(
        "error",
        `Enter the dosage, frequency and days for ${incompleteItems.map((i) => i.brandName).join(", ")} before approving.`
      );
      return;
    }
    let targetId = activeRxId;
    if (!targetId || activeStatus === "NEW") {
      targetId = await handleSaveDraft();
    } else if (activeStatus === "DRAFT") {
      targetId = await handleSaveDraft();
    }
    if (!targetId) return;

    setApproving(true);
    try {
      const res = await fetch(`/api/crm/prescriptions/${targetId}/approve`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to approve prescription");
      }
      setActiveStatus("APPROVED");
      notify("success", "Prescription approved, signed, and locked in patient EMR.");
      await loadContext();
    } catch (err) {
      notify(
        "error",
        err instanceof Error ? err.message : "Failed to approve prescription"
      );
    } finally {
      setApproving(false);
    }
  };

  const loadFromHistory = (rx: SavedPrescription, cloneAsNew: boolean) => {
    setChiefComplaint(rx.chiefComplaint || "");
    setDiagnosis(rx.diagnosis || "");
    setFollowUpDate(rx.followUpDate ? rx.followUpDate.slice(0, 10) : "");
    setOtherParts({
      symptoms: rx.symptomsJson ?? [],
      therapies: (rx.therapiesJson ?? []).map((therapy, idx) => ({
        id: `hist-${rx.id}-therapy-${idx}`,
        therapyName: therapy.therapyName,
        frequency: therapy.frequency ?? "",
        duration: therapy.duration ?? "",
        instructions: therapy.instructions ?? "",
      })),
      clinicalAdvice: rx.advice ?? "",
      followUpInstructions: rx.followUpInstructions ?? "",
    });
    setItems(
      (rx.itemsJson || []).map((item, idx) => ({
        id: `hist-${rx.id}-${idx}`,
        brandName: item.brandName,
        genericName: item.genericName || null,
        dosage: item.dosage,
        frequency: item.frequency,
        // 0 shows it as missing, so that it is entered and not guessed.
        durationDays: item.durationDays || 0,
        instructions: item.instructions || "",
      }))
    );
    if (cloneAsNew || rx.status === "APPROVED") {
      setActiveRxId(null);
      setActiveStatus("NEW");
      notify("success", "Cloned prescription into a new editable draft.");
    } else {
      setActiveRxId(rx.id);
      setActiveStatus("DRAFT");
    }
  };

  const selectedDoctor = doctors.find((d) => d.id === selectedDoctorId);
  const isLocked = activeStatus === "APPROVED";
  const incompleteItems = items.filter(
    (i) => !i.dosage.trim() || !i.frequency.trim() || !i.durationDays
  );
  const updateItem = (id: string, change: Partial<RxLineItem>) =>
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...change } : i)));

  useEvaPageBridge("opd-prescription-page", {
    pageLabel: "OPD Prescription",
    activePatientId: patientId || null,
    activeAppointmentId: appointmentId || null,
    activePatientName: patient?.fullName ?? null,
    activeDoctorId: selectedDoctorId || null,
    onPrefillRx: (payload) => {
      if (isLocked) {
        return { ok: false, error: "This prescription is approved and locked. Start a new one first." };
      }
      if (payload.chiefComplaint) setChiefComplaint(payload.chiefComplaint);
      if (payload.diagnosis) setDiagnosis(payload.diagnosis);
      const { symptoms, medicines, therapies } = applyRxSeed(payload, {
        symptoms: otherParts.symptoms,
        items: content.items,
        therapies: otherParts.therapies,
      });
      setItems(medicines.items.map(({ spokenName, ...item }) => ({ ...item, brandName: spokenName })));
      setOtherParts((prev) => ({
        ...prev,
        symptoms,
        therapies: therapies.items,
        ...stated({
          clinicalAdvice: payload.clinicalAdvice,
          followUpInstructions: payload.followUpInstructions,
        }),
      }));
      if (payload.followUpDays) setFollowUpDate(dateInDays(payload.followUpDays));
      const incomplete = medicines.added.filter((i) => !i.dosage || !i.frequency || !i.durationDays);
      if (incomplete.length > 0) {
        setEditingIds((prev) => new Set([...prev, ...incomplete.map((i) => i.id)]));
      }
      const notFound = [...medicines.notFound, ...therapies.notFound];
      const problems = [
        payload.remarks && "There is no field for remarks on this page.",
        notFound.length > 0 &&
          `Not on this prescription, so nothing was removed: ${notFound.join(", ")}.`,
      ].filter(Boolean);
      return problems.length > 0 ? { ok: true, error: problems.join(" ") } : { ok: true };
    },
    getRxValues: () => ({
      ...stated({
        chiefComplaint,
        diagnosis,
        followUpDays,
        clinicalAdvice: otherParts.clinicalAdvice,
        followUpInstructions: otherParts.followUpInstructions,
      }),
      ...(otherParts.symptoms.length ? { symptoms: otherParts.symptoms } : {}),
      ...(otherParts.therapies.length
        ? {
            therapies: otherParts.therapies.map(({ therapyName, frequency, duration, instructions }) =>
              stated({ therapyName, frequency, duration, instructions })
            ),
          }
        : {}),
      medicines: items.map(({ brandName, dosage, frequency, durationDays, instructions }) =>
        stated({ brandName, dosage, frequency, durationDays, instructions })
      ),
    }),
  });

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
        Loading prescription workspace...
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Link
              href={appointmentId ? `/opd?appointmentId=${appointmentId}` : "/opd"}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-900"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to OPD
            </Link>
            <span className="text-slate-300">/</span>
            <span className="text-xs font-bold text-indigo-700 flex items-center gap-1">
              <Pill className="h-3.5 w-3.5" />
              Electronic Prescription (Rx)
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-bold text-slate-900">
              {patient?.fullName || "Select Patient"}
            </h1>
            {patient?.uhid && (
              <Badge variant="outline" className="font-mono text-[11px]">
                {patient.uhid}
              </Badge>
            )}
            {patient?.gender && (
              <span className="text-xs text-slate-500 capitalize">
                {patient.gender}
                {patient.age ? `, ${patient.age} yrs` : ""}
              </span>
            )}
            <Badge
              className={cn(
                "text-[10px]",
                activeStatus === "APPROVED"
                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                  : activeStatus === "DRAFT"
                  ? "bg-amber-50 text-amber-700 border border-amber-200"
                  : "bg-blue-50 text-blue-700 border border-blue-200"
              )}
            >
              {activeStatus === "APPROVED"
                ? "Approved & Signed"
                : activeStatus === "DRAFT"
                ? "Saved Draft"
                : "New Prescription"}
            </Badge>
            <DraftStatus status={draftStatus} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setPrintOpen(true)}
            disabled={items.length === 0}
            className="h-8 text-xs gap-1.5"
          >
            <Printer className="h-3.5 w-3.5 text-blue-600" />
            Print Rx (Template)
          </Button>

          {patientId && (
            <Button asChild type="button" variant="outline" size="sm" className="h-8 text-xs gap-1.5">
              <Link
                href={`/billing?patientId=${patientId}${
                  appointmentId ? `&appointmentId=${appointmentId}` : ""
                }${selectedDoctorId ? `&doctorId=${selectedDoctorId}` : ""}`}
              >
                <Receipt className="h-3.5 w-3.5 text-rose-600" />
                Proceed to Bill
              </Link>
            </Button>
          )}

          {!isLocked && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleSaveDraft}
                disabled={saving || approving}
                className="h-8 text-xs gap-1.5 border-blue-200 text-blue-700 hover:bg-blue-50"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                Save Draft
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleApproveAndSign}
                disabled={saving || approving || items.length === 0}
                className="h-8 text-xs gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                {approving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileCheck2 className="h-3.5 w-3.5" />
                )}
                Approve &amp; Sign Rx
              </Button>
            </>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={cn(
            "flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium",
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          )}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {allergyWarnings.length > 0 && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 space-y-1 text-xs text-rose-800">
          <div className="font-bold flex items-center gap-1.5">
            <ShieldAlert className="h-4 w-4 text-rose-600" />
            Clinical Allergy Safety Warning
          </div>
          {allergyWarnings.map((w, idx) => (
            <p key={idx} className="pl-5">
              {w}
            </p>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Main Rx Composer */}
        <div className="lg:col-span-2 space-y-4">
          {/* Diagnosis & Doctor Context */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Prescribing Doctor
                </label>
                <select
                  disabled={isLocked}
                  value={selectedDoctorId}
                  onChange={(e) => setSelectedDoctorId(e.target.value)}
                  className="w-full h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-900"
                >
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.fullName} ({d.specialty})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Chief Complaint
                </label>
                <Input
                  disabled={isLocked}
                  value={chiefComplaint}
                  onChange={(e) => setChiefComplaint(e.target.value)}
                  placeholder="e.g. Blurred near vision, eye strain"
                  className="h-9 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Clinical Diagnosis
                </label>
                <Input
                  disabled={isLocked}
                  value={diagnosis}
                  onChange={(e) => setDiagnosis(e.target.value)}
                  placeholder="e.g. Myopia / Dry Eye Syndrome"
                  className="h-9 text-xs"
                />
              </div>
            </div>
          </div>

          {/* Add Medicine Builder */}
          {!isLocked && (
            <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/30 p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-indigo-950">
                  Add Medicine to Prescription
                </span>
                <span className="text-[11px] text-slate-500">
                  Search clinic drug master or enter custom medication
                </span>
              </div>

              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <Input
                  value={medQuery}
                  onChange={(e) => setMedQuery(e.target.value)}
                  placeholder="Search medicine master (brand or generic salt)..."
                  className="pl-8 h-9 text-xs bg-white"
                />
                {(medResults.length > 0 || searchingMeds) && (
                  <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-52 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl divide-y divide-slate-100">
                    {searchingMeds ? (
                      <div className="p-3 text-slate-500 flex items-center gap-2">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Searching drug master...
                      </div>
                    ) : (
                      medResults.map((med) => (
                        <button
                          key={med.id}
                          type="button"
                          onClick={() => handlePickCatalogMedicine(med)}
                          className="w-full px-3 py-2 text-left hover:bg-indigo-50 flex items-center justify-between cursor-pointer"
                        >
                          <div>
                            <div className="font-semibold text-slate-900">
                              {med.brandName}{" "}
                              {med.strength ? (
                                <span className="text-slate-500 font-normal">
                                  ({med.strength})
                                </span>
                              ) : null}
                            </div>
                            {med.genericName && (
                              <div className="text-[11px] text-slate-500">
                                {med.genericName}
                              </div>
                            )}
                          </div>
                          <span className="text-[10px] font-semibold text-indigo-600">
                            Select
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-semibold text-slate-700">
                    Medicine / Brand *
                  </label>
                  <Input
                    value={draftBrand}
                    onChange={(e) => setDraftBrand(e.target.value)}
                    placeholder="e.g. Refresh Tears Eye Drops"
                    className="h-8 text-xs bg-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Dosage
                  </label>
                  <Input
                    value={draftDosage}
                    onChange={(e) => setDraftDosage(e.target.value)}
                    placeholder="1 drop / 1 tab"
                    className="h-8 text-xs bg-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Frequency
                  </label>
                  <select
                    value={draftFrequency}
                    onChange={(e) => setDraftFrequency(e.target.value)}
                    className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs font-mono"
                  >
                    {FREQUENCY_PRESETS.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Days
                  </label>
                  <Input
                    type="number"
                    min={1}
                    max={365}
                    value={draftDuration}
                    onChange={(e) =>
                      setDraftDuration(Math.max(1, Number(e.target.value) || 1))
                    }
                    className="h-8 text-xs bg-white"
                  />
                </div>
                <div className="flex items-end">
                  <Button
                    type="button"
                    onClick={handleAddMedicine}
                    className="w-full h-8 text-xs gap-1 bg-indigo-600 hover:bg-indigo-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add
                  </Button>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Instructions
                </label>
                <Input
                  value={draftInstructions}
                  onChange={(e) => setDraftInstructions(e.target.value)}
                  placeholder="e.g. Instill 1 drop in both eyes 3 times daily"
                  className="h-8 text-xs bg-white"
                />
              </div>
            </div>
          )}

          {/* Prescribed Medicines List */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">
                Prescribed Medications ({items.length})
              </span>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500">Follow-up Date:</span>
                <Input
                  type="date"
                  disabled={isLocked}
                  value={followUpDate}
                  onChange={(e) => setFollowUpDate(e.target.value)}
                  className="h-7 w-36 text-xs"
                />
              </div>
            </div>

            <OtherParts parts={otherParts} onChange={setOtherParts} locked={isLocked} />

            {items.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No medicines added yet. Search the drug master or enter a medicine above.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {items.map((item, idx) => (
                  <div
                    key={item.id}
                    className="p-3.5 flex items-start justify-between gap-3 text-xs hover:bg-slate-50/70"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10px] font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                          #{idx + 1}
                        </span>
                        <span className="font-bold text-slate-900">
                          {item.brandName}
                        </span>
                        {item.strength && (
                          <span className="text-slate-500">({item.strength})</span>
                        )}
                        {item.genericName && (
                          <span className="text-[11px] text-slate-400">
                            • {item.genericName}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 pl-7">
                        <span className="font-semibold text-slate-800">
                          {item.dosage || "Dosage not stated"}
                        </span>
                        <span>•</span>
                        <span className="font-mono font-semibold text-blue-700">
                          {item.frequency}
                        </span>
                        <span>•</span>
                        <span>{item.durationDays ? `${item.durationDays} days` : "Days not stated"}</span>
                        {item.instructions && (
                          <>
                            <span>•</span>
                            <span className="italic text-slate-500">
                              {item.instructions}
                            </span>
                          </>
                        )}
                      </div>
                      {!isLocked && editingIds.has(item.id) && (
                        <div className="flex flex-wrap items-center gap-2 pl-7 pt-1">
                          <Input
                            value={item.dosage}
                            onChange={(e) => updateItem(item.id, { dosage: e.target.value })}
                            placeholder="Dosage not stated"
                            aria-label={`Dosage for ${item.brandName}`}
                            className="h-7 w-36 text-xs border-amber-400 bg-amber-50"
                          />
                          <Input
                            value={item.frequency}
                            onChange={(e) => updateItem(item.id, { frequency: e.target.value })}
                            placeholder="Frequency not stated"
                            aria-label={`Frequency for ${item.brandName}`}
                            className="h-7 w-36 text-xs border-amber-400 bg-amber-50"
                          />
                          <Input
                            type="number"
                            min={1}
                            value={item.durationDays || ""}
                            onChange={(e) =>
                              updateItem(item.id, {
                                durationDays: Math.max(0, parseInt(e.target.value, 10) || 0),
                              })
                            }
                            placeholder="Days"
                            aria-label={`Days for ${item.brandName}`}
                            className="h-7 w-20 text-xs border-amber-400 bg-amber-50"
                          />
                        </div>
                      )}
                    </div>

                    {!isLocked && (
                      <button
                        type="button"
                        onClick={() =>
                          setItems(items.filter((i) => i.id !== item.id))
                        }
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="Remove medicine"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Previous Prescriptions */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3 h-fit">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h2 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-slate-500" />
              Patient Rx History ({history.length})
            </h2>
            {activeRxId && (
              <button
                type="button"
                onClick={() => {
                  setActiveRxId(null);
                  setActiveStatus("NEW");
                  setItems([]);
                  setOtherParts(NO_OTHER_PARTS);
                }}
                className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
              >
                + New Rx
              </button>
            )}
          </div>

          {history.length === 0 ? (
            <p className="text-xs text-slate-400 py-4 text-center">
              No previous prescriptions recorded for this patient.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-[460px] overflow-y-auto">
              {history.map((rx) => (
                <div
                  key={rx.id}
                  className={cn(
                    "rounded-lg border p-3 text-xs space-y-1.5",
                    activeRxId === rx.id
                      ? "border-indigo-300 bg-indigo-50/40"
                      : "border-slate-200 bg-slate-50/40"
                  )}
                >
                  <div className="flex items-center justify-between">
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-[10px]",
                        rx.status === "APPROVED"
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : "border-amber-200 bg-amber-50 text-amber-700"
                      )}
                    >
                      {rx.status}
                    </Badge>
                    <span className="text-[10px] text-slate-400">
                      {new Date(rx.createdAt).toLocaleDateString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                      })}
                    </span>
                  </div>
                  <div className="font-semibold text-slate-800 truncate">
                    {rx.diagnosis || rx.chiefComplaint || "OPD Prescription"}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {(rx.itemsJson || []).length} medicine(s)
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    {rx.status === "DRAFT" ? (
                      <button
                        type="button"
                        onClick={() => loadFromHistory(rx, false)}
                        className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
                      >
                        Edit Draft
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => loadFromHistory(rx, true)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                      >
                        <Copy className="h-3 w-3" />
                        Clone to New Rx
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Print Treatment Rx using Clinic Print Settings */}
      <UniversalPrintModal
        open={printOpen}
        onOpenChange={setPrintOpen}
        templateType="opd_treatment"
        title="Print Treatment Prescription"
        data={{
          clinicName:
            readSwrCache<{ clinicName?: string }>("clinic:branding", 60 * 60 * 1000)
              ?.clinicName || undefined,
          patientName: patient?.fullName || "Patient",
          uhid: patient?.uhid || "",
          phone: patient?.phone || "",
          age: patient?.age ?? "",
          gender: patient?.gender || "",
          address: patient?.address || "",
          doctorName: selectedDoctor?.fullName || "",
          doctorSpecialty: selectedDoctor?.specialty || "",
          date: new Date().toLocaleDateString("en-IN"),
          complaints: [chiefComplaint, ...otherParts.symptoms].filter(Boolean),
          diagnosis: diagnosis || undefined,
          followUp:
            [
              followUpDate && new Date(`${followUpDate}T00:00:00`).toLocaleDateString("en-IN"),
              otherParts.followUpInstructions,
            ]
              .filter(Boolean)
              .join(". ") || undefined,
          advice: otherParts.clinicalAdvice.trim() ? [otherParts.clinicalAdvice.trim()] : [],
          therapies: otherParts.therapies,
          medicines: items.map((m) => ({
            name: m.brandName,
            dosage: m.dosage,
            frequency: m.frequency,
            duration: m.durationDays ? `${m.durationDays} days` : "",
            instructions: m.instructions,
          })),
        }}
      />
    </div>
  );
}

export default function OpdPrescriptionPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-64 items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
          Loading prescription page...
        </div>
      }
    >
      <OpdPrescriptionContent />
    </Suspense>
  );
}
