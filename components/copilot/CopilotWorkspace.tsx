"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { ContextRail } from "./ContextRail";
import { ClinicalSafetyBanner } from "./ClinicalSafetyBanner";
import {
  DictationWorkspace,
  DictationWorkspaceRef,
  SAMPLE_HINGLISH_NOTE,
} from "./DictationWorkspace";
import { DraftPrescriptionCard } from "./DraftPrescriptionCard";
import {
  DraftInvoiceCard,
  DEFAULT_COPILOT_BILLING_META,
  type CopilotBillingMeta,
} from "./DraftInvoiceCard";
import {
  PatientDraftDetailsCard,
  EMPTY_DRAFT_PATIENT_FORM,
  validateDraftPatientForm,
  type DraftPatientFormValue,
  type AiExtractedPatientFlags,
  type PatientDraftDetailsCardRef,
} from "./PatientDraftDetailsCard";
import { StickyActionBar } from "./StickyActionBar";
import { RxPrintModal } from "./RxPrintModal";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useActiveBranch } from "@/hooks/useActiveBranch";
import {
  Sparkles,
  Mic,
  Send,
  FileText,
  Users,
  Calendar,
  Clock,
  AlertTriangle,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  Loader2,
  Bot,
  User,
  Pill,
  Receipt,
  X,
} from "lucide-react";
import type { AllergyAlert } from "@/modules/ai/copilot/dictation-orchestrator";
import type { GroundedPrescriptionItem } from "@/services/domain/prescription-service";
import type { PrescriptionTherapyItem } from "@/db/schema/prescriptions";
import type { GroundedInvoiceItem } from "@/services/domain/billing-service";
import type { CopilotStreamEvent } from "@/modules/ai/copilot/chat-orchestrator";
import {
  DictationSummaryCard,
  type DictationSummaryData,
} from "./DictationSummaryCard";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp?: string;
  dictationSummary?: DictationSummaryData;
  actionCard?: {
    cardType: "BLOCK_SLOT" | "BOOK_FOLLOWUP" | "NOTIFY_STAFF";
    payload: Record<string, any>;
  };
}

const STARTER_PROMPTS = [
  {
    icon: Users,
    label: "Who is next in today's OPD queue?",
    query: "Who is next in today's OPD queue?",
    color: "text-blue-600 bg-blue-50 border-blue-200 hover:bg-blue-100",
  },
  {
    icon: Calendar,
    label: "Check open appointment slots for tomorrow",
    query: "Check open appointment slots for tomorrow",
    color: "text-emerald-600 bg-emerald-50 border-emerald-200 hover:bg-emerald-100",
  },
  {
    icon: FileText,
    label: "Summarize active patient history & allergies",
    query: "Summarize active patient history and allergies",
    color: "text-amber-700 bg-amber-50 border-amber-200 hover:bg-amber-100",
  },
  {
    icon: Clock,
    label: "Block doctor schedule 2-4 PM today",
    query: "Block doctor schedule 2-4 PM today for emergency surgery",
    color: "text-rose-600 bg-rose-50 border-rose-200 hover:bg-rose-100",
  },
];

export function CopilotWorkspace() {
  const searchParams = useSearchParams();
  const initialPatientId = searchParams.get("patientId") || undefined;
  const initialDoctorId = searchParams.get("doctorId") || undefined;
  const initialAppointmentId = searchParams.get("appointmentId") || undefined;

  // Context State
  const [isLoadingContext, setIsLoadingContext] = React.useState(true);
  const [contextError, setContextError] = React.useState<string | null>(null);
  const [isRailOpen, setIsRailOpen] = React.useState(true);
  const [doctors, setDoctors] = React.useState<any[]>([]);
  const [selectedDoctorId, setSelectedDoctorId] = React.useState<string>("");
  const [queue, setQueue] = React.useState<any[]>([]);
  const [selectedPatient, setSelectedPatient] = React.useState<any | null>(null);
  const [activeAppointmentId, setActiveAppointmentId] = React.useState<string | null>(
    initialAppointmentId || null
  );
  const [capabilities, setCapabilities] = React.useState<any>({
    canApprovePrescription: true,
    isDoctorUser: true,
  });

  // Clinical Draft State
  const [prescriptionId, setPrescriptionId] = React.useState<string | undefined>(undefined);
  const [chiefComplaint, setChiefComplaint] = React.useState("");
  const [symptoms, setSymptoms] = React.useState<string[]>([]);
  const [diagnosis, setDiagnosis] = React.useState("");
  const [followUpDays, setFollowUpDays] = React.useState<number | null>(null);
  const [followUpInstructions, setFollowUpInstructions] = React.useState("");
  const [clinicalAdvice, setClinicalAdvice] = React.useState("");
  const [prescriptionItems, setPrescriptionItems] = React.useState<GroundedPrescriptionItem[]>([]);
  const [therapies, setTherapies] = React.useState<PrescriptionTherapyItem[]>([]);
  const [rawTranscript, setRawTranscript] = React.useState("");
  const [isApproved, setIsApproved] = React.useState(false);

  // Unbound Walk-in Patient Draft State (when dictating without pre-selected patient)
  const [draftPatientDetails, setDraftPatientDetails] = React.useState<DraftPatientFormValue>(
    EMPTY_DRAFT_PATIENT_FORM
  );
  const [aiExtractedPatientFlags, setAiExtractedPatientFlags] =
    React.useState<AiExtractedPatientFlags>({
      fullName: false,
      phone: false,
      gender: false,
      age: false,
    });
  const [showPatientValidationErrors, setShowPatientValidationErrors] = React.useState(false);
  const [isBindingPatient, setIsBindingPatient] = React.useState(false);
  const patientCardRef = React.useRef<PatientDraftDetailsCardRef | null>(null);

  // Billing Draft State
  const [invoiceId, setInvoiceId] = React.useState<string | undefined>(undefined);
  const [invoiceNumber, setInvoiceNumber] = React.useState<string | undefined>(undefined);
  const [invoiceItems, setInvoiceItems] = React.useState<GroundedInvoiceItem[]>([]);
  const [invoiceNotes, setInvoiceNotes] = React.useState("");
  const [billingMeta, setBillingMeta] = React.useState<CopilotBillingMeta>(
    DEFAULT_COPILOT_BILLING_META
  );
  const [draftViewTab, setDraftViewTab] = React.useState<"patient" | "rx" | "bill">("rx");

  // Allergy Alerts
  const [allergyAlerts, setAllergyAlerts] = React.useState<AllergyAlert[]>([]);

  // Action Bar & Recording Status
  const [isDictating, setIsDictating] = React.useState(false);
  const [isRecordingState, setIsRecordingState] = React.useState(false);
  const [dictationStatus, setDictationStatus] = React.useState<string>("");
  const [isSaving, setIsSaving] = React.useState(false);
  const [isApproving, setIsApproving] = React.useState(false);
  const [showPrintModal, setShowPrintModal] = React.useState(false);
  const [saveSummaryToWorkup, setSaveSummaryToWorkup] = React.useState(true);
  const [savedWorkupId, setSavedWorkupId] = React.useState<string | null>(null);
  const [isSavingWorkup, setIsSavingWorkup] = React.useState(false);

  // In-App Toast Notification
  const [toastNotification, setToastNotification] = React.useState<{
    type: "error" | "success" | "warning";
    message: string;
  } | null>(null);

  React.useEffect(() => {
    if (toastNotification) {
      const timer = setTimeout(() => setToastNotification(null), 6000);
      return () => clearTimeout(timer);
    }
  }, [toastNotification]);

  // Chat & Streaming State
  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [isStreaming, setIsStreaming] = React.useState(false);
  const [chatStatusMessage, setChatStatusMessage] = React.useState<string | null>(null);
  const [confirmingAction, setConfirmingAction] = React.useState<string | null>(null);

  // Integrated Bottom Composer State
  const [composerText, setComposerText] = React.useState("");
  const [composerMode, setComposerMode] = React.useState<"dictation" | "chat">("dictation");

  const dictationRef = React.useRef<DictationWorkspaceRef | null>(null);
  const messagesEndRef = React.useRef<HTMLDivElement | null>(null);
  const { activeBranchId } = useActiveBranch();

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  React.useEffect(() => {
    if (messages.length > 0 || isStreaming || isDictating) {
      scrollToBottom();
    }
  }, [messages, isStreaming, isDictating, chatStatusMessage]);

  const activeAppointmentIdRef = React.useRef<string | null>(initialAppointmentId || null);
  React.useEffect(() => {
    activeAppointmentIdRef.current = activeAppointmentId;
  }, [activeAppointmentId]);

  // Load clinic encounter context
  const loadContext = React.useCallback(
    async (patientId?: string, doctorId?: string, appointmentId?: string | null) => {
      try {
        setIsLoadingContext(true);
        setContextError(null);
        const params = new URLSearchParams();
        if (patientId) params.set("patientId", patientId);
        if (doctorId) params.set("doctorId", doctorId);
        if (activeBranchId) params.set("branchId", activeBranchId);
        const effectiveAppointmentId =
          appointmentId !== undefined ? appointmentId : activeAppointmentIdRef.current;
        if (effectiveAppointmentId) params.set("appointmentId", effectiveAppointmentId);

        const res = await fetch(`/api/crm/copilot/context?${params.toString()}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          throw new Error(data.error || "Failed to load copilot context");
        }

        setDoctors(data.doctors || []);
        setQueue(data.todayQueue || []);
        if (patientId || effectiveAppointmentId) {
          setSelectedPatient(data.selectedPatient || null);
        } else {
          setSelectedPatient(null);
        }
        if (data.capabilities) setCapabilities(data.capabilities);

        // Resolve active doctor
        if (doctorId) {
          setSelectedDoctorId(doctorId);
        } else if (data.linkedDoctorId) {
          setSelectedDoctorId(data.linkedDoctorId);
        } else if (data.doctors && data.doctors.length > 0) {
          setSelectedDoctorId(data.doctors[0].id);
        }
      } catch (err: any) {
        console.error("Context load error:", err);
        setContextError(err.message || "Failed to load clinic copilot context.");
      } finally {
        setIsLoadingContext(false);
      }
    },
    [activeBranchId]
  );

  React.useEffect(() => {
    loadContext(initialPatientId, initialDoctorId, initialAppointmentId || null);
  }, [loadContext, initialPatientId, initialDoctorId, initialAppointmentId]);

  const resolveEffectiveDoctorId = React.useCallback(() => {
    if (selectedDoctorId && selectedDoctorId !== "all") {
      return selectedDoctorId;
    }
    return doctors[0]?.id || "";
  }, [selectedDoctorId, doctors]);

  const resetDraftPatientForm = React.useCallback(() => {
    setDraftPatientDetails(EMPTY_DRAFT_PATIENT_FORM);
    setAiExtractedPatientFlags({ fullName: false, phone: false, gender: false, age: false });
    setShowPatientValidationErrors(false);
  }, []);

  const applyDictationResponse = React.useCallback(
    (data: any) => {
      setPrescriptionId(data.prescription?.id || undefined);
      setChiefComplaint(data.extraction?.chiefComplaint || "");
      setSymptoms(Array.isArray(data.extraction?.symptoms) ? data.extraction.symptoms : []);
      setDiagnosis(data.extraction?.diagnosis || "");
      setFollowUpDays(data.extraction?.followUpDays ?? null);
      setFollowUpInstructions(data.extraction?.followUpInstructions || "");
      setClinicalAdvice(data.extraction?.clinicalAdvice || "");
      setPrescriptionItems(data.groundedMedicines || []);
      setTherapies(
        Array.isArray(data.extraction?.therapies)
          ? data.extraction.therapies.map((t: any) => ({
              therapyName: t.therapyName || "",
              frequency: t.frequency || "",
              duration: t.duration || "",
              instructions: t.instructions || "",
            }))
          : []
      );
      setRawTranscript(data.extraction?.transcript || "");
      setIsApproved(false);

      setInvoiceId(data.invoice?.id || undefined);
      setInvoiceNumber(data.invoice?.invoiceNumber || undefined);
      setInvoiceItems(data.groundedBillableItems || []);
      setInvoiceNotes(
        data.invoice?.notes ??
          data.extraction?.billingHints?.notes ??
          data.draftInvoiceNotes ??
          ""
      );
      const hints = data.extraction?.billingHints;
      setBillingMeta({
        ...DEFAULT_COPILOT_BILLING_META,
        ...(hints?.paymentMode
          ? { paymentMode: hints.paymentMode, paymentOption: "full" as const }
          : {}),
        ...(typeof hints?.discountAmount === "number" && hints.discountAmount > 0
          ? { discountTotal: hints.discountAmount }
          : {}),
      });

      setAllergyAlerts(data.allergyAlerts || []);

      if (!selectedPatient) {
        const pd = data.patientDetails || data.extraction?.patientDetails || {};
        const nextPatientForm: DraftPatientFormValue = {
          fullName: pd.fullName || "",
          phone: pd.phone || "",
          gender: pd.gender === "male" || pd.gender === "female" || pd.gender === "other" ? pd.gender : "",
          age: pd.age !== null && pd.age !== undefined ? String(pd.age) : "",
          dateOfBirth: pd.dateOfBirth || "",
          email: pd.email || "",
          bloodGroup: pd.bloodGroup || "",
          address: pd.address || "",
          city: pd.city || "",
          pincode: pd.pincode || "",
          allergies: Array.isArray(pd.allergies) ? pd.allergies : [],
          chronicConditions: Array.isArray(pd.chronicConditions) ? pd.chronicConditions : [],
          emergencyContactName: pd.emergencyContactName || "",
          emergencyContactPhone: pd.emergencyContactPhone || "",
          referralSource: pd.referralSource || "",
          referringDoctorName: pd.referringDoctorName || "",
        };
        setDraftPatientDetails(nextPatientForm);
        setAiExtractedPatientFlags({
          fullName: Boolean(pd.fullName),
          phone: Boolean(pd.phone),
          gender: pd.gender === "male" || pd.gender === "female" || pd.gender === "other",
          age: pd.age !== null && pd.age !== undefined,
          dateOfBirth: Boolean(pd.dateOfBirth),
          email: Boolean(pd.email),
          bloodGroup: Boolean(pd.bloodGroup),
          address: Boolean(pd.address),
          city: Boolean(pd.city),
          pincode: Boolean(pd.pincode),
          allergies: Array.isArray(pd.allergies) && pd.allergies.length > 0,
          chronicConditions:
            Array.isArray(pd.chronicConditions) && pd.chronicConditions.length > 0,
          emergencyContactName: Boolean(pd.emergencyContactName),
          emergencyContactPhone: Boolean(pd.emergencyContactPhone),
          referralSource: Boolean(pd.referralSource),
          referringDoctorName: Boolean(pd.referringDoctorName),
        });
        setShowPatientValidationErrors(false);
        const validation = validateDraftPatientForm(nextPatientForm);
        setDraftViewTab(validation.isValid ? "rx" : "patient");
      } else {
        setDraftViewTab("rx");
      }
      setSavedWorkupId(null);
    },
    [selectedPatient]
  );

  const buildDictationSummaryFromResponse = React.useCallback(
    (data: any): DictationSummaryData => {
      const ext = data.extraction || {};
      const meds = Array.isArray(data.groundedMedicines)
        ? data.groundedMedicines
        : Array.isArray(ext.medicines)
        ? ext.medicines
        : [];
      const bills = Array.isArray(data.groundedBillableItems)
        ? data.groundedBillableItems
        : [];
      return {
        transcript: ext.transcript || data.rawTranscript || "",
        chiefComplaint: ext.chiefComplaint || null,
        symptoms: Array.isArray(ext.symptoms) ? ext.symptoms : [],
        diagnosis: ext.diagnosis || null,
        medicines: meds.map((m: any) => ({
          brandName: m.brandName || m.spokenName || "Medicine",
          genericName: m.genericName || null,
          dosage: m.dosage || "",
          frequency: m.frequency || "",
          durationDays: m.durationDays,
          instructions: m.instructions || "",
        })),
        therapies: Array.isArray(ext.therapies) ? ext.therapies : [],
        billableItems: bills.map((b: any) => ({
          description: b.description || b.spokenServiceName || "Service",
          quantity: b.quantity || 1,
          amount: typeof b.amount === "number" ? b.amount : undefined,
        })),
        clinicalAdvice: ext.clinicalAdvice || null,
        followUpDays: typeof ext.followUpDays === "number" ? ext.followUpDays : null,
        followUpInstructions: ext.followUpInstructions || null,
        missingInfoWarnings: Array.isArray(ext.missingInfoWarnings)
          ? ext.missingInfoWarnings
          : [],
        capturedAt: new Date().toISOString(),
      };
    },
    []
  );

  const saveWorkupSummaryToPatientRecord = React.useCallback(
    async (status: "DRAFT" | "FINALIZED", overridePatientId?: string): Promise<string | null> => {
      const targetPatientId = overridePatientId || selectedPatient?.id;
      if (!targetPatientId) return null;

      setIsSavingWorkup(true);
      try {
        let followUpDateStr: string | null = null;
        if (followUpDays && followUpDays > 0) {
          const d = new Date();
          d.setDate(d.getDate() + followUpDays);
          followUpDateStr = d.toISOString().slice(0, 10);
        }

        const res = await fetch("/api/crm/copilot/workup-summary", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            workupId: savedWorkupId,
            patientId: targetPatientId,
            doctorId: resolveEffectiveDoctorId(),
            appointmentId: activeAppointmentId,
            chiefComplaint: chiefComplaint || null,
            symptoms,
            diagnosis: diagnosis || null,
            rawTranscript: rawTranscript || null,
            clinicalAdvice: clinicalAdvice || null,
            followUpInstructions: followUpInstructions || null,
            followUpDate: followUpDateStr,
            medicines: prescriptionItems.map((m) => ({
              brandName: m.brandName,
              genericName: m.genericName,
              dosage: m.dosage,
              frequency: m.frequency,
              durationDays: m.durationDays,
              instructions: m.instructions,
            })),
            therapies,
            billableItems: invoiceItems.map((b) => ({
              description: b.description,
              quantity: b.quantity,
              amount: b.amount,
            })),
            status,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.success) {
          throw new Error(json.error || "Failed to save Medical Workup summary");
        }
        const id = json.consultation?.id || null;
        if (id) setSavedWorkupId(id);
        return id;
      } catch (err: any) {
        setToastNotification({
          type: "error",
          message: err.message || "Could not save Medical Workup summary",
        });
        return null;
      } finally {
        setIsSavingWorkup(false);
      }
    },
    [
      selectedPatient?.id,
      followUpDays,
      savedWorkupId,
      resolveEffectiveDoctorId,
      activeAppointmentId,
      chiefComplaint,
      symptoms,
      diagnosis,
      rawTranscript,
      clinicalAdvice,
      followUpInstructions,
      prescriptionItems,
      therapies,
      invoiceItems,
    ]
  );

  // Bind an unbound dictated draft to an existing patient or newly registered walk-in patient
  const bindUnboundDraftToPatient = React.useCallback(
    async (options?: { existingPatientId?: string; appointmentId?: string | null }) => {
      const effectiveDoctorId = resolveEffectiveDoctorId();
      if (!effectiveDoctorId) {
        setToastNotification({
          type: "warning",
          message: "No active doctor profile available to save this consultation.",
        });
        return null;
      }

      if (!options?.existingPatientId) {
        const validation = validateDraftPatientForm(draftPatientDetails);
        if (!validation.isValid) {
          setDraftViewTab("patient");
          setShowPatientValidationErrors(true);
          window.setTimeout(() => {
            patientCardRef.current?.focusFirstInvalid();
          }, 50);
          setToastNotification({
            type: "warning",
            message: "Please complete the required patient fields (*) before saving or approving.",
          });
          return null;
        }
      }

      setIsBindingPatient(true);
      try {
        let followUpDate: string | null = null;
        if (followUpDays && followUpDays > 0) {
          const d = new Date();
          d.setDate(d.getDate() + followUpDays);
          followUpDate = d.toISOString();
        }

        const payload = {
          doctorId: effectiveDoctorId,
          existingPatientId: options?.existingPatientId || undefined,
          patientDetails: options?.existingPatientId
            ? undefined
            : {
                fullName: draftPatientDetails.fullName.trim(),
                phone: draftPatientDetails.phone.trim(),
                gender: draftPatientDetails.gender,
                age: draftPatientDetails.age.trim() ? Number(draftPatientDetails.age) : null,
                dateOfBirth: draftPatientDetails.dateOfBirth || null,
                email: draftPatientDetails.email.trim() || null,
                bloodGroup: draftPatientDetails.bloodGroup || null,
                address: draftPatientDetails.address.trim() || null,
                city: draftPatientDetails.city.trim() || null,
                pincode: draftPatientDetails.pincode.trim() || null,
                allergies: draftPatientDetails.allergies,
                chronicConditions: draftPatientDetails.chronicConditions,
                emergencyContactName: draftPatientDetails.emergencyContactName.trim() || null,
                emergencyContactPhone: draftPatientDetails.emergencyContactPhone.trim() || null,
                referralSource: draftPatientDetails.referralSource || null,
                referringDoctorName: draftPatientDetails.referringDoctorName.trim() || null,
              },
          appointmentId:
            options?.appointmentId !== undefined ? options.appointmentId : activeAppointmentId,
          rawTranscript,
          chiefComplaint: chiefComplaint || null,
          symptoms,
          diagnosis: diagnosis || null,
          followUpDate,
          followUpInstructions: followUpInstructions || null,
          clinicalAdvice: clinicalAdvice || null,
          prescriptionItems,
          therapies,
          invoiceItems,
          invoiceNotes: invoiceNotes || null,
          saveSummaryToWorkup,
          workupId: savedWorkupId,
        };

        const res = await fetch("/api/crm/copilot/bind-drafts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || "Failed to bind patient details to consultation draft");
        }

        setSelectedPatient(data.patient);
        setPrescriptionId(data.prescription?.id || undefined);
        setInvoiceId(data.invoice?.id || undefined);
        setInvoiceNumber(data.invoice?.invoiceNumber || undefined);
        setPrescriptionItems(data.groundedMedicines || prescriptionItems);
        setInvoiceItems(data.groundedBillableItems || invoiceItems);
        setAllergyAlerts(data.allergyAlerts || []);
        if (data.workup?.id) {
          setSavedWorkupId(data.workup.id);
        }
        setShowPatientValidationErrors(false);

        loadContext(data.patient.id, selectedDoctorId, options?.appointmentId);

        return {
          patient: data.patient,
          prescriptionId: data.prescription?.id as string | undefined,
          invoiceId: data.invoice?.id as string | undefined,
          allergyAlerts: (data.allergyAlerts || []) as AllergyAlert[],
        };
      } catch (err: any) {
        setToastNotification({
          type: "error",
          message: err.message || "Could not save patient details.",
        });
        return null;
      } finally {
        setIsBindingPatient(false);
      }
    },
    [
      resolveEffectiveDoctorId,
      draftPatientDetails,
      followUpDays,
      activeAppointmentId,
      rawTranscript,
      chiefComplaint,
      diagnosis,
      prescriptionItems,
      invoiceItems,
      invoiceNotes,
      loadContext,
      selectedDoctorId,
    ]
  );

  // Handle switching patient from queue or directory
  const handleSelectPatient = async (patientId: string, appointmentId?: string) => {
    const hasUnboundDrafts = Boolean(
      !selectedPatient &&
        !prescriptionId &&
        (prescriptionItems.length > 0 || invoiceItems.length > 0 || chiefComplaint || diagnosis)
    );

    if (patientId && hasUnboundDrafts) {
      setActiveAppointmentId(appointmentId || null);
      await bindUnboundDraftToPatient({
        existingPatientId: patientId,
        appointmentId: appointmentId || null,
      });
      return;
    }

    const nextAppointmentId = appointmentId || null;
    activeAppointmentIdRef.current = nextAppointmentId;
    setActiveAppointmentId(nextAppointmentId);
    setPrescriptionItems([]);
    setInvoiceItems([]);
    setPrescriptionId(undefined);
    setInvoiceId(undefined);
    setInvoiceNumber(undefined);
    setAllergyAlerts([]);
    setChiefComplaint("");
    setSymptoms([]);
    setDiagnosis("");
    setFollowUpDays(null);
    setFollowUpInstructions("");
    setClinicalAdvice("");
    setTherapies([]);
    setBillingMeta(DEFAULT_COPILOT_BILLING_META);
    setRawTranscript("");
    setIsApproved(false);
    setSavedWorkupId(null);
    setSaveSummaryToWorkup(true);
    resetDraftPatientForm();

    if (!patientId) {
      setSelectedPatient(null);
      return;
    }
    loadContext(patientId, selectedDoctorId, appointmentId);
  };

  const handleRecordingChange = React.useCallback((recording: boolean) => {
    setIsRecordingState(recording);
    if (recording) {
      setIsRailOpen(false);
    }
  }, []);

  // Handle audio dictation (works with OR without a pre-selected patient)
  const handleDictateAudio = async (audioBlob: Blob) => {
    const effectiveDoctorId = resolveEffectiveDoctorId();
    if (!effectiveDoctorId) {
      setToastNotification({
        type: "warning",
        message: "No active doctor profile found in this clinic.",
      });
      return;
    }

    setIsRailOpen(false);
    setIsDictating(true);
    setDictationStatus("Transcribing consultation audio & grounding clinical formulary...");

    // Record entry into the unified stream
    setMessages((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        role: "user",
        content: selectedPatient
          ? `🎙️ Voice Dictation recorded for ${selectedPatient.fullName}.`
          : `🎙️ Voice Dictation recorded (Walk-in / Quick Mode).`,
      },
    ]);

    try {
      const formData = new FormData();
      formData.append("audio", audioBlob, "dictation.webm");
      formData.append("doctorId", effectiveDoctorId);
      if (selectedPatient?.id) {
        formData.append("patientId", selectedPatient.id);
      }
      if (activeAppointmentId) formData.append("appointmentId", activeAppointmentId);

      const res = await fetch("/api/crm/copilot/dictate", {
        method: "POST",
        body: formData,
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Dictation extraction failed");
      }

      applyDictationResponse(data);

      const summaryCard = buildDictationSummaryFromResponse(data);
      const rxCount = data.groundedMedicines?.length || 0;
      const billSuffix = data.invoice?.invoiceNumber
        ? ` and Draft Invoice #${data.invoice.invoiceNumber}`
        : ` and ${data.groundedBillableItems?.length || 0} billable item(s)`;
      const patientNote = data.requiresPatientBinding
        ? " Fill or verify the required patient details (*) below before saving or approving."
        : " Verify dosages and details below.";

      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: `✅ Voice consultation transcribed and grounded against master formulary. Generated Draft Prescription (${rxCount} medications)${billSuffix}.${patientNote}`,
          dictationSummary: summaryCard,
        },
      ]);
    } catch (err: any) {
      setToastNotification({
        type: "error",
        message: `Audio dictation failed: ${err.message}`,
      });
    } finally {
      setIsDictating(false);
      setDictationStatus("");
    }
  };

  // Handle text dictation (works with OR without a pre-selected patient)
  const handleDictateText = async (text: string): Promise<DictationSummaryData | null> => {
    const effectiveDoctorId = resolveEffectiveDoctorId();
    if (!effectiveDoctorId) {
      setToastNotification({
        type: "warning",
        message: "No active doctor profile found in this clinic.",
      });
      return null;
    }

    setIsRailOpen(false);
    setIsDictating(true);
    setDictationStatus("Analyzing clinical notes & matching formulary...");

    try {
      const res = await fetch("/api/crm/copilot/dictate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          doctorId: effectiveDoctorId,
          patientId: selectedPatient?.id || undefined,
          appointmentId: activeAppointmentId || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Text dictation extraction failed");
      }

      applyDictationResponse(data);
      return buildDictationSummaryFromResponse(data);
    } catch (err: any) {
      setToastNotification({
        type: "error",
        message: `Dictation extraction failed: ${err.message}`,
      });
      return null;
    } finally {
      setIsDictating(false);
      setDictationStatus("");
    }
  };

  // Handle Assistant Chat Streaming
  const handleSendMessage = async (textToSend?: string) => {
    const text = (textToSend || composerText).trim();
    if (!text || isStreaming) return;

    setComposerText("");
    const userMsgId = crypto.randomUUID();
    const assistantMsgId = crypto.randomUUID();

    const newMessages: ChatMessage[] = [
      ...messages,
      { id: userMsgId, role: "user", content: text },
      { id: assistantMsgId, role: "assistant", content: "" },
    ];
    setMessages(newMessages);
    setIsStreaming(true);
    setChatStatusMessage("Connecting to Clinical Copilot Engine...");

    try {
      const response = await fetch("/api/crm/copilot/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          patientId: selectedPatient?.id || undefined,
          appointmentId: activeAppointmentId || undefined,
          doctorId: selectedDoctorId || undefined,
          history: messages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || `HTTP error ${response.status}`);
      }

      if (!response.body) throw new Error("No response body received");

      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const event: CopilotStreamEvent = JSON.parse(line);

            if (event.type === "status") {
              setChatStatusMessage(event.status);
            } else if (event.type === "token") {
              setMessages((prev) =>
                prev.map((msg) =>
                  msg.id === assistantMsgId
                    ? { ...msg, content: msg.content + event.text }
                    : msg
                )
              );
            } else if (event.type === "action_card") {
              setMessages((prev) =>
                prev.map((msg) =>
                  msg.id === assistantMsgId
                    ? {
                        ...msg,
                        actionCard: {
                          cardType: event.cardType,
                          payload: event.payload,
                        },
                      }
                    : msg
                )
              );
            } else if (event.type === "error") {
              setMessages((prev) =>
                prev.map((msg) =>
                  msg.id === assistantMsgId
                    ? { ...msg, content: msg.content + `\n\n⚠️ Error: ${event.message}` }
                    : msg
                )
              );
            }
          } catch (e) {
            // ignore non-json line
          }
        }
      }
    } catch (err: any) {
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === assistantMsgId
            ? { ...msg, content: `Error: ${err?.message || "Failed to reach copilot"}` }
            : msg
        )
      );
    } finally {
      setIsStreaming(false);
      setChatStatusMessage(null);
    }
  };

  // Handle interactive action card confirmations (Block slot / Followup / Notify staff)
  const handleConfirmAction = async (
    msgId: string,
    cardType: "BLOCK_SLOT" | "BOOK_FOLLOWUP" | "NOTIFY_STAFF",
    payload: Record<string, any>
  ) => {
    setConfirmingAction(msgId);
    try {
      let body: any;
      if (cardType === "BLOCK_SLOT") {
        body = {
          action: "CONFIRM_BLOCK_SLOT",
          doctorId: payload.doctorId,
          startAt: payload.startAt,
          endAt: payload.endAt,
          reason: payload.reason,
          notifyAffectedPatients: true,
        };
      } else if (cardType === "NOTIFY_STAFF") {
        body = {
          action: "CONFIRM_NOTIFY_STAFF",
          recipientUserIds: payload.recipientUserIds,
          message: payload.message,
          sourcePage: payload.sourcePage || "Doctor AI Copilot",
          sourcePath: payload.sourcePath || "/dashboard/copilot",
          patientId: payload.patientId ?? null,
          patientName: payload.patientName ?? null,
          patientUhid: payload.patientUhid ?? null,
          patientPhone: payload.patientPhone ?? null,
          appointmentId: payload.appointmentId ?? null,
          metadataJson: payload.metadataJson ?? {},
        };
      } else {
        body = {
          action: "CONFIRM_BOOK_FOLLOWUP",
          patientId: payload.patientId,
          doctorId: payload.doctorId,
          department: payload.department,
          appointmentDate: payload.appointmentDate,
          timeSlot: payload.timeSlot,
          chiefComplaints: payload.chiefComplaints,
        };
      }

      const res = await fetch("/api/crm/copilot/actions/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const resData = await res.json();
      if (!res.ok || !resData.success) {
        throw new Error(resData.error || "Action confirmation failed");
      }

      setMessages((prev) =>
        prev.map((m) => {
          if (m.id === msgId && m.actionCard) {
            return {
              ...m,
              actionCard: {
                ...m.actionCard,
                payload: {
                  ...m.actionCard.payload,
                  isConfirmed: true,
                  result: resData.result || resData.appointment,
                },
              },
            };
          }
          return m;
        })
      );

      loadContext(selectedPatient?.id, selectedDoctorId);
    } catch (err: any) {
      setToastNotification({
        type: "error",
        message: `Confirmation failed: ${err.message}`,
      });
    } finally {
      setConfirmingAction(null);
    }
  };

  // Handle Composer submission (Smart Routing: Dictation vs Query)
  const handleComposerSubmit = async () => {
    const text = composerText.trim();
    if (!text || isStreaming || isDictating) return;

    setComposerText("");

    const isClinicalDictation =
      composerMode === "dictation" ||
      /\b(rx|tab|tablet|cap|capsule|syrup|inj|mg|tds|od|bd|sos|fever|cough|pain|bp|diagnos|provisional|prescrib|charge)\b/i.test(
        text
      );

    if (isClinicalDictation) {
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "user",
          content: `📝 Clinical Consultation Note:\n${text}`,
        },
      ]);
      const summaryCard = await handleDictateText(text);
      if (summaryCard) {
        setMessages((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            role: "assistant",
            content: `✅ Analyzed clinical notes and grounded formulary against hospital master catalog. Generated Draft Prescription and OPD Invoice${
              selectedPatient
                ? ` for ${selectedPatient.fullName}.`
                : ". Complete or verify the required patient details (*) below before saving or approving."
            }`,
            dictationSummary: summaryCard,
          },
        ]);
      }
    } else {
      await handleSendMessage(text);
    }
  };

  // Handle loading sample visit note (works even without a pre-selected patient)
  const handleLoadSampleVisit = async () => {
    setComposerText("");
    setMessages((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        role: "user",
        content: `📝 Sample Hinglish Consultation Note:\n${SAMPLE_HINGLISH_NOTE}`,
      },
    ]);
    const summaryCard = await handleDictateText(SAMPLE_HINGLISH_NOTE);
    if (summaryCard) {
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: `✅ Sample Hinglish consultation extracted. Grounded Tab Dolo 650, Tab Pantocid 40, Tab Augmentin 625, and CBC / Dengue NS1 tariffs. Review the draft cards below.`,
          dictationSummary: summaryCard,
        },
      ]);
    }
  };

  // Handle saving drafts
  const handleSaveDraft = async () => {
    if (!hasDrafts) return;

    if (!prescriptionId && !invoiceId && !selectedPatient) {
      const bound = await bindUnboundDraftToPatient();
      if (bound) {
        setToastNotification({
          type: "success",
          message: `Draft saved & linked to ${bound.patient.fullName} (${bound.patient.uhid}).`,
        });
      }
      return;
    }

    if (!prescriptionId && !invoiceId) return;

    setIsSaving(true);
    try {
      let followUpDate: string | undefined;
      if (followUpDays && followUpDays > 0) {
        const d = new Date();
        d.setDate(d.getDate() + followUpDays);
        followUpDate = d.toISOString();
      }

      const res = await fetch("/api/crm/copilot/drafts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prescriptionId,
          prescriptionUpdates: {
            chiefComplaint,
            symptomsJson: symptoms,
            diagnosis,
            items: prescriptionItems,
            therapiesJson: therapies,
            advice: clinicalAdvice || null,
            followUpDate,
            followUpInstructions: followUpInstructions || null,
          },
          invoiceId,
          invoiceUpdates: {
            items: invoiceItems,
            notes: invoiceNotes,
            discountTotal: String(billingMeta.discountTotal || 0),
          },
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to save drafts");
      }
      if (saveSummaryToWorkup && selectedPatient?.id) {
        await saveWorkupSummaryToPatientRecord("DRAFT", selectedPatient.id);
      }
      setToastNotification({
        type: "success",
        message: saveSummaryToWorkup
          ? "Clinical draft & Medical Workup summary saved."
          : "Clinical draft changes saved.",
      });
    } catch (err: any) {
      setToastNotification({
        type: "error",
        message: `Save failed: ${err.message}`,
      });
    } finally {
      setIsSaving(false);
    }
  };

  // Handle clinical approval
  const handleApprove = async () => {
    if (!hasDrafts) return;

    let targetPrescriptionId = prescriptionId;
    let targetInvoiceId = invoiceId;
    let targetPatientId = selectedPatient?.id;

    if (!targetPrescriptionId && !selectedPatient) {
      const bound = await bindUnboundDraftToPatient();
      if (!bound || !bound.prescriptionId) return;

      // Safety Gate: Pause approval if binding to an existing patient surfaced allergy conflicts
      if (bound.allergyAlerts.length > 0) {
        setToastNotification({
          type: "warning",
          message:
            "Patient linked & draft saved — CRITICAL ALLERGY ALERT detected! Review highlighted medications before approving.",
        });
        return;
      }

      targetPrescriptionId = bound.prescriptionId;
      targetInvoiceId = bound.invoiceId;
      targetPatientId = bound.patient?.id;
    }

    if (!targetPrescriptionId) return;

    setIsApproving(true);
    try {
      // Save latest edits if already persisted
      if (prescriptionId) {
        await handleSaveDraft();
      }

      const res = await fetch("/api/crm/copilot/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prescriptionId: targetPrescriptionId,
          invoiceId: targetInvoiceId,
          issueInvoiceNow: !capabilities.isDoctorUser,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Prescription approval failed");
      }

      if (saveSummaryToWorkup && targetPatientId) {
        await saveWorkupSummaryToPatientRecord("FINALIZED", targetPatientId);
      }

      setIsApproved(true);
      setShowPrintModal(true);
      loadContext(selectedPatient?.id, selectedDoctorId);
    } catch (err: any) {
      setToastNotification({
        type: "error",
        message: `Approval error: ${err.message}`,
      });
    } finally {
      setIsApproving(false);
    }
  };

  // Reset encounter back to welcoming hero
  const handleResetConsultation = () => {
    setPrescriptionId(undefined);
    setPrescriptionItems([]);
    setInvoiceId(undefined);
    setInvoiceNumber(undefined);
    setInvoiceItems([]);
    setChiefComplaint("");
    setDiagnosis("");
    setRawTranscript("");
    setAllergyAlerts([]);
    setMessages([]);
    setIsApproved(false);
    setSavedWorkupId(null);
    setSaveSummaryToWorkup(true);
    setComposerText("");
    resetDraftPatientForm();
  };

  const handleOpenPrintModal = () => {
    if (!selectedPatient) {
      const validation = validateDraftPatientForm(draftPatientDetails);
      if (!validation.isValid) {
        setDraftViewTab("patient");
        setShowPatientValidationErrors(true);
        window.setTimeout(() => {
          patientCardRef.current?.focusFirstInvalid();
        }, 50);
        setToastNotification({
          type: "warning",
          message: "Complete required patient details (*) before printing prescription.",
        });
        return;
      }
    }
    setShowPrintModal(true);
  };

  const activeDoctorObj = doctors.find((d) => d.id === selectedDoctorId) || doctors[0] || null;
  const hasDrafts = Boolean(
    prescriptionId ||
      prescriptionItems.length > 0 ||
      invoiceItems.length > 0 ||
      chiefComplaint.trim() ||
      diagnosis.trim()
  );
  const hasEncounterStarted = hasDrafts || messages.length > 0 || isDictating;
  const patientDraftValidation = React.useMemo(
    () => validateDraftPatientForm(draftPatientDetails),
    [draftPatientDetails]
  );
  const printablePatient = React.useMemo(() => {
    if (selectedPatient) return selectedPatient;
    if (!draftPatientDetails.fullName.trim()) return null;
    return {
      fullName: draftPatientDetails.fullName.trim(),
      uhid: "DRAFT",
      age: draftPatientDetails.age.trim() ? Number(draftPatientDetails.age) : null,
      gender: draftPatientDetails.gender || "—",
      phone: draftPatientDetails.phone.trim(),
    };
  }, [selectedPatient, draftPatientDetails]);

  return (
    <div className="flex flex-col lg:flex-row flex-1 h-full min-h-0 overflow-hidden bg-slate-100 w-full min-w-0">
      {/* Left Rail: OPD Queue & Selected Patient Snapshot (Collapsible) */}
      {isRailOpen && (
        <ContextRail
          doctors={doctors}
          selectedDoctorId={selectedDoctorId}
          onSelectDoctor={(docId) => {
            setSelectedDoctorId(docId);
            loadContext(selectedPatient?.id, docId, selectedPatient ? activeAppointmentId : null);
          }}
          queue={queue}
          selectedPatient={selectedPatient}
          onSelectPatient={handleSelectPatient}
          isLoading={isLoadingContext}
        />
      )}

      {/* Main Unified Canvas Area */}
      <div className="flex-1 flex flex-col min-w-0 max-w-full overflow-hidden bg-white">
        {/* Top Header Bar */}
        <div className="px-4 py-2 border-b border-slate-200 bg-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsRailOpen((v) => !v)}
              className="h-7 text-[11px] gap-1.5 border-slate-200 text-slate-700 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
              title={isRailOpen ? "Hide patient & queue rail" : "Show patient & queue rail"}
            >
              <Users className="h-3.5 w-3.5 text-[#2563EB]" />
              <span className="hidden sm:inline">{isRailOpen ? "Hide Queue" : "Patients & Queue"}</span>
              {queue.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-blue-100 text-blue-800 text-[10px] font-bold">
                  {queue.length}
                </span>
              )}
            </Button>

            <div className="h-4 w-px bg-slate-200 hidden sm:block" />

            <div className="flex items-center gap-2">
              <div className="h-6 w-6 rounded-md bg-[#2563EB]/10 text-[#2563EB] flex items-center justify-center">
                <Sparkles className="h-3.5 w-3.5" />
              </div>
              <div className="flex items-center gap-1.5">
                <h1 className="text-xs font-bold text-slate-800">Doctor AI Copilot</h1>
                {selectedPatient ? (
                  <span className="text-[10px] font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                    {selectedPatient.fullName} ({selectedPatient.uhid})
                  </span>
                ) : hasDrafts ? (
                  <span
                    className={cn(
                      "text-[10px] font-semibold px-2 py-0.5 rounded-full border",
                      patientDraftValidation.isValid
                        ? "text-emerald-800 bg-emerald-50 border-emerald-200"
                        : "text-amber-800 bg-amber-50 border-amber-200"
                    )}
                  >
                    Walk-in Draft ({patientDraftValidation.isValid ? "Details Ready" : "Details Required"})
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {hasEncounterStarted && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleResetConsultation}
                className="h-7 text-[11px] gap-1 text-slate-500 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
                title="Start a fresh consultation encounter"
              >
                <RotateCcw className="h-3 w-3" />
                <span className="hidden sm:inline">New Consultation</span>
              </Button>
            )}

            <div className="flex items-center gap-1.5 text-[11px] text-slate-600 bg-slate-50 border border-slate-200/80 px-2.5 py-1 rounded-md">
              <span className="text-slate-400">Desk:</span>
              <strong className="text-slate-800 font-semibold">
                {activeDoctorObj?.fullName
                  ? `Dr. ${activeDoctorObj.fullName.replace(/^(Dr\.?\s*)+/i, "")}`
                  : "Dr. Physician"}
              </strong>
            </div>
          </div>
        </div>

        {/* In-App Notification Toast */}
        {toastNotification && (
          <div
            className={cn(
              "mx-4 mt-2 p-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 animate-in fade-in-50 duration-200 shadow-2xs",
              toastNotification.type === "error"
                ? "bg-rose-50 border-rose-200 text-rose-800"
                : toastNotification.type === "warning"
                ? "bg-amber-50 border-amber-200 text-amber-900"
                : "bg-emerald-50 border-emerald-200 text-emerald-900"
            )}
          >
            <div className="flex items-center gap-2">
              {toastNotification.type === "error" ? (
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              ) : toastNotification.type === "warning" ? (
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              )}
              <span className="font-medium">{toastNotification.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setToastNotification(null)}
              className="text-slate-400 hover:text-slate-700 cursor-pointer p-0.5"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {contextError && (
          <div className="mx-4 mt-2 p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center justify-between animate-in fade-in-50 duration-200">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{contextError}</span>
            </div>
            <button
              onClick={() => loadContext()}
              className="text-[#2563EB] hover:underline font-semibold cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {/* Main Split Body: Conversation/Dictation on Left, Clinical Drafts & Actions on Right */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
          {/* LEFT PANE: Hero / Voice Stream + Docked Composer */}
          <div
            className={cn(
              "flex flex-col min-w-0 min-h-0 bg-white",
              hasDrafts
                ? "lg:w-[38%] xl:w-[36%] lg:shrink-0 lg:border-r lg:border-slate-200"
                : "flex-1"
            )}
          >
            <div
              className={cn(
                "flex-1 overflow-x-hidden p-3 sm:p-4 min-w-0 max-w-full flex flex-col",
                hasEncounterStarted
                  ? "lg:overflow-y-auto space-y-3"
                  : "overflow-y-auto lg:overflow-y-hidden justify-center"
              )}
            >
              {/* 1. HERO VIEW (Compact starting state) */}
              {!hasEncounterStarted && (
                <div className="max-w-2xl w-full mx-auto space-y-3 animate-in fade-in-50 duration-300">
                  <div className="text-left">
                    <DictationWorkspace
                      ref={dictationRef}
                      onDictateAudio={handleDictateAudio}
                      onDictateText={async (t) => Boolean(await handleDictateText(t))}
                      isProcessing={isDictating}
                      statusMessage={dictationStatus}
                      hasPatient={!!selectedPatient}
                      patientName={selectedPatient?.fullName}
                      disabled={false}
                      collapsed={false}
                      onRecordingChange={handleRecordingChange}
                    />
                  </div>

                  {/* Starter Prompt Chips */}
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    {STARTER_PROMPTS.map((chip, i) => {
                      const Icon = chip.icon;
                      return (
                        <button
                          key={i}
                          type="button"
                          onClick={() => {
                            if (chip.query) {
                              setComposerMode("chat");
                              handleSendMessage(chip.query);
                            }
                          }}
                          className={cn(
                            "text-[11px] px-2.5 py-1 rounded-full border font-medium flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs hover:scale-102 active:scale-98",
                            chip.color
                          )}
                        >
                          <Icon className="h-3 w-3 shrink-0" />
                          <span>{chip.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 2. ACTIVE CONVERSATION STREAM & LIVE WAVEFORM */}
              {hasEncounterStarted && (
                <div
                  className={cn(
                    "space-y-3 w-full min-w-0 animate-in fade-in-50 duration-300",
                    !hasDrafts && "max-w-3xl mx-auto"
                  )}
                >
                  {/* Live Voice Recording Console (Active only while recording or processing) */}
                  <div className={cn(isRecordingState || isDictating ? "block" : "hidden")}>
                    <DictationWorkspace
                      ref={dictationRef}
                      onDictateAudio={handleDictateAudio}
                      onDictateText={async (t) => Boolean(await handleDictateText(t))}
                      isProcessing={isDictating}
                      statusMessage={dictationStatus}
                      hasPatient={!!selectedPatient}
                      patientName={selectedPatient?.fullName}
                      disabled={false}
                      collapsed={false}
                      onRecordingChange={handleRecordingChange}
                    />
                  </div>

                  {/* Conversation Messages Thread */}
                  {messages.length > 0 && (
                    <div className="space-y-2.5 pt-1">
                      {messages.map((msg) => {
                        const isUser = msg.role === "user";
                        return (
                          <div
                            key={msg.id}
                            className={cn(
                              "flex gap-2 max-w-[92%]",
                              isUser ? "ml-auto flex-row-reverse" : "mr-auto"
                            )}
                          >
                            <div
                              className={cn(
                                "h-6 w-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 shadow-2xs",
                                isUser ? "bg-[#2563EB] text-white" : "bg-slate-200 text-slate-700"
                              )}
                            >
                              {isUser ? <User className="h-3 w-3" /> : <Bot className="h-3 w-3" />}
                            </div>

                            <div className="space-y-2 min-w-0">
                              <div
                                className={cn(
                                  "p-2.5 rounded-xl leading-relaxed whitespace-pre-wrap break-words text-xs shadow-2xs",
                                  isUser
                                    ? "bg-[#2563EB] text-white rounded-tr-none font-medium"
                                    : "bg-slate-50 text-slate-800 border border-slate-200/80 rounded-tl-none font-sans"
                                )}
                              >
                                {msg.content}
                                {isStreaming && !isUser && msg === messages[messages.length - 1] && (
                                  <span className="inline-block w-1.5 h-3.5 bg-[#2563EB] animate-pulse ml-0.5 align-middle" />
                                )}
                              </div>

                              {/* Structured Clinical Dictation Summary Card + Default-Checked Workup Toggle */}
                              {!isUser && msg.dictationSummary && (
                                <DictationSummaryCard
                                  summary={msg.dictationSummary}
                                  saveToWorkup={saveSummaryToWorkup}
                                  onToggleSaveToWorkup={setSaveSummaryToWorkup}
                                  savedWorkupId={savedWorkupId}
                                  isSavingWorkup={isSavingWorkup}
                                  patientId={selectedPatient?.id}
                                  patientName={
                                    selectedPatient?.fullName ||
                                    draftPatientDetails.fullName.trim() ||
                                    null
                                  }
                                  onSaveNow={
                                    selectedPatient?.id
                                      ? () => {
                                          void saveWorkupSummaryToPatientRecord(
                                            isApproved ? "FINALIZED" : "DRAFT",
                                            selectedPatient.id
                                          ).then((id) => {
                                            if (id) {
                                              setToastNotification({
                                                type: "success",
                                                message: `Dictation summary saved to ${selectedPatient.fullName}'s Medical Workup record.`,
                                              });
                                            }
                                          });
                                        }
                                      : undefined
                                  }
                                />
                              )}

                              {/* Interactive Action Card (Slot Block / Followup) */}
                              {msg.actionCard && (
                                <div className="p-3 rounded-lg border-2 border-indigo-200 bg-indigo-50/40 text-xs shadow-xs space-y-2">
                                  {msg.actionCard.cardType === "BLOCK_SLOT" && (
                                    <div>
                                      <div className="flex items-center gap-1.5 font-bold text-indigo-900 uppercase tracking-wide text-[10px] mb-1">
                                        <AlertTriangle className="h-3.5 w-3.5 text-indigo-600" />
                                        <span>Doctor Slot Block Confirmation (2-Step Check)</span>
                                      </div>
                                      <p className="text-slate-700">
                                        <strong>Doctor:</strong>{" "}
                                        {msg.actionCard.payload.doctorName || "Assigned Doctor"}
                                        <br />
                                        <strong>Time:</strong>{" "}
                                        {new Date(msg.actionCard.payload.startAt).toLocaleTimeString([], {
                                          hour: "2-digit",
                                          minute: "2-digit",
                                        })}{" "}
                                        –{" "}
                                        {new Date(msg.actionCard.payload.endAt).toLocaleTimeString([], {
                                          hour: "2-digit",
                                          minute: "2-digit",
                                        })}
                                        <br />
                                        <strong>Conflicting Appointments:</strong>{" "}
                                        <span className="font-bold text-rose-600">
                                          {msg.actionCard.payload.conflictCount} patient(s)
                                        </span>
                                      </p>

                                      {msg.actionCard.payload.conflicts?.length > 0 && (
                                        <div className="mt-1.5 p-2 rounded bg-white border border-slate-200 text-[11px] max-h-24 overflow-y-auto">
                                          <span className="font-semibold text-slate-700 block mb-1">
                                            Affected Patients:
                                          </span>
                                          {msg.actionCard.payload.conflicts.map((c: any, i: number) => (
                                            <div key={i} className="text-slate-600">
                                              • {c.patientName} ({c.timeSlot || "Scheduled slot"})
                                            </div>
                                          ))}
                                        </div>
                                      )}

                                      {msg.actionCard.payload.isConfirmed ? (
                                        <div className="flex items-center gap-1.5 text-emerald-700 font-bold mt-2">
                                          <CheckCircle2 className="h-4 w-4" />
                                          <span>Slot Block Executed &amp; Reschedule Webhooks Enqueued</span>
                                        </div>
                                      ) : (
                                        <div className="pt-1 flex justify-end">
                                          <Button
                                            type="button"
                                            size="sm"
                                            onClick={() =>
                                              handleConfirmAction(
                                                msg.id,
                                                "BLOCK_SLOT",
                                                msg.actionCard!.payload
                                              )
                                            }
                                            disabled={confirmingAction === msg.id}
                                            className="h-7 text-xs bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
                                          >
                                            {confirmingAction === msg.id ? (
                                              <Loader2 className="h-3 w-3 animate-spin mr-1" />
                                            ) : null}
                                            Confirm &amp; Block Slot Now
                                          </Button>
                                        </div>
                                      )}
                                    </div>
                                  )}

                                  {msg.actionCard.cardType === "BOOK_FOLLOWUP" && (
                                    <div>
                                      <div className="flex items-center gap-1.5 font-bold text-indigo-900 uppercase tracking-wide text-[10px] mb-1">
                                        <Calendar className="h-3.5 w-3.5 text-indigo-600" />
                                        <span>Follow-Up Appointment Card</span>
                                      </div>
                                      <p className="text-slate-700">
                                        <strong>Patient:</strong> {msg.actionCard.payload.patientName}
                                        <br />
                                        <strong>Doctor:</strong> {msg.actionCard.payload.doctorName}
                                        <br />
                                        <strong>Proposed Date &amp; Slot:</strong>{" "}
                                        {msg.actionCard.payload.appointmentDate} at{" "}
                                        {msg.actionCard.payload.timeSlot}
                                      </p>

                                      {msg.actionCard.payload.isConfirmed ? (
                                        <div className="flex items-center gap-1.5 text-emerald-700 font-bold mt-2">
                                          <CheckCircle2 className="h-4 w-4" />
                                          <span>Appointment Booked Successfully</span>
                                        </div>
                                      ) : (
                                        <div className="pt-1 flex justify-end">
                                          <Button
                                            type="button"
                                            size="sm"
                                            onClick={() =>
                                              handleConfirmAction(
                                                msg.id,
                                                "BOOK_FOLLOWUP",
                                                msg.actionCard!.payload
                                              )
                                            }
                                            disabled={confirmingAction === msg.id}
                                            className="h-7 text-xs bg-[#2563EB] hover:bg-blue-700 text-white cursor-pointer"
                                          >
                                            {confirmingAction === msg.id ? (
                                              <Loader2 className="h-3 w-3 animate-spin mr-1" />
                                            ) : null}
                                            Confirm &amp; Book Follow-Up
                                          </Button>
                                        </div>
                                      )}
                                    </div>
                                  )}

                                  {msg.actionCard.cardType === "NOTIFY_STAFF" && (
                                    <div className="space-y-2">
                                      <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-1.5 font-bold text-blue-900 uppercase tracking-wide text-[10px]">
                                          <Send className="h-3.5 w-3.5 text-[#2563EB]" />
                                          <span>Staff Notification &amp; @Tag Card</span>
                                        </div>
                                        {msg.actionCard.payload.sourcePage && (
                                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-medium">
                                            Link: {msg.actionCard.payload.sourcePage}
                                          </span>
                                        )}
                                      </div>

                                      <div className="flex flex-wrap gap-1.5">
                                        {Array.isArray(msg.actionCard.payload.recipients) &&
                                          msg.actionCard.payload.recipients.map((r: any) => (
                                            <span
                                              key={r.userId}
                                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-[10px] font-semibold text-blue-800"
                                            >
                                              @{r.name}
                                              <span className="text-blue-500 font-normal">
                                                ({r.role})
                                              </span>
                                              {!msg.actionCard?.payload.isConfirmed &&
                                                !msg.actionCard?.payload.isDismissed &&
                                                Array.isArray(msg.actionCard?.payload.recipients) &&
                                                msg.actionCard.payload.recipients.length > 1 && (
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      setMessages((prev) =>
                                                        prev.map((m) => {
                                                          if (m.id !== msg.id || !m.actionCard) return m;
                                                          const nextRecips = (
                                                            m.actionCard.payload.recipients || []
                                                          ).filter((x: any) => x.userId !== r.userId);
                                                          return {
                                                            ...m,
                                                            actionCard: {
                                                              ...m.actionCard,
                                                              payload: {
                                                                ...m.actionCard.payload,
                                                                recipients: nextRecips,
                                                                recipientUserIds: nextRecips.map(
                                                                  (x: any) => x.userId
                                                                ),
                                                              },
                                                            },
                                                          };
                                                        })
                                                      );
                                                    }}
                                                    className="ml-0.5 text-blue-400 hover:text-rose-600 cursor-pointer"
                                                    title="Remove recipient"
                                                  >
                                                    ×
                                                  </button>
                                                )}
                                            </span>
                                          ))}
                                      </div>

                                      {msg.actionCard.payload.patientName && (
                                        <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded px-2 py-1">
                                          <strong>Patient:</strong> {msg.actionCard.payload.patientName}
                                          {msg.actionCard.payload.patientUhid
                                            ? ` (${msg.actionCard.payload.patientUhid})`
                                            : ""}
                                        </div>
                                      )}

                                      <textarea
                                        value={String(msg.actionCard.payload.message || "")}
                                        disabled={
                                          Boolean(msg.actionCard.payload.isConfirmed) ||
                                          Boolean(msg.actionCard.payload.isDismissed)
                                        }
                                        onChange={(e) => {
                                          const nextVal = e.target.value;
                                          setMessages((prev) =>
                                            prev.map((m) =>
                                              m.id === msg.id && m.actionCard
                                                ? {
                                                    ...m,
                                                    actionCard: {
                                                      ...m.actionCard,
                                                      payload: {
                                                        ...m.actionCard.payload,
                                                        message: nextVal,
                                                      },
                                                    },
                                                  }
                                                : m
                                            )
                                          );
                                        }}
                                        rows={3}
                                        className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                                      />

                                      {msg.actionCard.payload.isConfirmed ? (
                                        <div className="flex items-center gap-1.5 text-emerald-700 font-bold">
                                          <CheckCircle2 className="h-4 w-4" />
                                          <span>
                                            Sent to{" "}
                                            {Array.isArray(msg.actionCard.payload.recipients)
                                              ? msg.actionCard.payload.recipients.length
                                              : 1}{" "}
                                            staff member(s) via Notification Panel
                                          </span>
                                        </div>
                                      ) : msg.actionCard.payload.isDismissed ? (
                                        <div className="text-[11px] text-slate-400 italic">
                                          Notification dismissed.
                                        </div>
                                      ) : (
                                        <div className="pt-0.5 flex items-center justify-end gap-2">
                                          <Button
                                            type="button"
                                            size="sm"
                                            variant="ghost"
                                            onClick={() => {
                                              setMessages((prev) =>
                                                prev.map((m) =>
                                                  m.id === msg.id && m.actionCard
                                                    ? {
                                                        ...m,
                                                        actionCard: {
                                                          ...m.actionCard,
                                                          payload: {
                                                            ...m.actionCard.payload,
                                                            isDismissed: true,
                                                          },
                                                        },
                                                      }
                                                    : m
                                                )
                                              );
                                            }}
                                            className="h-7 text-xs text-slate-500 hover:text-slate-700 cursor-pointer"
                                          >
                                            Dismiss
                                          </Button>
                                          <Button
                                            type="button"
                                            size="sm"
                                            onClick={() =>
                                              handleConfirmAction(
                                                msg.id,
                                                "NOTIFY_STAFF",
                                                msg.actionCard!.payload
                                              )
                                            }
                                            disabled={confirmingAction === msg.id}
                                            className="h-7 text-xs bg-[#2563EB] hover:bg-blue-700 text-white cursor-pointer"
                                          >
                                            {confirmingAction === msg.id ? (
                                              <Loader2 className="h-3 w-3 animate-spin mr-1" />
                                            ) : (
                                              <Send className="h-3 w-3 mr-1" />
                                            )}
                                            Send Staff Notification
                                          </Button>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Streaming Status Indicator */}
                  {chatStatusMessage && (
                    <div className="flex items-center gap-2 text-slate-400 text-[11px] italic pl-8 animate-pulse">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      <span>{chatStatusMessage}</span>
                    </div>
                  )}
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Docked Bottom Composer Bar */}
            <div className="border-t border-slate-200 bg-white p-2.5 sm:px-4 shrink-0">
              <div className={cn("space-y-1.5", !hasDrafts && "max-w-3xl mx-auto")}>
                <div className="flex items-center justify-between text-[11px]">
                  <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200/80">
                    <button
                      type="button"
                      onClick={() => setComposerMode("dictation")}
                      className={cn(
                        "px-2.5 py-1 rounded-md font-semibold transition-all flex items-center gap-1.5 cursor-pointer",
                        composerMode === "dictation"
                          ? "bg-white text-[#2563EB] shadow-2xs"
                          : "text-slate-600 hover:text-slate-900"
                      )}
                    >
                      <Mic className="h-3 w-3" />
                      Dictation
                    </button>
                    <button
                      type="button"
                      onClick={() => setComposerMode("chat")}
                      className={cn(
                        "px-2.5 py-1 rounded-md font-semibold transition-all flex items-center gap-1.5 cursor-pointer",
                        composerMode === "chat"
                          ? "bg-white text-[#2563EB] shadow-2xs"
                          : "text-slate-600 hover:text-slate-900"
                      )}
                    >
                      <Sparkles className="h-3 w-3 text-indigo-500" />
                      Ask Copilot
                    </button>
                  </div>

                  {selectedPatient && (
                    <div className="text-[11px] text-slate-500 hidden sm:flex items-center gap-1 truncate">
                      <span>Target:</span>
                      <strong className="text-slate-700 truncate">{selectedPatient.fullName}</strong>
                    </div>
                  )}
                </div>

                <div className="flex items-end gap-2 bg-slate-50/80 border border-slate-200 rounded-xl p-1.5 focus-within:border-[#2563EB] focus-within:bg-white focus-within:ring-1 focus-within:ring-[#2563EB] transition-all">
                  <button
                    type="button"
                    onClick={() => {
                      setIsRailOpen(false);
                      if (hasEncounterStarted) {
                        setIsRecordingState(true);
                      }
                      dictationRef.current?.startRecording();
                    }}
                    disabled={isDictating}
                    title="Start voice consultation dictation"
                    className={cn(
                      "h-9 w-9 rounded-lg flex items-center justify-center shrink-0 transition-all cursor-pointer active:scale-95",
                      isRecordingState
                        ? "bg-rose-500 text-white animate-pulse"
                        : "bg-blue-50 hover:bg-blue-100 text-[#2563EB]"
                    )}
                  >
                    <Mic className="h-4 w-4" />
                  </button>

                  <textarea
                    value={composerText}
                    onChange={(e) => setComposerText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleComposerSubmit();
                      }
                    }}
                    rows={1}
                    placeholder={
                      composerMode === "dictation"
                        ? "Dictate or type clinical notes (e.g. 'Rajesh 42M, fever 3d, Tab Dolo 650 TDS')..."
                        : "Ask Copilot (e.g. 'Who is next in queue?', 'Block schedule 2-4 PM today')..."
                    }
                    className="flex-1 bg-transparent border-0 resize-none text-xs leading-5 py-2 px-1 focus:outline-none max-h-32 min-h-[36px] overflow-hidden placeholder:text-slate-400 font-sans"
                  />

                  <Button
                    type="button"
                    size="sm"
                    onClick={handleComposerSubmit}
                    disabled={!composerText.trim() || isStreaming || isDictating}
                    className="h-9 px-3 bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold gap-1.5 rounded-lg shrink-0 cursor-pointer shadow-xs active:scale-95"
                  >
                    {isStreaming || isDictating ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : composerMode === "dictation" ? (
                      <>
                        <Sparkles className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Extract</span>
                      </>
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT PANE: Clinical Drafts (Patient Details, Rx, Bill) + Docked Right-Aligned Action Bar */}
          {hasDrafts && (
            <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-slate-50/70 animate-in fade-in-50 slide-in-from-right-2 duration-200">
              {/* Draft Panel Header & Segmented Section Tabs (Patient Details | Prescription | Bill) */}
              <div className="shrink-0 bg-white border-b border-slate-200 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200/80 overflow-x-auto max-w-full">
                  <button
                    type="button"
                    onClick={() => setDraftViewTab("patient")}
                    className={cn(
                      "px-3 py-1.5 rounded-md text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap",
                      draftViewTab === "patient"
                        ? "bg-white text-[#2563EB] shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    )}
                  >
                    <User className="h-3.5 w-3.5 shrink-0" />
                    <span>Patient Details</span>
                    {!selectedPatient && !patientDraftValidation.isValid ? (
                      <span
                        className={cn(
                          "px-1.5 py-0.2 rounded-full text-[10px] font-bold",
                          showPatientValidationErrors
                            ? "bg-rose-100 text-rose-700"
                            : "bg-amber-100 text-amber-800"
                        )}
                      >
                        {patientDraftValidation.missingCount} req
                      </span>
                    ) : (
                      <CheckCircle2 className="h-3 w-3 text-emerald-600 shrink-0" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setDraftViewTab("rx")}
                    className={cn(
                      "px-3 py-1.5 rounded-md text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap",
                      draftViewTab === "rx"
                        ? "bg-white text-[#2563EB] shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    )}
                  >
                    <Pill className="h-3.5 w-3.5 shrink-0" />
                    <span>Prescription</span>
                    <span className="px-1.5 py-0.2 rounded-full bg-slate-200/80 text-slate-700 text-[10px] font-bold">
                      {prescriptionItems.length}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDraftViewTab("bill")}
                    className={cn(
                      "px-3 py-1.5 rounded-md text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap",
                      draftViewTab === "bill"
                        ? "bg-white text-[#2563EB] shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    )}
                  >
                    <Receipt className="h-3.5 w-3.5 shrink-0" />
                    <span>Bill</span>
                    <span className="px-1.5 py-0.2 rounded-full bg-slate-200/80 text-slate-700 text-[10px] font-bold">
                      {invoiceItems.length}
                    </span>
                  </button>
                </div>

                <span
                  className={cn(
                    "font-semibold px-2 py-0.5 rounded-full text-[10px] border shrink-0",
                    isApproved
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : "bg-slate-100 text-slate-700 border-slate-200"
                  )}
                >
                  {isApproved ? "Approved" : "Draft Mode"}
                </span>
              </div>

              {/* Scrollable Single-Section Tab Body */}
              <div className="flex-1 lg:overflow-y-auto p-3 sm:p-4 space-y-3">
                <ClinicalSafetyBanner allergyAlerts={allergyAlerts} />

                {draftViewTab === "patient" && (
                  !selectedPatient ? (
                    <PatientDraftDetailsCard
                      ref={patientCardRef}
                      value={draftPatientDetails}
                      onChange={setDraftPatientDetails}
                      aiExtractedFlags={aiExtractedPatientFlags}
                      showErrors={showPatientValidationErrors}
                      onLinkExistingPatient={async (patientId) => {
                        await bindUnboundDraftToPatient({ existingPatientId: patientId });
                      }}
                      isBinding={isBindingPatient}
                    />
                  ) : (
                    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                        <div className="flex items-center gap-2">
                          <div className="h-8 w-8 rounded-lg bg-blue-50 text-[#2563EB] flex items-center justify-center">
                            <User className="h-4 w-4" />
                          </div>
                          <div>
                            <h3 className="text-sm font-bold text-slate-900 leading-tight">
                              {selectedPatient.fullName}
                            </h3>
                            <p className="text-[11px] font-mono text-slate-500">
                              {selectedPatient.uhid}
                            </p>
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <CheckCircle2 className="h-3 w-3" />
                          Linked Patient Record
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/70">
                          <span className="text-[10px] font-semibold text-slate-400 uppercase block">
                            Mobile
                          </span>
                          <span className="font-mono font-semibold text-slate-800">
                            {selectedPatient.phone || "—"}
                          </span>
                        </div>
                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/70">
                          <span className="text-[10px] font-semibold text-slate-400 uppercase block">
                            Gender
                          </span>
                          <span className="font-semibold text-slate-800 capitalize">
                            {selectedPatient.gender || "—"}
                          </span>
                        </div>
                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/70">
                          <span className="text-[10px] font-semibold text-slate-400 uppercase block">
                            Age
                          </span>
                          <span className="font-semibold text-slate-800">
                            {selectedPatient.age != null ? `${selectedPatient.age} Yrs` : "—"}
                          </span>
                        </div>
                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/70">
                          <span className="text-[10px] font-semibold text-slate-400 uppercase block">
                            Blood Group
                          </span>
                          <span className="font-semibold text-slate-800">
                            {selectedPatient.bloodGroup || "—"}
                          </span>
                        </div>
                      </div>

                      <div className="pt-1 flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-semibold text-slate-500">Allergies:</span>
                        {Array.isArray(selectedPatient.allergies) && selectedPatient.allergies.length > 0 ? (
                          selectedPatient.allergies.map((a: string, i: number) => (
                            <span
                              key={i}
                              className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 font-semibold"
                            >
                              {a}
                            </span>
                          ))
                        ) : (
                          <span className="text-emerald-700 font-medium">No known drug allergies</span>
                        )}
                      </div>
                    </div>
                  )
                )}

                {draftViewTab === "rx" && (
                  <DraftPrescriptionCard
                    prescriptionId={prescriptionId}
                    chiefComplaint={chiefComplaint}
                    onChangeChiefComplaint={setChiefComplaint}
                    symptoms={symptoms}
                    onChangeSymptoms={setSymptoms}
                    diagnosis={diagnosis}
                    onChangeDiagnosis={setDiagnosis}
                    followUpDays={followUpDays}
                    onChangeFollowUpDays={setFollowUpDays}
                    followUpInstructions={followUpInstructions}
                    onChangeFollowUpInstructions={setFollowUpInstructions}
                    clinicalAdvice={clinicalAdvice}
                    onChangeClinicalAdvice={setClinicalAdvice}
                    items={prescriptionItems}
                    onChangeItems={setPrescriptionItems}
                    therapies={therapies}
                    onChangeTherapies={setTherapies}
                    readOnly={isApproved}
                  />
                )}

                {draftViewTab === "bill" && (
                  <DraftInvoiceCard
                    invoiceId={invoiceId}
                    invoiceNumber={invoiceNumber}
                    items={invoiceItems}
                    onChangeItems={setInvoiceItems}
                    notes={invoiceNotes}
                    onChangeNotes={setInvoiceNotes}
                    billingMeta={billingMeta}
                    onChangeBillingMeta={setBillingMeta}
                    readOnly={isApproved}
                  />
                )}
              </div>

              {/* Clean Non-Overlapping Right-Aligned Action Footer */}
              <StickyActionBar
                onSaveDraft={handleSaveDraft}
                onApprove={handleApprove}
                onOpenPrint={handleOpenPrintModal}
                isSaving={isSaving || isBindingPatient}
                isApproving={isApproving || isBindingPatient}
                isApproved={isApproved}
                canApprove={capabilities.canApprovePrescription}
                isDoctorUser={capabilities.isDoctorUser}
                hasDrafts={hasDrafts}
                needsPatientDetails={!selectedPatient}
                missingPatientFieldCount={patientDraftValidation.missingCount}
              />
            </div>
          )}
        </div>
      </div>

      {/* A4 Prescription Print Modal */}
      <RxPrintModal
        open={showPrintModal}
        onOpenChange={setShowPrintModal}
        prescription={{
          chiefComplaint,
          symptoms,
          diagnosis,
          followUpDate: followUpDays
            ? new Date(Date.now() + followUpDays * 24 * 60 * 60 * 1000)
            : null,
          followUpInstructions,
          advice: clinicalAdvice,
          items: prescriptionItems,
          therapies,
          workupSummary: rawTranscript?.trim() || undefined,
          causeLabel: "AI Copilot Dictation",
        }}
        doctor={activeDoctorObj}
        patient={printablePatient}
      />
    </div>
  );
}
