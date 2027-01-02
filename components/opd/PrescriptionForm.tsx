"use client";

import * as React from "react";
import { announceFormsChanged } from "@/lib/eva/forms-changed";
import Link from "next/link";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  FileCheck2,
  FileText,
  Loader2,
  MessageCircle,
  Pill,
  Plus,
  Printer,
  Receipt,
  Save,
  Search,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { UniversalPrintModal } from "@/components/print/UniversalPrintModal";
import { useEvaPageBridge } from "@/components/copilot/EvaAssistantProvider";
import type { StaffMentionOption } from "@/components/notifications/StaffMentionInput";
import { DraftStatus } from "@/components/opd/DraftStatus";
import {
  EMPTY_RX_CARE,
  formatTestLine,
  MISSING_RX_FIELD,
  PrescriptionAdvice,
  PrescriptionSymptoms,
  PrescriptionTests,
  PrescriptionTherapies,
  RxSuggestionInput,
  splitCareItems,
  SYMPTOM_SUGGESTIONS,
  type RxCare,
} from "@/components/opd/PrescriptionCareFields";
import {
  EMPTY_STAFF_NOTE,
  PrescriptionStaffNote,
  type StaffNote,
} from "@/components/opd/PrescriptionStaffNote";
import { useOpdDraftSaving } from "@/hooks/useOpdDraftSaving";
import { usePatientAllergies } from "@/hooks/usePatientAllergies";
import { useRxDraft } from "@/hooks/useRxDraft";
import { useStaffAccess } from "@/hooks/useStaffAccess";
import { findAllergyConflicts } from "@/lib/allergies";
import { readSwrCache } from "@/lib/client-swr";
import { applyRxSeed, stated } from "@/lib/eva/rx-draft";
import { dispatchStaffMentions } from "@/lib/notifications/dispatch-client";
import { cn } from "@/lib/utils";
import { emptyRxDraft, type RxDraftContent } from "@/lib/validations/rx-draft";
import type { Appointment } from "@/types/hms";
import { getLocalDateStr, mapDbAppointmentToUi } from "@/utils/appointment-time";
import { handleEnterNavigation } from "@/utils/form-navigation";
import { buildWorkupScopeKey } from "@/utils/opd-workup-cache";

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
    itemType?: "therapy" | "test";
    therapyName: string;
    frequency?: string;
    duration?: string;
    instructions?: string;
    fromOpd?: boolean;
  }> | null;
  createdAt: string;
  approvedAt: string | null;
}

const DAY_MS = 86_400_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The follow-up is shown as a date and stored in days. */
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

const DIAGNOSIS_SUGGESTIONS = [
  "Myopia",
  "Hyperopia",
  "Astigmatism",
  "Presbyopia",
  "Convergence Insufficiency",
  "Accommodative Insufficiency",
  "Dry Eye Syndrome",
  "Allergic Conjunctivitis",
  "Amblyopia",
  "Glaucoma Suspect",
  "Cataract",
] as const;

const DOSAGE_SUGGESTIONS = [
  "1 drop",
  "2 drops",
  "1 tab",
  "1 cap",
  "5 ml",
  "Apply thin layer",
] as const;

const MEDICINE_INSTRUCTION_SUGGESTIONS = [
  "After food",
  "Before food",
  "At bedtime",
  "Shake well before use",
  "Close eyes for 2 mins",
  "5 mins apart from other drops",
] as const;

interface PrescriptionFormProps {
  patientId: string;
  appointmentId?: string;
  doctorId?: string;
  /** What the form starts with when nothing was typed for this visit yet. */
  chiefComplaint?: string;
  diagnosis?: string;
  /** Shown as a tab next to the other forms, so the patient's name and page links are left out. */
  embedded?: boolean;
}

const toCareTherapies = (rx: SavedPrescription) =>
  (rx.therapiesJson ?? []).map((therapy, idx) => ({
    id: `hist-${rx.id}-therapy-${idx}`,
    ...(therapy.itemType ? { itemType: therapy.itemType } : {}),
    therapyName: therapy.therapyName,
    frequency: therapy.frequency ?? "",
    duration: therapy.duration ?? "",
    instructions: therapy.instructions ?? "",
    ...(therapy.fromOpd ? { fromOpd: true } : {}),
  }));

const isIncomplete = (item: Pick<RxLineItem, "dosage" | "frequency" | "durationDays">) =>
  !item.dosage.trim() || !item.frequency.trim() || !item.durationDays;

/** The clinic's one prescription form. The doctor and EVA both write prescriptions here. */
export function PrescriptionForm({
  patientId,
  appointmentId = "",
  doctorId = "",
  chiefComplaint: startComplaint = "",
  diagnosis: startDiagnosis = "",
  embedded = false,
}: PrescriptionFormProps) {
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [approving, setApproving] = React.useState(false);
  const [sendingId, setSendingId] = React.useState<string | null>(null);

  const [patient, setPatient] = React.useState<PatientInfo | null>(null);
  const [appointment, setAppointment] = React.useState<Appointment | null>(null);
  const [doctors, setDoctors] = React.useState<DoctorInfo[]>([]);
  const [selectedDoctorId, setSelectedDoctorId] = React.useState(doctorId);
  const [history, setHistory] = React.useState<SavedPrescription[]>([]);

  const [activeRxId, setActiveRxId] = React.useState<string | null>(null);
  const [activeStatus, setActiveStatus] = React.useState<"NEW" | "DRAFT" | "APPROVED">("NEW");
  const [chiefComplaint, setChiefComplaint] = React.useState(startComplaint);
  const [diagnosis, setDiagnosis] = React.useState(startDiagnosis);
  const [followUpDate, setFollowUpDate] = React.useState("");
  const [items, setItems] = React.useState<RxLineItem[]>([]);
  const [care, setCare] = React.useState<RxCare>(EMPTY_RX_CARE);
  const [staffNote, setStaffNote] = React.useState<StaffNote>(EMPTY_STAFF_NOTE);
  const [showMedicines, setShowMedicines] = React.useState(false);

  // Medicine master search
  const [medQuery, setMedQuery] = React.useState("");
  const [medResults, setMedResults] = React.useState<CatalogMedicine[]>([]);
  const [searchingMeds, setSearchingMeds] = React.useState(false);

  // The medicine that is being added
  const [draftBrand, setDraftBrand] = React.useState("");
  const [draftGeneric, setDraftGeneric] = React.useState("");
  const [draftMasterId, setDraftMasterId] = React.useState<string | null>(null);
  const [draftStrength, setDraftStrength] = React.useState("");
  const [draftDosage, setDraftDosage] = React.useState("");
  const [draftFrequency, setDraftFrequency] = React.useState("1-0-1");
  const [draftDuration, setDraftDuration] = React.useState(5);
  const [draftInstructions, setDraftInstructions] = React.useState("");

  const [printOpen, setPrintOpen] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const notify = React.useCallback((type: "success" | "error", text: string) => {
    setFeedback({ type, text });
    setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  }, []);

  const { access, loading: accessLoading } = useStaffAccess();
  const clinicId = access?.clinicId ?? null;
  const canApprove =
    !access || access.role === "owner" || access.controls.canApprovePrescriptions === true;
  const allergyRecord = usePatientAllergies(UUID_RE.test(patientId) ? patientId : null);
  useOpdDraftSaving(clinicId);
  const followUpDays =
    followUpDate && daysUntil(followUpDate) > 0 ? String(daysUntil(followUpDate)) : "";
  const content: RxDraftContent = {
    chiefComplaint,
    diagnosis,
    followUpDays,
    ...care,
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
  const scopeKey =
    clinicId && UUID_RE.test(appointmentId) ? buildWorkupScopeKey(clinicId, appointmentId) : null;
  const {
    readyKey,
    status: draftStatus,
    finish: finishDraft,
  } = useRxDraft({
    scopeKey,
    active: activeStatus !== "APPROVED",
    content,
    start: emptyRxDraft({ chiefComplaint: startComplaint, diagnosis: startDiagnosis }),
    apply: ({ symptoms, therapies, clinicalAdvice, followUpInstructions, ...draft }) => {
      setChiefComplaint(draft.chiefComplaint);
      setDiagnosis(draft.diagnosis);
      setFollowUpDate(dateInDays(draft.followUpDays));
      setCare({ symptoms, therapies, clinicalAdvice, followUpInstructions });
      setItems(draft.items.map(({ spokenName, ...item }) => ({ ...item, brandName: spokenName })));
      setActiveRxId(draft.prescriptionId ?? null);
      setActiveStatus(draft.prescriptionId ? "DRAFT" : "NEW");
    },
    onSavedElsewhere: () => {
      notify("success", "This prescription was saved on another computer. It is in the list.");
      void loadContext();
    },
  });

  const loadContext = React.useCallback(async () => {
    const read = async <T,>(url: string | null): Promise<Partial<T>> => {
      if (!url) return {};
      const res = await fetch(url);
      return res.ok ? ((await res.json()) as Partial<T>) : {};
    };
    try {
      const [pat, docs, rx, visit] = await Promise.all([
        read<{ patient: PatientInfo }>(patientId ? `/api/crm/patients/${patientId}` : null),
        read<{ doctors: DoctorInfo[] }>("/api/crm/doctors"),
        read<{ prescriptions: SavedPrescription[] }>(
          patientId ? `/api/crm/prescriptions?patientId=${patientId}&limit=20` : null
        ),
        read<{ appointment: Record<string, unknown> }>(
          UUID_RE.test(appointmentId) ? `/api/crm/appointments/${appointmentId}` : null
        ),
      ]);
      const booked = visit.appointment ? mapDbAppointmentToUi(visit.appointment) : null;
      if (pat.patient) setPatient(pat.patient);
      setAppointment(booked);
      setDoctors(docs.doctors ?? []);
      setSelectedDoctorId((prev) => prev || booked?.doctorId || docs.doctors?.[0]?.id || "");
      setHistory(rx.prescriptions ?? []);
    } catch {
      notify("error", "Failed to load patient prescription context.");
    } finally {
      setLoading(false);
    }
  }, [patientId, appointmentId, notify]);

  React.useEffect(() => {
    void Promise.resolve().then(loadContext);
  }, [loadContext]);

  // Debounced medicine master lookup
  React.useEffect(() => {
    const q = medQuery.trim();
    if (q.length < 2) return;
    let active = true;
    const timer = setTimeout(async () => {
      setSearchingMeds(true);
      try {
        const res = await fetch(`/api/crm/catalog/medicines?q=${encodeURIComponent(q)}&limit=10`);
        if (res.ok && active) {
          const data = await res.json();
          setMedResults(data.medicines || data.items || []);
        }
      } catch {
        // The name can still be typed by hand.
      } finally {
        setSearchingMeds(false);
      }
    }, 220);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [medQuery]);
  const shownMedResults = medQuery.trim().length >= 2 ? medResults : [];

  const allergyWarnings = React.useMemo(() => {
    // Saving fills in the generic name, which can reveal a conflict that a brand name hides.
    const saved = history.find((rx) => rx.id === activeRxId)?.itemsJson ?? [];
    const checked = [
      ...items,
      ...saved.filter((s) => items.some((item) => item.brandName === s.brandName)),
      { brandName: draftBrand.trim(), genericName: draftGeneric },
    ];
    return Array.from(
      new Set(
        checked.flatMap(({ brandName, genericName }) =>
          brandName.length < 3
            ? []
            : findAllergyConflicts(allergyRecord.allergies, [brandName, genericName]).map(
                (allergen) => `${brandName} may conflict with the patient's ${allergen} allergy.`
              )
        )
      )
    );
  }, [allergyRecord.allergies, items, history, activeRxId, draftBrand, draftGeneric]);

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
    setItems((prev) => [
      ...prev,
      {
        id: `rx-item-${crypto.randomUUID()}`,
        medicineMasterId: draftMasterId,
        brandName: draftBrand.trim(),
        genericName: draftGeneric.trim() || null,
        strength: draftStrength.trim() || null,
        dosage: draftDosage.trim(),
        frequency: draftFrequency.trim(),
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
  };

  const notifyStaff = async (staff: StaffMentionOption[], fallback: string) => {
    if (staff.length === 0) return;
    const { sentCount } = await dispatchStaffMentions({
      recipientUserIds: staff.map((s) => s.userId),
      message: staffNote.text.trim() || fallback,
      sourcePage: "OPD Prescription",
      sourcePath: `/opd/prescription?${new URLSearchParams({
        patientId,
        ...(appointmentId ? { appointmentId } : {}),
      })}`,
      patientId,
      patientName: patient?.fullName ?? null,
      patientUhid: patient?.uhid ?? null,
      patientPhone: patient?.phone ?? null,
      appointmentId: appointment?.id ?? null,
      branchId: appointment?.branchId ?? null,
      metadataJson: {
        doctorName: selectedDoctor?.fullName ?? null,
        department: "Prescription",
        tokenNumber: appointment?.tokenNumber ?? null,
        appointmentDate: appointment?.appointmentDate ?? null,
        timeSlot: appointment?.timeSlot ?? null,
      },
    });
    if (sentCount > 0) {
      toast.success(`Notified ${sentCount} staff member${sentCount > 1 ? "s" : ""}`);
      setStaffNote(EMPTY_STAFF_NOTE);
    } else {
      toast.error("The note was not sent. Please try again.");
    }
  };

  const hasAnyContent =
    items.length > 0 ||
    care.therapies.length > 0 ||
    Boolean(diagnosis.trim()) ||
    Boolean(care.clinicalAdvice.trim());

  const handleSaveDraft = async (): Promise<string | null> => {
    if (!patientId || !selectedDoctorId) {
      notify("error", "Patient and Doctor are required to save a prescription.");
      return null;
    }
    if (!hasAnyContent) {
      notify(
        "error",
        "Add at least one test, therapy, medicine, or diagnosis before saving."
      );
      return null;
    }

    setSaving(true);
    const therapies = care.therapies.map(
      ({ itemType, therapyName, frequency, duration, instructions, fromOpd }) => ({
        ...(itemType ? { itemType } : {}),
        ...(fromOpd ? { fromOpd } : {}),
        therapyName,
        frequency,
        duration,
        instructions,
      })
    );
    const isUpdate = Boolean(activeRxId && activeStatus === "DRAFT");
    try {
      const res = isUpdate
        ? await fetch(`/api/crm/prescriptions/${activeRxId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chiefComplaint: chiefComplaint.trim() || null,
              diagnosis: diagnosis.trim() || null,
              followUpDate: followUpDate || null,
              symptoms: care.symptoms,
              therapies,
              advice: care.clinicalAdvice.trim() || null,
              followUpInstructions: care.followUpInstructions.trim() || null,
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
          })
        : await fetch("/api/crm/prescriptions", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              doctorId: selectedDoctorId,
              patientId,
              appointmentId: appointmentId || null,
              extraction: {
                transcript: "Prescription written on the prescription form",
                chiefComplaint: chiefComplaint.trim() || null,
                symptoms: care.symptoms,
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
                followUpInstructions: care.followUpInstructions.trim() || null,
                clinicalAdvice: care.clinicalAdvice.trim() || null,
                missingInfoWarnings: [],
              },
            }),
          });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to save the prescription draft");
      }
      const savedId = isUpdate ? activeRxId! : (data.prescription.id as string);
      setActiveRxId(savedId);
      setActiveStatus("DRAFT");
      finishDraft({ ...content, prescriptionId: savedId });
      notify("success", "Prescription draft saved.");
      announceFormsChanged();
      void notifyStaff(
        staffNote.staff,
        `Prescription saved for ${patient?.fullName || "Patient"}`
      );
      await loadContext();
      return savedId;
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Failed to save prescription");
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleApproveAndSign = async () => {
    const incomplete = items.filter(isIncomplete);
    if (incomplete.length > 0) {
      notify(
        "error",
        `Enter the dosage, frequency and days for ${incomplete.map((i) => i.brandName).join(", ")} before approving.`
      );
      return;
    }
    const targetId = await handleSaveDraft();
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
      announceFormsChanged();
      await loadContext();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Failed to approve prescription");
    } finally {
      setApproving(false);
    }
  };

  const handleSendWhatsApp = async (rxId: string) => {
    const phone = (patient?.phone || "").trim();
    if (phone.replace(/\D/g, "").length < 10) {
      notify("error", "A valid 10-digit mobile number is needed to send WhatsApp.");
      return;
    }
    setSendingId(rxId);
    try {
      const res = await fetch("/api/crm/whatsapp/outbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send_patient_document",
          patientId,
          recipientPhone: phone,
          documentType: "prescription",
          documentId: rxId,
          branchId: appointment?.branchId || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to send prescription on WhatsApp.");
      }
      notify("success", `Prescription queued for WhatsApp to ${phone}.`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Failed to send WhatsApp.");
    } finally {
      setSendingId(null);
    }
  };

  const loadFromHistory = (rx: SavedPrescription) => {
    setChiefComplaint(rx.chiefComplaint || "");
    setDiagnosis(rx.diagnosis || "");
    // The old review date of an approved prescription is not the new one's.
    setFollowUpDate(rx.status === "DRAFT" && rx.followUpDate ? rx.followUpDate.slice(0, 10) : "");
    setCare({
      symptoms: rx.symptomsJson ?? [],
      therapies: toCareTherapies(rx),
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
    if ((rx.itemsJson || []).length > 0) setShowMedicines(true);
    if (rx.status === "APPROVED") {
      setActiveRxId(null);
      setActiveStatus("NEW");
      notify("success", "Cloned prescription into a new editable draft.");
    } else {
      setActiveRxId(rx.id);
      setActiveStatus("DRAFT");
    }
  };

  const startNew = () => {
    setActiveRxId(null);
    setActiveStatus("NEW");
    setItems([]);
    setCare(EMPTY_RX_CARE);
    setFollowUpDate("");
  };

  const selectedDoctor = doctors.find((d) => d.id === selectedDoctorId);
  const isLocked = activeStatus === "APPROVED";
  const updateItem = (id: string, change: Partial<RxLineItem>) =>
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...change } : i)));
  const changeCare = (change: Partial<RxCare>) => setCare((prev) => ({ ...prev, ...change }));

  // Loading the kept draft replaces every field, so EVA may only fill the form after it.
  const isReady = !loading && !accessLoading && (isLocked || readyKey === scopeKey);

  useEvaPageBridge("opd-prescription-form", {
    ...(embedded
      ? {}
      : {
          pageLabel: "OPD Prescription",
          activePatientId: patientId || null,
          activeAppointmentId: appointmentId || null,
          activePatientName: patient?.fullName ?? null,
          activeDoctorId: selectedDoctorId || null,
          openModal: printOpen ? ("print" as const) : null,
          onOpenModal: (modal: string) => {
            if (modal === "rx") return true;
            if (modal !== "print") return false;
            if (!hasAnyContent) {
              return {
                ok: false,
                error: "Add at least one test, therapy, medicine, or diagnosis before printing.",
              };
            }
            setPrintOpen(true);
            return true;
          },
        }),
    ...(isReady
      ? {
          onPrefillRx: (payload) => {
            if (isLocked) {
              return {
                ok: false,
                error: "This prescription is approved and locked. Start a new one first.",
              };
            }
            if (payload.chiefComplaint) setChiefComplaint(payload.chiefComplaint);
            if (payload.diagnosis) setDiagnosis(payload.diagnosis);
            const { symptoms, medicines, therapies } = applyRxSeed(payload, {
              symptoms: care.symptoms,
              items: content.items,
              therapies: care.therapies,
            });
            setItems(
              medicines.items.map(({ spokenName, ...item }) => ({ ...item, brandName: spokenName }))
            );
            changeCare({
              symptoms,
              therapies: therapies.items,
              ...stated({
                clinicalAdvice: payload.clinicalAdvice,
                followUpInstructions: payload.followUpInstructions,
              }),
            });
            if (payload.followUpDays) setFollowUpDate(dateInDays(payload.followUpDays));
            if (payload.remarks) setStaffNote({ text: payload.remarks, staff: [] });
            const notFound = [...medicines.notFound, ...therapies.notFound];
            const problems = [
              ...(payload.medicines ?? []).flatMap((m) =>
                findAllergyConflicts(allergyRecord.allergies, [m.brandName]).map(
                  (allergen) =>
                    `${m.brandName} may conflict with the patient's ${allergen} allergy.`
                )
              ),
              allergyRecord.loadError,
              notFound.length > 0 &&
                `Not on this prescription, so nothing was removed: ${notFound.join(", ")}.`,
            ].filter(Boolean);
            return problems.length > 0 ? { ok: true, error: problems.join(" ") } : { ok: true };
          },
        }
      : {}),
    getRxValues: () => ({
      ...stated({
        chiefComplaint,
        diagnosis,
        followUpDays,
        clinicalAdvice: care.clinicalAdvice,
        followUpInstructions: care.followUpInstructions,
      }),
      ...(care.symptoms.length ? { symptoms: care.symptoms } : {}),
      ...(care.therapies.length
        ? {
            therapies: care.therapies.map(({ therapyName, frequency, duration, instructions }) =>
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

  const statusBadge = (
    <Badge
      variant={isLocked ? "success" : activeStatus === "DRAFT" ? "warning" : "info"}
      className="text-[10px]"
    >
      {isLocked ? "Approved & Signed" : activeStatus === "DRAFT" ? "Saved Draft" : "New Prescription"}
    </Badge>
  );

  const { tests: testItems, therapyItems } = splitCareItems(care.therapies);
  const medicinesExpanded = showMedicines || items.length > 0;

  return (
    <div
      data-form-container
      onKeyDown={(e) => {
        // Enter moves to the next field. On a button it still presses the button.
        const tag = (e.target as HTMLElement).tagName;
        if (e.defaultPrevented || (tag !== "INPUT" && tag !== "SELECT")) return;
        handleEnterNavigation(e);
      }}
      className="@container w-full space-y-2.5 animate-fade-in"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 shadow-xs">
        {embedded ? (
          <div className="flex flex-wrap items-center gap-2">
            <FileText className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-bold text-slate-900">Prescription &amp; Plan</h2>
            {statusBadge}
            <DraftStatus status={draftStatus} />
          </div>
        ) : (
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Link
                href={appointmentId ? `/opd?appointmentId=${appointmentId}` : "/opd"}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-900"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to OPD
              </Link>
              <span className="text-slate-300">/</span>
              <span className="flex items-center gap-1 text-[11px] font-bold text-indigo-700">
                <FileText className="h-3.5 w-3.5" />
                Prescription (Tests, Therapies &amp; Rx)
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base font-bold text-slate-900">
                {patient?.fullName || "Select Patient"}
              </h1>
              {patient?.uhid && (
                <Badge variant="outline" className="font-mono text-[10px]">
                  {patient.uhid}
                </Badge>
              )}
              {patient?.gender && (
                <span className="text-[11px] text-slate-500 capitalize">
                  {patient.gender}
                  {patient.age ? `, ${patient.age} yrs` : ""}
                </span>
              )}
              {statusBadge}
              <DraftStatus status={draftStatus} />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setPrintOpen(true)}
            disabled={!hasAnyContent}
            className="h-8 gap-1.5 border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5 text-blue-600" />
            Print
          </Button>

          {patientId && !embedded && (
            <Button
              asChild
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-50"
            >
              <Link
                href={`/billing?patientId=${patientId}${
                  appointmentId ? `&appointmentId=${appointmentId}` : ""
                }${selectedDoctorId ? `&doctorId=${selectedDoctorId}` : ""}`}
              >
                <Receipt className="h-3.5 w-3.5 text-rose-600" />
                Bill
              </Link>
            </Button>
          )}

          {!isLocked && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleSaveDraft()}
                disabled={saving || approving || !hasAnyContent}
                className="h-8 gap-1.5 border-blue-300 text-xs font-semibold text-blue-700 hover:bg-blue-50"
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
                onClick={() => void handleApproveAndSign()}
                disabled={saving || approving || !hasAnyContent || !canApprove}
                title={canApprove ? undefined : "Your Staff Access does not include approving prescriptions"}
                className="h-8 gap-1.5 bg-indigo-600 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                {approving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileCheck2 className="h-3.5 w-3.5" />
                )}
                Approve &amp; Sign
              </Button>
            </>
          )}
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={cn(
            "flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium",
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

      {(allergyWarnings.length > 0 || allergyRecord.loadError) && (
        <div
          role="alert"
          className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 space-y-0.5 text-xs text-rose-800"
        >
          <div className="font-bold flex items-center gap-1.5">
            <ShieldAlert className="h-4 w-4 text-rose-600" />
            Allergy Warning
          </div>
          {[...allergyWarnings, allergyRecord.loadError].filter(Boolean).map((warning) => (
            <p key={warning} className="pl-5">
              {warning}
            </p>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-2.5 @5xl:grid-cols-[minmax(0,1fr)_270px]">
        <div className="min-w-0 space-y-2.5">
          {/* Compact Clinical Context Header */}
          <div className="rounded-xl border border-slate-300 bg-white p-2.5 text-xs shadow-xs space-y-2">
            <div className="grid grid-cols-1 gap-2 @2xl:grid-cols-12">
              <label className="@2xl:col-span-3">
                <span className="mb-1 block text-[11px] font-semibold text-slate-700">Doctor</span>
                <select
                  disabled={isLocked}
                  value={selectedDoctorId}
                  onChange={(e) => setSelectedDoctorId(e.target.value)}
                  className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs font-medium text-slate-900"
                >
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.fullName}
                    </option>
                  ))}
                </select>
              </label>
              <label className="@2xl:col-span-3">
                <span className="mb-1 block text-[11px] font-semibold text-slate-700">
                  Chief Complaint
                </span>
                <RxSuggestionInput
                  disabled={isLocked}
                  value={chiefComplaint}
                  onChange={setChiefComplaint}
                  suggestions={SYMPTOM_SUGGESTIONS}
                  popoverTitle="Chief Complaints"
                  placeholder="Click or type complaint..."
                  ariaLabel="Chief Complaint"
                  className="h-8 border-slate-300 text-xs"
                />
              </label>
              <label className="@2xl:col-span-4">
                <span className="mb-1 block text-[11px] font-semibold text-slate-700">
                  Diagnosis / Impression
                </span>
                <RxSuggestionInput
                  disabled={isLocked}
                  value={diagnosis}
                  onChange={setDiagnosis}
                  suggestions={DIAGNOSIS_SUGGESTIONS}
                  popoverTitle="Clinical Diagnosis"
                  placeholder="Click or type diagnosis..."
                  ariaLabel="Diagnosis / Impression"
                  className="h-8 border-slate-300 text-xs"
                />
              </label>
              <label className="@2xl:col-span-2">
                <span className="mb-1 block text-[11px] font-semibold text-slate-700">
                  Follow-up
                </span>
                <Input
                  type="date"
                  disabled={isLocked}
                  value={followUpDate}
                  onChange={(e) => setFollowUpDate(e.target.value)}
                  className="h-8 border-slate-300 text-xs"
                />
              </label>
            </div>
            <PrescriptionSymptoms care={care} onChange={changeCare} locked={isLocked} />
          </div>

          {/* Primary #1: Tests & Investigations */}
          <PrescriptionTests care={care} onChange={changeCare} locked={isLocked} />

          {/* Primary #2: Therapies & Exercises */}
          <PrescriptionTherapies care={care} onChange={changeCare} locked={isLocked} />

          {/* Optional #3: Medicines (Collapsed by default when empty) */}
          <div className="rounded-xl border border-slate-300 bg-white overflow-hidden shadow-xs text-xs">
            <button
              type="button"
              onClick={() => setShowMedicines((prev) => !prev)}
              className="flex w-full cursor-pointer items-center justify-between gap-2 bg-slate-50 px-3 py-2 text-left hover:bg-slate-100/80"
            >
              <span className="flex items-center gap-1.5 font-bold text-slate-800">
                <Pill className="h-3.5 w-3.5 text-slate-500" />
                Medicines (Optional)
                {items.length > 0 && (
                  <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-800">
                    {items.length}
                  </span>
                )}
              </span>
              <span className="flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                {medicinesExpanded ? (
                  <>
                    Hide <ChevronUp className="h-3.5 w-3.5" />
                  </>
                ) : (
                  <>
                    + Add medicine <ChevronDown className="h-3.5 w-3.5" />
                  </>
                )}
              </span>
            </button>

            {medicinesExpanded && (
              <div className="border-t border-slate-200 p-2.5 space-y-2.5">
                {!isLocked && (
                  <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/60 p-2.5">
                    <div className="relative">
                      <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                      <Input
                        value={medQuery}
                        onChange={(e) => setMedQuery(e.target.value)}
                        placeholder="Search clinic medicine list (optional)..."
                        aria-label="Search medicines"
                        className="h-8 border-slate-300 bg-white pl-8 text-xs"
                      />
                      {(shownMedResults.length > 0 || searchingMeds) && (
                        <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl divide-y divide-slate-100">
                          {searchingMeds ? (
                            <div className="p-2.5 text-slate-500 flex items-center gap-2">
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Searching medicines...
                            </div>
                          ) : (
                            shownMedResults.map((med) => (
                              <button
                                key={med.id}
                                type="button"
                                onClick={() => handlePickCatalogMedicine(med)}
                                className="w-full px-3 py-1.5 text-left hover:bg-indigo-50 flex items-center justify-between cursor-pointer"
                              >
                                <div>
                                  <div className="font-semibold text-slate-900">
                                    {med.brandName}{" "}
                                    {med.strength ? (
                                      <span className="text-slate-500 font-normal">({med.strength})</span>
                                    ) : null}
                                  </div>
                                  {med.genericName && (
                                    <div className="text-[11px] text-slate-500">{med.genericName}</div>
                                  )}
                                </div>
                                <span className="text-[10px] font-semibold text-indigo-600">Select</span>
                              </button>
                            ))
                          )}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 @2xl:grid-cols-[minmax(0,1.4fr)_100px_92px_68px_minmax(0,1fr)_auto]">
                      <Input
                        value={draftBrand}
                        onChange={(e) => {
                          setDraftBrand(e.target.value);
                          setDraftGeneric("");
                          setDraftMasterId(null);
                          setDraftStrength("");
                        }}
                        placeholder="Medicine name *"
                        className="col-span-2 h-8 border-slate-300 bg-white text-xs @2xl:col-span-1"
                      />
                      <RxSuggestionInput
                        value={draftDosage}
                        onChange={setDraftDosage}
                        suggestions={DOSAGE_SUGGESTIONS}
                        popoverTitle="Dosage"
                        placeholder="Dosage"
                        ariaLabel="Draft dosage"
                        className="h-8 border-slate-300 bg-white text-xs"
                      />
                      <RxSuggestionInput
                        value={draftFrequency}
                        onChange={setDraftFrequency}
                        suggestions={FREQUENCY_PRESETS}
                        popoverTitle="Frequency"
                        placeholder="1-0-1"
                        ariaLabel="Draft frequency"
                        className="h-8 border-slate-300 bg-white font-mono text-xs"
                      />
                      <Input
                        type="number"
                        min={1}
                        max={365}
                        value={draftDuration}
                        onChange={(e) => setDraftDuration(Math.max(1, Number(e.target.value) || 1))}
                        placeholder="Days"
                        className="h-8 border-slate-300 bg-white text-xs"
                      />
                      <RxSuggestionInput
                        value={draftInstructions}
                        onChange={setDraftInstructions}
                        suggestions={MEDICINE_INSTRUCTION_SUGGESTIONS}
                        popoverTitle="Instructions"
                        placeholder="Instructions"
                        ariaLabel="Draft instructions"
                        className="col-span-2 h-8 border-slate-300 bg-white text-xs @2xl:col-span-1"
                      />
                      <Button
                        type="button"
                        onClick={handleAddMedicine}
                        size="sm"
                        className="h-8 gap-1 bg-slate-800 px-3 text-xs text-white hover:bg-slate-900"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add
                      </Button>
                    </div>
                  </div>
                )}

                {items.length > 0 && (
                  <ul className="divide-y divide-slate-100">
                    {items.map((item, idx) => (
                      <li key={item.id} className="space-y-1.5 py-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                            #{idx + 1}
                          </span>
                          <span className="font-bold text-slate-900">{item.brandName}</span>
                          {item.strength && <span className="text-slate-500">({item.strength})</span>}
                          {item.genericName && (
                            <span className="truncate text-[11px] text-slate-500">
                              {item.genericName}
                            </span>
                          )}
                          {!isLocked && (
                            <button
                              type="button"
                              onClick={() => setItems((prev) => prev.filter((i) => i.id !== item.id))}
                              className="ml-auto cursor-pointer p-1 text-slate-400 hover:text-rose-600"
                              aria-label={`Remove ${item.brandName}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-3 gap-1.5 @2xl:grid-cols-[7.5rem_7.5rem_4.5rem_minmax(0,1fr)]">
                          <RxSuggestionInput
                            disabled={isLocked}
                            value={item.dosage}
                            onChange={(val) => updateItem(item.id, { dosage: val })}
                            suggestions={DOSAGE_SUGGESTIONS}
                            popoverTitle="Dosage"
                            placeholder="Dosage?"
                            ariaLabel={`Dosage for ${item.brandName}`}
                            className={cn("h-7 text-xs", !item.dosage.trim() && MISSING_RX_FIELD)}
                          />
                          <RxSuggestionInput
                            disabled={isLocked}
                            value={item.frequency}
                            onChange={(val) => updateItem(item.id, { frequency: val })}
                            suggestions={FREQUENCY_PRESETS}
                            popoverTitle="Frequency"
                            placeholder="Frequency?"
                            ariaLabel={`Frequency for ${item.brandName}`}
                            className={cn("h-7 text-xs", !item.frequency.trim() && MISSING_RX_FIELD)}
                          />
                          <Input
                            type="number"
                            min={1}
                            max={365}
                            disabled={isLocked}
                            value={item.durationDays || ""}
                            onChange={(e) =>
                              updateItem(item.id, {
                                durationDays: Math.min(
                                  365,
                                  Math.max(0, parseInt(e.target.value, 10) || 0)
                                ),
                              })
                            }
                            placeholder="Days?"
                            aria-label={`Days for ${item.brandName}`}
                            className={cn("h-7 text-xs", !item.durationDays && MISSING_RX_FIELD)}
                          />
                          <RxSuggestionInput
                            disabled={isLocked}
                            value={item.instructions}
                            onChange={(val) => updateItem(item.id, { instructions: val })}
                            suggestions={MEDICINE_INSTRUCTION_SUGGESTIONS}
                            popoverTitle="Instructions"
                            placeholder="Instructions"
                            ariaLabel={`Instructions for ${item.brandName}`}
                            className="col-span-3 h-7 border-slate-300 text-xs @2xl:col-span-1"
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          <PrescriptionAdvice care={care} onChange={changeCare} locked={isLocked} />
          <PrescriptionStaffNote
            note={staffNote}
            onChange={setStaffNote}
            onNotify={(staff) =>
              notifyStaff(staff, `Prescription handoff for ${patient?.fullName || "Patient"}`)
            }
          />
        </div>

        {/* Previous prescriptions */}
        <div className="h-fit space-y-2.5 rounded-xl border border-slate-300 bg-white p-3 shadow-xs">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <h2 className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
              <Clock className="h-3.5 w-3.5 text-slate-500" />
              History ({history.length})
            </h2>
            {activeRxId && (
              <button
                type="button"
                onClick={startNew}
                className="cursor-pointer text-[11px] font-semibold text-blue-600 hover:underline"
              >
                + New
              </button>
            )}
          </div>

          {history.length === 0 ? (
            <p className="py-4 text-center text-[11px] text-slate-500">
              No previous prescriptions recorded.
            </p>
          ) : (
            <div className="max-h-[520px] space-y-2 overflow-y-auto">
              {history.map((rx) => {
                const rxCare = rx.therapiesJson ?? [];
                const hTests = rxCare.filter((t) => t.itemType === "test");
                const hTherapies = rxCare.filter((t) => t.itemType !== "test");
                const hMeds = rx.itemsJson ?? [];
                const summaryParts = [
                  hTests.length > 0 ? `Tests: ${hTests.map((t) => t.therapyName).join(", ")}` : "",
                  hTherapies.length > 0
                    ? `Therapies: ${hTherapies.map((t) => t.therapyName).join(", ")}`
                    : "",
                  hMeds.length > 0 ? `Rx: ${hMeds.map((m) => m.brandName).join(", ")}` : "",
                ].filter(Boolean);

                return (
                  <div
                    key={rx.id}
                    className={cn(
                      "space-y-1.5 rounded-lg border p-2.5 text-xs",
                      activeRxId === rx.id
                        ? "border-indigo-300 bg-indigo-50/40"
                        : "border-slate-200 bg-slate-50/40"
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <Badge
                        variant={rx.status === "APPROVED" ? "success" : "warning"}
                        className="text-[10px]"
                      >
                        {rx.status}
                      </Badge>
                      <span className="text-[10px] text-slate-500">
                        {new Date(rx.createdAt).toLocaleDateString("en-IN", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })}
                      </span>
                    </div>
                    <div className="truncate font-semibold text-slate-800">
                      {rx.diagnosis || rx.chiefComplaint || "Prescription"}
                    </div>
                    <div className="line-clamp-2 text-[11px] text-slate-500">
                      {summaryParts.join(" · ") || "Advice / Follow-up only"}
                    </div>
                    <div className="flex items-center gap-3 pt-0.5">
                      <button
                        type="button"
                        onClick={() => loadFromHistory(rx)}
                        className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-blue-600 hover:underline"
                      >
                        {rx.status === "APPROVED" && <Copy className="h-3 w-3" />}
                        {rx.status === "APPROVED" ? "Clone" : "Edit Draft"}
                      </button>
                      {rx.status === "APPROVED" && (
                        <button
                          type="button"
                          disabled={sendingId === rx.id}
                          onClick={() => void handleSendWhatsApp(rx.id)}
                          className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline disabled:opacity-60"
                        >
                          {sendingId === rx.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <MessageCircle className="h-3 w-3" />
                          )}
                          WhatsApp
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Print Prescription (Tests, Therapies & Optional Medicines) using Clinic Print Settings */}
      <UniversalPrintModal
        open={printOpen}
        onOpenChange={setPrintOpen}
        templateType="opd_treatment"
        title="Print Prescription"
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
          complaints: [chiefComplaint, ...care.symptoms].filter(Boolean),
          diagnosis: diagnosis || undefined,
          followUp:
            [
              followUpDate && new Date(`${followUpDate}T00:00:00`).toLocaleDateString("en-IN"),
              care.followUpInstructions,
            ]
              .filter(Boolean)
              .join(". ") || undefined,
          advice: care.clinicalAdvice.trim() ? [care.clinicalAdvice.trim()] : [],
          investigations: testItems.map(formatTestLine),
          therapies: therapyItems.map((t) => ({
            therapyName: t.therapyName,
            frequency: t.frequency || undefined,
            duration: t.duration || undefined,
            instructions: t.instructions || undefined,
          })),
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
