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
import { EvaAvatar } from "./EvaAvatar";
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
  ArrowUp,
  Stethoscope,
  Wand2,
  AudioLines,
  MessageSquare,
} from "lucide-react";
import type { AllergyAlert } from "@/modules/ai/copilot/dictation-orchestrator";
import type { GroundedPrescriptionItem } from "@/services/domain/prescription-service";
import type { PrescriptionTherapyItem } from "@/db/schema/prescriptions";
import type { GroundedInvoiceItem } from "@/services/domain/billing-service";
import type {
  CopilotStreamEvent,
  CopilotActionCardType,
  CopilotDraftPatch,
} from "@/modules/ai/copilot/chat-orchestrator";
import {
  DictationSummaryCard,
  type DictationSummaryData,
} from "./DictationSummaryCard";
import { mapActionCardToConfirmPayload } from "@/modules/ai/copilot/confirm-contract";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp?: string;
  dictationSummary?: DictationSummaryData;
  actionCard?: {
    cardType: CopilotActionCardType;
    payload: Record<string, any>;
  };
}

const STARTER_PROMPTS = [
  {
    icon: Users,
    title: "Today's OPD Queue",
    label: "Who is next in today's OPD queue?",
    query: "Who is next in today's OPD queue?",
    accent: "text-[#2563EB] bg-blue-50/80 group-hover:bg-[#2563EB] group-hover:text-white",
  },
  {
    icon: Calendar,
    title: "Open Slots",
    label: "Check open appointment slots for tomorrow",
    query: "Check open appointment slots for tomorrow",
    accent: "text-emerald-600 bg-emerald-50/80 group-hover:bg-emerald-600 group-hover:text-white",
  },
  {
    icon: FileText,
    title: "Patient Summary",
    label: "Summarize active patient history & allergies",
    query: "Summarize active patient history and allergies",
    accent: "text-amber-600 bg-amber-50/80 group-hover:bg-amber-600 group-hover:text-white",
  },
  {
    icon: Clock,
    title: "Block Schedule",
    label: "Block doctor schedule 2-4 PM today",
    query: "Block doctor schedule 2-4 PM today for emergency surgery",
    accent: "text-rose-600 bg-rose-50/80 group-hover:bg-rose-600 group-hover:text-white",
  },
];

function detectClinicalDictationIntent(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  // Explicit questions or clinic assistant commands route to Chat
  const isExplicitQueryOrCommand =
    /\?$/.test(trimmed) ||
    /^(who|what|when|where|how|why|check|show|list|summarize|block|unblock|book|schedule|reschedule|cancel|notify|tag|@|find|search|tell me|give me|can you)\b/i.test(
      trimmed
    );
  if (isExplicitQueryOrCommand) return false;

  // Clinical shorthand, Rx terms, symptoms, billing charges, or age/gender patterns route to Dictation
  return (
    /\b(rx|tab|tablet|cap|capsule|syrup|drop|drops|ointment|gel|inj|injection|mg|ml|mcg|tds|od|bd|qid|hs|sos|q\d+h|fever|cough|pain|headache|blur|redness|itching|watering|dryness|vision|eye|ear|bp|sugar|spo2|diagnos|provisional|prescrib|therapy|session|follow[\s-]?up|charge|fee|consult|bill|advise|advice)\b/i.test(
      trimmed
    ) ||
    /\b\d{1,3}\s*(m|f|male|female|yr|yrs|year|years|yo)\b/i.test(trimmed) ||
    trimmed.length >= 140
  );
}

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
  const [clinicalSummary, setClinicalSummary] = React.useState("");
  const [rawTranscript, setRawTranscript] = React.useState("");
  const [isApproved, setIsApproved] = React.useState(false);

  // Formal patient-shareable clinical summary (NEVER falls back to raw dictation transcript)
  const resolvedClinicalSummary = React.useMemo(() => {
    if (clinicalSummary.trim()) return clinicalSummary.trim();
    const parts: string[] = [];
    const complaints = [
      ...(chiefComplaint.trim() ? [chiefComplaint.trim()] : []),
      ...symptoms.filter((s) => s.trim() && s.trim() !== chiefComplaint.trim()),
    ];
    if (complaints.length > 0) {
      parts.push(`Patient presented with ${complaints.join(", ")}.`);
    }
    if (diagnosis.trim()) {
      parts.push(`Clinical assessment / provisional diagnosis: ${diagnosis.trim()}.`);
    }
    if (prescriptionItems.length > 0) {
      const meds = prescriptionItems
        .map((m) => m.brandName || m.spokenName)
        .filter(Boolean);
      if (meds.length > 0) {
        parts.push(`Prescribed medications: ${meds.join(", ")}.`);
      }
    }
    if (therapies.length > 0) {
      const ths = therapies.map((t) => t.therapyName).filter(Boolean);
      if (ths.length > 0) {
        parts.push(`Advised therapies/procedures: ${ths.join(", ")}.`);
      }
    }
    if (clinicalAdvice.trim()) {
      parts.push(`Clinical advice: ${clinicalAdvice.trim()}.`);
    }
    if (followUpDays && followUpDays > 0) {
      parts.push(
        `Follow-up advised after ${followUpDays} day${followUpDays === 1 ? "" : "s"}${
          followUpInstructions.trim() ? ` (${followUpInstructions.trim()})` : ""
        }.`
      );
    } else if (followUpInstructions.trim()) {
      parts.push(`Follow-up instructions: ${followUpInstructions.trim()}.`);
    }
    return parts.join(" ");
  }, [
    clinicalSummary,
    chiefComplaint,
    symptoms,
    diagnosis,
    prescriptionItems,
    therapies,
    clinicalAdvice,
    followUpDays,
    followUpInstructions,
  ]);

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

  // Integrated Unified Composer State
  const [composerText, setComposerText] = React.useState("");
  const [composerMode, setComposerMode] = React.useState<"auto" | "dictation" | "chat">("auto");
  const composerTextareaRef = React.useRef<HTMLTextAreaElement | null>(null);

  const resolvedComposerIntent = React.useMemo<"dictation" | "chat">(() => {
    if (composerMode === "dictation") return "dictation";
    if (composerMode === "chat") return "chat";
    return detectClinicalDictationIntent(composerText) ? "dictation" : "chat";
  }, [composerMode, composerText]);

  React.useEffect(() => {
    const el = composerTextareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [composerText]);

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
      const incomingSymptoms: string[] = Array.isArray(data.extraction?.symptoms)
        ? data.extraction.symptoms.filter((s: unknown) => typeof s === "string" && s.trim())
        : [];
      const incomingMeds: GroundedPrescriptionItem[] = Array.isArray(data.groundedMedicines)
        ? data.groundedMedicines
        : [];
      const incomingTherapies: PrescriptionTherapyItem[] = Array.isArray(data.extraction?.therapies)
        ? data.extraction.therapies.map((t: any) => ({
            therapyName: t.therapyName || "",
            frequency: t.frequency || "",
            duration: t.duration || "",
            instructions: t.instructions || "",
          }))
        : [];
      const incomingBills: GroundedInvoiceItem[] = Array.isArray(data.groundedBillableItems)
        ? data.groundedBillableItems
        : [];
      const incomingTranscript: string = data.extraction?.transcript || "";

      const isFollowUpMerge =
        Boolean(
          prescriptionId ||
            invoiceId ||
            chiefComplaint.trim() ||
            diagnosis.trim() ||
            symptoms.length > 0 ||
            prescriptionItems.length > 0 ||
            therapies.length > 0 ||
            invoiceItems.length > 0 ||
            rawTranscript.trim()
        ) && !isApproved;

      if (data.prescription?.id) {
        setPrescriptionId(data.prescription.id);
      } else if (!isFollowUpMerge) {
        setPrescriptionId(undefined);
      }

      if (isFollowUpMerge) {
        if (data.extraction?.chiefComplaint) {
          setChiefComplaint((prev) => prev.trim() || data.extraction.chiefComplaint);
        }
        if (incomingSymptoms.length > 0) {
          setSymptoms((prev) => {
            const seen = new Set(prev.map((s) => s.trim().toLowerCase()));
            const merged = [...prev];
            for (const sym of incomingSymptoms) {
              const key = sym.trim().toLowerCase();
              if (!seen.has(key)) {
                seen.add(key);
                merged.push(sym.trim());
              }
            }
            return merged;
          });
        }
        if (data.extraction?.diagnosis) {
          setDiagnosis((prev) => prev.trim() || data.extraction.diagnosis);
        }
        if (data.extraction?.followUpDays !== null && data.extraction?.followUpDays !== undefined) {
          setFollowUpDays(data.extraction.followUpDays);
        }
        if (data.extraction?.followUpInstructions) {
          setFollowUpInstructions((prev) =>
            prev.trim()
              ? prev.includes(data.extraction.followUpInstructions)
                ? prev
                : `${prev}; ${data.extraction.followUpInstructions}`
              : data.extraction.followUpInstructions
          );
        }
        if (data.extraction?.clinicalAdvice) {
          setClinicalAdvice((prev) =>
            prev.trim()
              ? prev.includes(data.extraction.clinicalAdvice)
                ? prev
                : `${prev}\n${data.extraction.clinicalAdvice}`
              : data.extraction.clinicalAdvice
          );
        }
        if (incomingMeds.length > 0) {
          setPrescriptionItems((prev) => {
            const seen = new Set(
              prev.map((m) => (m.brandName || m.genericName || "").trim().toLowerCase())
            );
            const merged = [...prev];
            for (const med of incomingMeds) {
              const key = (med.brandName || med.genericName || "").trim().toLowerCase();
              if (key && !seen.has(key)) {
                seen.add(key);
                merged.push(med);
              }
            }
            return merged;
          });
        }
        if (incomingTherapies.length > 0) {
          setTherapies((prev) => {
            const seen = new Set(prev.map((t) => t.therapyName.trim().toLowerCase()));
            const merged = [...prev];
            for (const th of incomingTherapies) {
              const key = th.therapyName.trim().toLowerCase();
              if (key && !seen.has(key)) {
                seen.add(key);
                merged.push(th);
              }
            }
            return merged;
          });
        }
        if (data.extraction?.clinicalSummary) {
          setClinicalSummary((prev) =>
            prev.trim()
              ? prev.includes(data.extraction.clinicalSummary)
                ? prev
                : `${prev.trim()} ${data.extraction.clinicalSummary.trim()}`
              : data.extraction.clinicalSummary.trim()
          );
        }
        if (incomingTranscript) {
          setRawTranscript((prev) =>
            prev.trim() ? `${prev.trim()}\n\n[Follow-up] ${incomingTranscript}` : incomingTranscript
          );
        }
        if (incomingBills.length > 0) {
          setInvoiceItems((prev) => {
            const seen = new Set(prev.map((b) => (b.description || "").trim().toLowerCase()));
            const merged = [...prev];
            for (const bill of incomingBills) {
              const key = (bill.description || "").trim().toLowerCase();
              if (key && !seen.has(key)) {
                seen.add(key);
                merged.push(bill);
              }
            }
            return merged;
          });
        }
        if (data.allergyAlerts?.length > 0) {
          setAllergyAlerts((prev) => {
            const seen = new Set(
              prev.map((a) => `${a.medicineName}|${a.matchedAllergen}`.toLowerCase())
            );
            const merged = [...prev];
            for (const alert of data.allergyAlerts as AllergyAlert[]) {
              const key = `${alert.medicineName}|${alert.matchedAllergen}`.toLowerCase();
              if (!seen.has(key)) {
                seen.add(key);
                merged.push(alert);
              }
            }
            return merged;
          });
        }
      } else {
        setChiefComplaint(data.extraction?.chiefComplaint || "");
        setSymptoms(incomingSymptoms);
        setDiagnosis(data.extraction?.diagnosis || "");
        setFollowUpDays(data.extraction?.followUpDays ?? null);
        setFollowUpInstructions(data.extraction?.followUpInstructions || "");
        setClinicalAdvice(data.extraction?.clinicalAdvice || "");
        setPrescriptionItems(incomingMeds);
        setTherapies(incomingTherapies);
        setClinicalSummary(data.extraction?.clinicalSummary || "");
        setRawTranscript(incomingTranscript);
        setIsApproved(false);

        setInvoiceId(data.invoice?.id || undefined);
        setInvoiceNumber(data.invoice?.invoiceNumber || undefined);
        setInvoiceItems(incomingBills);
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
      }

      if (!selectedPatient) {
        const pd = data.patientDetails || data.extraction?.patientDetails || {};
        if (isFollowUpMerge) {
          setDraftPatientDetails((prev) => ({
            fullName: prev.fullName || pd.fullName || "",
            phone: prev.phone || pd.phone || "",
            gender:
              prev.gender ||
              (pd.gender === "male" || pd.gender === "female" || pd.gender === "other"
                ? pd.gender
                : ""),
            age: prev.age || (pd.age !== null && pd.age !== undefined ? String(pd.age) : ""),
            dateOfBirth: prev.dateOfBirth || pd.dateOfBirth || "",
            email: prev.email || pd.email || "",
            bloodGroup: prev.bloodGroup || pd.bloodGroup || "",
            address: prev.address || pd.address || "",
            city: prev.city || pd.city || "",
            pincode: prev.pincode || pd.pincode || "",
            allergies:
              Array.isArray(pd.allergies) && pd.allergies.length > 0
                ? Array.from(new Set([...prev.allergies, ...pd.allergies]))
                : prev.allergies,
            chronicConditions:
              Array.isArray(pd.chronicConditions) && pd.chronicConditions.length > 0
                ? Array.from(new Set([...prev.chronicConditions, ...pd.chronicConditions]))
                : prev.chronicConditions,
            emergencyContactName: prev.emergencyContactName || pd.emergencyContactName || "",
            emergencyContactPhone: prev.emergencyContactPhone || pd.emergencyContactPhone || "",
            referralSource: prev.referralSource || pd.referralSource || "",
            referringDoctorName: prev.referringDoctorName || pd.referringDoctorName || "",
          }));
        } else {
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
        }
      } else if (!isFollowUpMerge) {
        setDraftViewTab("rx");
      }
      if (data.workupConsultation?.id) {
        setSavedWorkupId(data.workupConsultation.id);
      } else if (!isFollowUpMerge) {
        setSavedWorkupId(null);
      }
    },
    [
      selectedPatient,
      prescriptionId,
      invoiceId,
      chiefComplaint,
      diagnosis,
      symptoms.length,
      prescriptionItems.length,
      therapies.length,
      invoiceItems.length,
      rawTranscript,
      isApproved,
    ]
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
        clinicalSummary: ext.clinicalSummary || null,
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
            clinicalSummary: resolvedClinicalSummary || null,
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
    setClinicalSummary("");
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
      const rawMime = (audioBlob.type || "audio/webm").split(";")[0].trim().toLowerCase();
      const ext = rawMime.includes("mp4")
        ? "mp4"
        : rawMime.includes("ogg")
        ? "ogg"
        : rawMime.includes("wav")
        ? "wav"
        : "webm";
      formData.append("audio", audioBlob, `dictation.${ext}`);
      formData.append("doctorId", effectiveDoctorId);
      if (selectedPatient?.id) {
        formData.append("patientId", selectedPatient.id);
      }
      if (activeAppointmentId) formData.append("appointmentId", activeAppointmentId);
      if (activeBranchId) formData.append("branchId", activeBranchId);

      const res = await fetch("/api/crm/copilot/dictate", {
        method: "POST",
        body: formData,
      });

      const contentType = res.headers.get("content-type") || "";
      const data = contentType.includes("application/json")
        ? await res.json()
        : null;
      if (!res.ok || !data?.success) {
        throw new Error(
          data?.error ||
            (res.status === 504
              ? "Transcription timed out. Please try a shorter recording or retry."
              : res.status === 413
              ? "Audio recording exceeds the 10 MB limit."
              : `Dictation request failed (HTTP ${res.status}).`)
        );
      }

      applyDictationResponse(data);

      const summaryCard = buildDictationSummaryFromResponse(data);
      const rxCount = data.groundedMedicines?.length || 0;
      const billCount = data.groundedBillableItems?.length || 0;
      const billSuffix = data.invoice?.invoiceNumber
        ? ` and Draft Invoice #${data.invoice.invoiceNumber} (${billCount} item${billCount === 1 ? "" : "s"})`
        : billCount > 0
        ? ` and ${billCount} billable item(s)`
        : "";
      const workupNote = data.workupConsultation?.id
        ? " Clinical Case Sheet saved to Medical Workup."
        : "";
      const patientNote = data.requiresPatientBinding
        ? " Complete or verify the required patient details (*) in the right panel before saving or approving."
        : " Verify dosages and details in the right panel.";

      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: `Voice consultation transcribed and grounded against clinic formulary. Draft Prescription updated (${rxCount} medication${rxCount === 1 ? "" : "s"})${billSuffix}.${workupNote}${patientNote}`,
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
          branchId: activeBranchId || undefined,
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

  // Apply live conversational draft edits from Copilot's `patch_active_draft` tool
  const applyLiveDraftPatch = React.useCallback(
    (patch: CopilotDraftPatch, summary: string) => {
      if (isApproved) return;
      if (typeof patch.chiefComplaint === "string") setChiefComplaint(patch.chiefComplaint);
      if (typeof patch.diagnosis === "string") setDiagnosis(patch.diagnosis);
      if (typeof patch.clinicalAdvice === "string") setClinicalAdvice(patch.clinicalAdvice);
      if (typeof patch.followUpDays === "number") setFollowUpDays(patch.followUpDays);
      if (typeof patch.followUpInstructions === "string") {
        setFollowUpInstructions(patch.followUpInstructions);
      }
      if (patch.addSymptoms?.length || patch.removeSymptoms?.length) {
        setSymptoms((prev) => {
          const removeSet = new Set((patch.removeSymptoms || []).map((s) => s.toLowerCase()));
          let next = prev.filter((s) => !removeSet.has(s.toLowerCase()));
          const seen = new Set(next.map((s) => s.toLowerCase()));
          for (const sym of patch.addSymptoms || []) {
            if (!seen.has(sym.toLowerCase())) {
              seen.add(sym.toLowerCase());
              next = [...next, sym];
            }
          }
          return next;
        });
      }
      if (patch.addMedicines?.length || patch.removeMedicines?.length) {
        setPrescriptionItems((prev) => {
          const removeList = (patch.removeMedicines || []).map((s) => s.toLowerCase());
          let next = prev.filter((m) => {
            const name = (m.brandName || m.spokenName || "").toLowerCase();
            return !removeList.some((r) => name.includes(r));
          });
          for (const med of patch.addMedicines || []) {
            const idx = next.findIndex(
              (m) => (m.brandName || m.spokenName || "").toLowerCase() === med.brandName.toLowerCase()
            );
            const entry: GroundedPrescriptionItem = {
              spokenName: med.brandName,
              brandName: med.brandName,
              genericName: null,
              medicineMasterId: null,
              strength: null,
              dosage: med.dosage || "",
              frequency: med.frequency || "",
              durationDays: med.durationDays || 0,
              instructions: med.instructions || undefined,
              confidence: 1,
              matchScore: 1,
              needsReview: !med.dosage || !med.frequency || !med.durationDays,
            };
            if (idx >= 0) {
              next = next.map((m, i) => (i === idx ? { ...m, ...entry } : m));
            } else {
              next = [...next, entry];
            }
          }
          return next;
        });
      }
      if (patch.addTherapies?.length || patch.removeTherapies?.length) {
        setTherapies((prev) => {
          const removeList = (patch.removeTherapies || []).map((s) => s.toLowerCase());
          let next = prev.filter(
            (t) => !removeList.some((r) => t.therapyName.toLowerCase().includes(r))
          );
          for (const th of patch.addTherapies || []) {
            next = [
              ...next,
              {
                therapyName: th.therapyName,
                frequency: th.frequency || "",
                duration: th.duration || "",
                instructions: th.instructions || "",
              },
            ];
          }
          return next;
        });
      }
      if (patch.addBillableItems?.length || patch.removeBillableItems?.length) {
        setInvoiceItems((prev) => {
          const removeList = (patch.removeBillableItems || []).map((s) => s.toLowerCase());
          let next = prev.filter((b) => {
            const desc = (b.description || b.name || "").toLowerCase();
            return !removeList.some((r) => desc.includes(r));
          });
          for (const b of patch.addBillableItems || []) {
            const qty = b.quantity || 1;
            const unitPrice = b.unitPrice || 0;
            const amount = qty * unitPrice;
            next = [
              ...next,
              {
                id: crypto.randomUUID(),
                name: b.description,
                description: b.description,
                quantity: qty,
                unitPrice,
                amount,
                taxRate: 0,
                taxAmount: 0,
                total: amount,
                tariffId: null,
                priceSource: "DOCTOR_OVERRIDE",
                confidence: 1,
                matchScore: 1,
                needsReview: unitPrice === 0,
              },
            ];
          }
          return next;
        });
      }
      setToastNotification({ type: "success", message: summary });
    },
    [isApproved]
  );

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
    setChatStatusMessage("Eva AI is thinking...");

    try {
      const response = await fetch("/api/crm/copilot/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          patientId: selectedPatient?.id || undefined,
          appointmentId: activeAppointmentId || undefined,
          doctorId: selectedDoctorId || undefined,
          branchId: activeBranchId || undefined,
          activeDraft: hasDrafts
            ? {
                chiefComplaint,
                symptoms,
                diagnosis,
                clinicalAdvice,
                followUpDays,
                followUpInstructions,
                medicines: prescriptionItems.map((m) => ({
                  brandName: m.brandName,
                  dosage: m.dosage,
                  frequency: m.frequency,
                  durationDays: m.durationDays,
                })),
                therapies: therapies.map((t) => ({
                  therapyName: t.therapyName,
                  frequency: t.frequency,
                  duration: t.duration,
                })),
                billableItems: invoiceItems.map((b) => ({
                  description: b.description || b.name,
                  quantity: b.quantity,
                  amount: b.amount,
                })),
                isApproved,
              }
            : null,
          history: messages.slice(-8).map((m) => ({ role: m.role, content: m.content })),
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
            } else if (event.type === "draft_patch") {
              applyLiveDraftPatch(event.patch, event.summary);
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

  // Handle interactive action card confirmations (all HITL CRM actions)
  const handleConfirmAction = async (
    msgId: string,
    cardType: CopilotActionCardType,
    payload: Record<string, any>
  ) => {
    setConfirmingAction(msgId);
    try {
      const body = mapActionCardToConfirmPayload(
        { cardType, payload },
        { fallbackBranchId: activeBranchId ?? null }
      );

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

  /** Shows the note in the conversation and turns it into drafts. */
  const runTextDictation = async (text: string): Promise<boolean> => {
    setMessages((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        role: "user",
        content: text,
      },
    ]);
    const summaryCard = await handleDictateText(text);
    if (!summaryCard) return false;
    setMessages((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        role: "assistant",
        content: `Analyzed clinical notes and grounded formulary against your clinic catalog. Updated the Draft Prescription and OPD Invoice${
          selectedPatient
            ? ` for ${selectedPatient.fullName}.`
            : ". Review the required patient details (*) in the right panel before saving or approving."
        }`,
        dictationSummary: summaryCard,
      },
    ]);
    return true;
  };

  // Handle Composer submission (Smart Auto Routing: Dictation vs Chat)
  const handleComposerSubmit = async () => {
    const text = composerText.trim();
    if (!text || isStreaming || isDictating) return;

    setComposerText("");

    const isClinicalDictation =
      composerMode === "dictation" ||
      (composerMode === "auto" && detectClinicalDictationIntent(text));

    if (isClinicalDictation) {
      await runTextDictation(text);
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
    setSymptoms([]);
    setDiagnosis("");
    setFollowUpDays(null);
    setFollowUpInstructions("");
    setClinicalAdvice("");
    setTherapies([]);
    setClinicalSummary("");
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
      <div className="flex-1 flex flex-col min-w-0 max-w-full overflow-hidden bg-slate-50/40">
        {/* Top Header Bar */}
        <div className="px-4 py-2.5 border-b border-slate-200/80 bg-white/95 backdrop-blur-xs flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsRailOpen((v) => !v)}
              className="h-8 text-xs gap-1.5 rounded-lg border-slate-200/90 text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-all duration-150 active:scale-[0.98] cursor-pointer shrink-0"
              title={isRailOpen ? "Hide patient & queue rail" : "Show patient & queue rail"}
            >
              <Users className="h-3.5 w-3.5 text-[#2563EB]" />
              <span className="hidden sm:inline font-medium">
                {isRailOpen ? "Hide Queue" : "Patients & Queue"}
              </span>
              {queue.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-blue-50 text-[#2563EB] text-[10px] font-bold tabular-nums">
                  {queue.length}
                </span>
              )}
            </Button>

            <div className="h-4 w-px bg-slate-200 hidden sm:block shrink-0" />

            <div className="flex items-center gap-2 min-w-0">
              <EvaAvatar
                size="sm"
                state={
                  isRecordingState
                    ? "listening"
                    : isDictating || isStreaming
                    ? "thinking"
                    : "idle"
                }
                showAura={isRecordingState || isDictating || isStreaming}
              />
              <div className="flex items-center gap-2 min-w-0">
                <h1 className="text-[13px] font-bold tracking-tight text-slate-900 truncate">
                  Eva AI
                </h1>
                {selectedPatient ? (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200/90 truncate">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
                    <span className="truncate">{selectedPatient.fullName}</span>
                    <span className="font-mono text-[10px] text-emerald-700/80 hidden md:inline">
                      {selectedPatient.uhid}
                    </span>
                  </span>
                ) : hasDrafts ? (
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full border transition-colors",
                      patientDraftValidation.isValid
                        ? "text-emerald-800 bg-emerald-50 border-emerald-200"
                        : "text-amber-800 bg-amber-50 border-amber-200"
                    )}
                  >
                    <span
                      className={cn(
                        "h-1.5 w-1.5 rounded-full shrink-0",
                        patientDraftValidation.isValid ? "bg-emerald-500" : "bg-amber-500"
                      )}
                    />
                    Walk-in Draft ({patientDraftValidation.isValid ? "Ready" : `${patientDraftValidation.missingCount} req`})
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {hasEncounterStarted && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleResetConsultation}
                className="h-8 text-xs gap-1.5 rounded-lg border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-all duration-150 active:scale-[0.98] cursor-pointer"
                title="Start a fresh consultation encounter"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">New Consult</span>
              </Button>
            )}

            <div className="flex items-center gap-1.5 text-[11px] text-slate-600 bg-slate-50 border border-slate-200/80 px-2.5 py-1.5 rounded-lg">
              <span className="h-1.5 w-1.5 rounded-full bg-[#2563EB] shrink-0" />
              <span className="text-slate-400 hidden sm:inline">Desk:</span>
              <strong className="text-slate-800 font-semibold truncate max-w-[150px]">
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
          {/* LEFT PANE: Centered Modern AI Hero OR Active Conversation Stream + Unified Composer */}
          <div
            className={cn(
              "flex flex-col min-w-0 min-h-0 bg-white transition-all duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]",
              hasDrafts
                ? "lg:w-[39%] xl:w-[37%] lg:shrink-0 lg:border-r lg:border-slate-200/90"
                : "flex-1",
              !hasEncounterStarted && "justify-center"
            )}
          >
            {/* 1. HERO GREETING HEADER (Only before encounter starts) */}
            {!hasEncounterStarted && (
              <div className="max-w-2xl w-full mx-auto px-4 sm:px-6 pt-5 pb-3 text-center space-y-2.5 animate-in fade-in slide-in-from-bottom-2 duration-300">
                <div className="flex justify-center pb-1">
                  <EvaAvatar
                    size="hero"
                    state={
                      isRecordingState
                        ? "listening"
                        : isDictating || isStreaming
                        ? "thinking"
                        : "idle"
                    }
                    showAura={true}
                  />
                </div>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-sky-50/90 border border-sky-200/80 text-[11px] font-medium text-sky-800">
                  <span
                    className={cn(
                      "h-2 w-2 rounded-full",
                      selectedPatient ? "bg-emerald-500" : "bg-[#2563EB]"
                    )}
                  />
                  {selectedPatient ? (
                    <span>
                      Eva AI · Consulting{" "}
                      <strong className="text-slate-900 font-semibold">
                        {selectedPatient.fullName}
                      </strong>
                    </span>
                  ) : (
                    <span>Eva AI · Hindi, English &amp; medical shorthand</span>
                  )}
                </div>

                <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900">
                  {activeDoctorObj?.fullName
                    ? `Ready for your next consult, Dr. ${activeDoctorObj.fullName
                        .replace(/^(Dr\.?\s*)+/i, "")
                        .split(" ")[0]}`
                    : "Ready for your next consultation"}
                </h2>
                <p className="text-xs sm:text-[13px] text-slate-500 max-w-lg mx-auto leading-relaxed">
                  Dictate symptoms, prescriptions, therapies, or billing notes to auto-fill drafts—or
                  ask about today&apos;s queue, open slots, and patient history.
                </p>
              </div>
            )}

            {/* 2. ACTIVE CONVERSATION STREAM (Only after encounter starts) */}
            {hasEncounterStarted && (
              <div className="flex-1 overflow-x-hidden lg:overflow-y-auto px-3.5 sm:px-5 py-4 min-w-0 max-w-full">
                <div
                  className={cn(
                    "space-y-4 w-full min-w-0 animate-in fade-in duration-200",
                    !hasDrafts && "max-w-3xl mx-auto"
                  )}
                >
                  {messages.length > 0 && (
                    <div className="space-y-4">
                      {messages.map((msg) => {
                        const isUser = msg.role === "user";
                        return (
                          <div
                            key={msg.id}
                            className={cn(
                              "flex gap-2.5 animate-in fade-in slide-in-from-bottom-1 duration-200",
                              isUser
                                ? "ml-auto max-w-[88%] flex-row-reverse"
                                : "mr-auto max-w-[96%]"
                            )}
                          >
                            {!isUser && (
                              <EvaAvatar
                                size="sm"
                                state={
                                  isStreaming && msg.id === messages[messages.length - 1]?.id
                                    ? "thinking"
                                    : "idle"
                                }
                                className="mt-0.5"
                              />
                            )}

                            <div className="space-y-2.5 min-w-0 flex-1">
                              <div
                                className={cn(
                                  "leading-relaxed whitespace-pre-wrap break-words text-[13px]",
                                  isUser
                                    ? "px-3.5 py-2.5 rounded-2xl rounded-tr-sm bg-[#2563EB] text-white font-medium shadow-xs"
                                    : "px-3.5 py-2.5 rounded-2xl rounded-tl-sm bg-slate-50/90 text-slate-800 border border-slate-200/80"
                                )}
                              >
                                {msg.content}
                                {isStreaming &&
                                  !isUser &&
                                  msg === messages[messages.length - 1] && (
                                    <span className="inline-block w-1.5 h-3.5 bg-[#2563EB] rounded-full animate-pulse ml-1 align-middle" />
                                  )}
                              </div>

                              {/* Structured Clinical Dictation Summary Card */}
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

                              {/* Interactive Action Card (Slot Block / Followup / Notify Staff) */}
                              {msg.actionCard && (
                                <div className="p-3.5 rounded-xl border border-slate-200 bg-white text-xs shadow-xs space-y-2.5">
                                  {msg.actionCard.cardType === "BLOCK_SLOT" && (
                                    <div className="space-y-2">
                                      <div className="flex items-center gap-1.5 font-semibold text-amber-800 uppercase tracking-wider text-[10px]">
                                        <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                                        <span>Doctor Slot Block Confirmation</span>
                                      </div>
                                      <p className="text-slate-700 leading-relaxed">
                                        <strong>Doctor:</strong>{" "}
                                        {msg.actionCard.payload.doctorName || "Assigned Doctor"}
                                        <br />
                                        <strong>Time:</strong>{" "}
                                        {new Date(
                                          msg.actionCard.payload.startAt
                                        ).toLocaleTimeString([], {
                                          hour: "2-digit",
                                          minute: "2-digit",
                                        })}{" "}
                                        –{" "}
                                        {new Date(
                                          msg.actionCard.payload.endAt
                                        ).toLocaleTimeString([], {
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
                                        <div className="p-2 rounded-lg bg-slate-50 border border-slate-200/80 text-[11px] max-h-24 overflow-y-auto">
                                          <span className="font-semibold text-slate-700 block mb-1">
                                            Affected Patients:
                                          </span>
                                          {msg.actionCard.payload.conflicts.map(
                                            (c: any, i: number) => (
                                              <div key={i} className="text-slate-600">
                                                • {c.patientName} ({c.timeSlot || "Scheduled slot"})
                                              </div>
                                            )
                                          )}
                                        </div>
                                      )}

                                      {msg.actionCard.payload.isConfirmed ? (
                                        <div className="flex items-center gap-1.5 text-emerald-700 font-semibold pt-1">
                                          <CheckCircle2 className="h-4 w-4" />
                                          <span>
                                            Slot Block Executed &amp; Reschedule Webhooks Enqueued
                                          </span>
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
                                            className="h-8 text-xs rounded-lg bg-amber-600 hover:bg-amber-700 text-white active:scale-[0.98] transition-all cursor-pointer"
                                          >
                                            {confirmingAction === msg.id ? (
                                              <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                                            ) : null}
                                            Confirm &amp; Block Slot
                                          </Button>
                                        </div>
                                      )}
                                    </div>
                                  )}

                                  {msg.actionCard.cardType === "BOOK_FOLLOWUP" && (
                                    <div className="space-y-2">
                                      <div className="flex items-center gap-1.5 font-semibold text-[#2563EB] uppercase tracking-wider text-[10px]">
                                        <Calendar className="h-3.5 w-3.5" />
                                        <span>Follow-Up Appointment Card</span>
                                      </div>
                                      <p className="text-slate-700 leading-relaxed">
                                        <strong>Patient:</strong>{" "}
                                        {msg.actionCard.payload.patientName}
                                        <br />
                                        <strong>Doctor:</strong>{" "}
                                        {msg.actionCard.payload.doctorName}
                                        <br />
                                        <strong>Proposed Slot:</strong>{" "}
                                        {msg.actionCard.payload.appointmentDate} at{" "}
                                        {msg.actionCard.payload.timeSlot}
                                      </p>

                                      {msg.actionCard.payload.isConfirmed ? (
                                        <div className="flex items-center gap-1.5 text-emerald-700 font-semibold pt-1">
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
                                            className="h-8 text-xs rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white active:scale-[0.98] transition-all cursor-pointer"
                                          >
                                            {confirmingAction === msg.id ? (
                                              <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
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
                                        <div className="flex items-center gap-1.5 font-semibold text-[#2563EB] uppercase tracking-wider text-[10px]">
                                          <Send className="h-3.5 w-3.5" />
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
                                                Array.isArray(
                                                  msg.actionCard?.payload.recipients
                                                ) &&
                                                msg.actionCard.payload.recipients.length > 1 && (
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      setMessages((prev) =>
                                                        prev.map((m) => {
                                                          if (m.id !== msg.id || !m.actionCard)
                                                            return m;
                                                          const nextRecips = (
                                                            m.actionCard.payload.recipients || []
                                                          ).filter(
                                                            (x: any) => x.userId !== r.userId
                                                          );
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
                                        <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                                          <strong>Patient:</strong>{" "}
                                          {msg.actionCard.payload.patientName}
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
                                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                                      />

                                      {msg.actionCard.payload.isConfirmed ? (
                                        <div className="flex items-center gap-1.5 text-emerald-700 font-semibold">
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
                                            className="h-8 text-xs text-slate-500 hover:text-slate-700 cursor-pointer"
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
                                            className="h-8 text-xs rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white active:scale-[0.98] transition-all cursor-pointer"
                                          >
                                            {confirmingAction === msg.id ? (
                                              <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                                            ) : (
                                              <Send className="h-3.5 w-3.5 mr-1" />
                                            )}
                                            Send Staff Notification
                                          </Button>
                                        </div>
                                      )}
                                    </div>
                                  )}

                                  {msg.actionCard.cardType === "REGISTER_PATIENT" && (
                                    <div className="space-y-2">
                                      <div className="flex items-center gap-1.5 font-semibold text-[#2563EB] uppercase tracking-wider text-[10px]">
                                        <User className="h-3.5 w-3.5" />
                                        <span>New Patient Registration Confirmation</span>
                                      </div>
                                      <p className="text-slate-700 leading-relaxed">
                                        <strong>Name:</strong> {msg.actionCard.payload.fullName}
                                        <br />
                                        <strong>Phone:</strong> {msg.actionCard.payload.phone} ·{" "}
                                        <span className="capitalize">{msg.actionCard.payload.gender}</span>
                                        {msg.actionCard.payload.age != null ? ` · ${msg.actionCard.payload.age} yrs` : ""}
                                        {msg.actionCard.payload.city ? ` · ${msg.actionCard.payload.city}` : ""}
                                      </p>
                                      {msg.actionCard.payload.isConfirmed ? (
                                        <div className="flex items-center gap-1.5 text-emerald-700 font-semibold pt-1">
                                          <CheckCircle2 className="h-4 w-4" />
                                          <span>Patient Registered in CRM</span>
                                        </div>
                                      ) : (
                                        <div className="pt-1 flex justify-end">
                                          <Button
                                            type="button"
                                            size="sm"
                                            onClick={() =>
                                              handleConfirmAction(
                                                msg.id,
                                                "REGISTER_PATIENT",
                                                msg.actionCard!.payload
                                              )
                                            }
                                            disabled={confirmingAction === msg.id}
                                            className="h-8 text-xs rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white active:scale-[0.98] transition-all cursor-pointer"
                                          >
                                            {confirmingAction === msg.id && (
                                              <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                                            )}
                                            Confirm &amp; Register Patient
                                          </Button>
                                        </div>
                                      )}
                                    </div>
                                  )}

                                  {msg.actionCard.cardType === "UPDATE_PATIENT" && (
                                    <div className="space-y-2">
                                      <div className="flex items-center gap-1.5 font-semibold text-[#2563EB] uppercase tracking-wider text-[10px]">
                                        <User className="h-3.5 w-3.5" />
                                        <span>Update Patient Record Confirmation</span>
                                      </div>
                                      <p className="text-slate-700 leading-relaxed">
                                        <strong>Patient:</strong> {msg.actionCard.payload.patientName}{" "}
                                        ({msg.actionCard.payload.patientUhid})
                                        <br />
                                        <strong>Changes:</strong>{" "}
                                        {Object.entries(msg.actionCard.payload.updates || {})
                                          .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : String(v)}`)
                                          .join(" · ")}
                                      </p>
                                      {msg.actionCard.payload.isConfirmed ? (
                                        <div className="flex items-center gap-1.5 text-emerald-700 font-semibold pt-1">
                                          <CheckCircle2 className="h-4 w-4" />
                                          <span>Patient Record Updated</span>
                                        </div>
                                      ) : (
                                        <div className="pt-1 flex justify-end">
                                          <Button
                                            type="button"
                                            size="sm"
                                            onClick={() =>
                                              handleConfirmAction(
                                                msg.id,
                                                "UPDATE_PATIENT",
                                                msg.actionCard!.payload
                                              )
                                            }
                                            disabled={confirmingAction === msg.id}
                                            className="h-8 text-xs rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white active:scale-[0.98] transition-all cursor-pointer"
                                          >
                                            {confirmingAction === msg.id && (
                                              <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                                            )}
                                            Confirm &amp; Update Patient
                                          </Button>
                                        </div>
                                      )}
                                    </div>
                                  )}

                                  {msg.actionCard.cardType === "UPDATE_APPOINTMENT_STATUS" && (
                                    <div className="space-y-2">
                                      <div className="flex items-center gap-1.5 font-semibold text-amber-800 uppercase tracking-wider text-[10px]">
                                        <Calendar className="h-3.5 w-3.5 text-amber-600" />
                                        <span>Appointment Status Update</span>
                                      </div>
                                      <p className="text-slate-700 leading-relaxed">
                                        <strong>Patient:</strong> {msg.actionCard.payload.patientName} (
                                        {msg.actionCard.payload.appointmentDate} at{" "}
                                        {msg.actionCard.payload.timeSlot})
                                        <br />
                                        <strong>Status:</strong>{" "}
                                        <span className="uppercase">{msg.actionCard.payload.currentStatus}</span> →{" "}
                                        <strong className="uppercase text-[#2563EB]">
                                          {msg.actionCard.payload.nextStatus}
                                        </strong>
                                      </p>
                                      {msg.actionCard.payload.isConfirmed ? (
                                        <div className="flex items-center gap-1.5 text-emerald-700 font-semibold pt-1">
                                          <CheckCircle2 className="h-4 w-4" />
                                          <span>Appointment Status Updated</span>
                                        </div>
                                      ) : (
                                        <div className="pt-1 flex justify-end">
                                          <Button
                                            type="button"
                                            size="sm"
                                            onClick={() =>
                                              handleConfirmAction(
                                                msg.id,
                                                "UPDATE_APPOINTMENT_STATUS",
                                                msg.actionCard!.payload
                                              )
                                            }
                                            disabled={confirmingAction === msg.id}
                                            className={cn(
                                              "h-8 text-xs rounded-lg text-white active:scale-[0.98] transition-all cursor-pointer",
                                              msg.actionCard.payload.nextStatus === "cancelled"
                                                ? "bg-rose-600 hover:bg-rose-700"
                                                : "bg-[#2563EB] hover:bg-blue-700"
                                            )}
                                          >
                                            {confirmingAction === msg.id && (
                                              <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                                            )}
                                            Confirm Status Change
                                          </Button>
                                        </div>
                                      )}
                                    </div>
                                  )}

                                  {msg.actionCard.cardType === "RESCHEDULE_APPOINTMENT" && (
                                    <div className="space-y-2">
                                      <div className="flex items-center gap-1.5 font-semibold text-amber-800 uppercase tracking-wider text-[10px]">
                                        <Calendar className="h-3.5 w-3.5 text-amber-600" />
                                        <span>Move Appointment</span>
                                      </div>
                                      <p className="text-slate-700 leading-relaxed">
                                        {msg.actionCard.payload.summary}
                                      </p>
                                      {msg.actionCard.payload.isConfirmed ? (
                                        <div className="flex items-center gap-1.5 text-emerald-700 font-semibold pt-1">
                                          <CheckCircle2 className="h-4 w-4" />
                                          <span>Appointment Moved</span>
                                        </div>
                                      ) : (
                                        <div className="pt-1 flex justify-end">
                                          <Button
                                            type="button"
                                            size="sm"
                                            onClick={() =>
                                              handleConfirmAction(
                                                msg.id,
                                                "RESCHEDULE_APPOINTMENT",
                                                msg.actionCard!.payload
                                              )
                                            }
                                            disabled={confirmingAction === msg.id}
                                            className="h-8 text-xs rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 active:scale-[0.98] transition-all cursor-pointer"
                                          >
                                            {confirmingAction === msg.id && (
                                              <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                                            )}
                                            Confirm New Time
                                          </Button>
                                        </div>
                                      )}
                                    </div>
                                  )}

                                  {msg.actionCard.cardType === "CREATE_ENQUIRY" && (
                                    <div className="space-y-2">
                                      <div className="flex items-center gap-1.5 font-semibold text-[#2563EB] uppercase tracking-wider text-[10px]">
                                        <FileText className="h-3.5 w-3.5" />
                                        <span>New Enquiry Ticket Confirmation</span>
                                      </div>
                                      <p className="text-slate-700 leading-relaxed">
                                        <strong>Lead:</strong> {msg.actionCard.payload.patientName} (
                                        {msg.actionCard.payload.phone})
                                        {msg.actionCard.payload.chiefComplaint && (
                                          <>
                                            <br />
                                            <strong>Reason:</strong> {msg.actionCard.payload.chiefComplaint}
                                          </>
                                        )}
                                      </p>
                                      {msg.actionCard.payload.isConfirmed ? (
                                        <div className="flex items-center gap-1.5 text-emerald-700 font-semibold pt-1">
                                          <CheckCircle2 className="h-4 w-4" />
                                          <span>Enquiry Ticket Created</span>
                                        </div>
                                      ) : (
                                        <div className="pt-1 flex justify-end">
                                          <Button
                                            type="button"
                                            size="sm"
                                            onClick={() =>
                                              handleConfirmAction(
                                                msg.id,
                                                "CREATE_ENQUIRY",
                                                msg.actionCard!.payload
                                              )
                                            }
                                            disabled={confirmingAction === msg.id}
                                            className="h-8 text-xs rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white active:scale-[0.98] transition-all cursor-pointer"
                                          >
                                            {confirmingAction === msg.id && (
                                              <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                                            )}
                                            Confirm &amp; Log Enquiry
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
                    <div className="flex items-center gap-2 text-[#2563EB] bg-blue-50/70 border border-blue-100 rounded-full px-3 py-1 text-[11px] font-medium w-fit ml-9 animate-in fade-in duration-200">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      <span>{chatStatusMessage}</span>
                    </div>
                  )}
                </div>
                <div ref={messagesEndRef} />
              </div>
            )}

            {/* 3. SINGLE UNIFIED COMPOSER + INLINE VOICE CONSOLE (Centered in Hero, Docked in Active) */}
            <div
              className={cn(
                "shrink-0 transition-all duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]",
                hasEncounterStarted
                  ? "border-t border-slate-200/90 bg-white/95 backdrop-blur-xs p-3 sm:px-4"
                  : "px-4 sm:px-6 pb-4"
              )}
            >
              <div
                className={cn(
                  "space-y-2.5 w-full mx-auto",
                  !hasEncounterStarted
                    ? "max-w-2xl"
                    : !hasDrafts
                    ? "max-w-3xl"
                    : "max-w-full"
                )}
              >
                {/* Live Inline Voice Recording & Extraction Console (Renders only when active) */}
                <DictationWorkspace
                  ref={dictationRef}
                  onDictateAudio={handleDictateAudio}
                  branchId={activeBranchId ?? null}
                  onDictateText={async (t) => {
                    const done = await runTextDictation(t);
                    // The spoken words stay available for another try.
                    if (!done) setComposerText(t);
                    return done;
                  }}
                  isProcessing={isDictating}
                  statusMessage={dictationStatus}
                  hasPatient={!!selectedPatient}
                  patientName={selectedPatient?.fullName}
                  disabled={false}
                  collapsed={false}
                  onRecordingChange={handleRecordingChange}
                />

                {/* Elevated Modern AI Input Card */}
                <div
                  className={cn(
                    "rounded-2xl border bg-white transition-all duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]",
                    isRecordingState
                      ? "border-rose-300 ring-4 ring-rose-500/10 shadow-sm"
                      : "border-slate-200/90 shadow-sm hover:border-slate-300 focus-within:border-[#2563EB] focus-within:ring-4 focus-within:ring-[#2563EB]/10"
                  )}
                >
                  <div className="px-3.5 pt-3 pb-1.5">
                    <textarea
                      ref={composerTextareaRef}
                      value={composerText}
                      onChange={(e) => setComposerText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          handleComposerSubmit();
                        }
                      }}
                      rows={hasEncounterStarted ? 1 : 2}
                      placeholder={
                        composerMode === "dictation"
                          ? "Type or paste clinical notes (e.g. 'Aarav 12M, blurred vision 5d, Refresh Tears QID 15d, Vision Therapy 3 sessions')..."
                          : composerMode === "chat"
                          ? "Ask Eva AI (e.g. 'Who is next in queue?', 'Check tomorrow's slots', '@reception send follow-up')..."
                          : hasDrafts
                          ? "Dictate follow-up additions (merges into draft) or ask Eva AI anything..."
                          : "Dictate clinical notes to fill Rx & Bill, or ask Eva AI about your clinic..."
                      }
                      className="w-full bg-transparent border-0 resize-none text-[13px] leading-5 text-slate-900 focus:outline-none max-h-36 min-h-[24px] placeholder:text-slate-400 font-sans"
                    />
                  </div>

                  {/* Composer Action Toolbar */}
                  <div className="px-2.5 pb-2.5 pt-1 flex flex-wrap items-center justify-between gap-2">
                    {/* Left: Mode Segmented Pill (Auto | Dictate | Ask) + Live Intent Hint */}
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-100/90 border border-slate-200/70">
                        {(
                          [
                            { id: "auto", label: "Auto", icon: Wand2 },
                            { id: "dictation", label: "Dictate", icon: AudioLines },
                            { id: "chat", label: "Ask", icon: MessageSquare },
                          ] as const
                        ).map((mode) => {
                          const Icon = mode.icon;
                          const isActive = composerMode === mode.id;
                          return (
                            <button
                              key={mode.id}
                              type="button"
                              onClick={() => setComposerMode(mode.id)}
                              className={cn(
                                "px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all duration-150 flex items-center gap-1 cursor-pointer",
                                isActive
                                  ? "bg-white text-[#2563EB] shadow-2xs"
                                  : "text-slate-500 hover:text-slate-800"
                              )}
                            >
                              <Icon className="h-3 w-3 shrink-0" />
                              <span>{mode.label}</span>
                            </button>
                          );
                        })}
                      </div>

                      {composerMode === "auto" && composerText.trim().length > 0 && (
                        <span
                          className={cn(
                            "hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border animate-in fade-in duration-150",
                            resolvedComposerIntent === "dictation"
                              ? "bg-blue-50 text-[#2563EB] border-blue-200/80"
                              : "bg-slate-100 text-slate-600 border-slate-200/80"
                          )}
                        >
                          <span
                            className={cn(
                              "h-1.5 w-1.5 rounded-full",
                              resolvedComposerIntent === "dictation"
                                ? "bg-[#2563EB]"
                                : "bg-slate-400"
                            )}
                          />
                          {resolvedComposerIntent === "dictation"
                            ? hasDrafts
                              ? "Will merge into Rx & Bill"
                              : "Will extract Rx & Bill"
                            : "Will ask Copilot"}
                        </span>
                      )}
                    </div>

                    {/* Right: Primary Voice Dictation CTA + Submit Button */}
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setIsRailOpen(false);
                          dictationRef.current?.startRecording();
                        }}
                        disabled={isDictating || isRecordingState}
                        title="Start voice consultation dictation"
                        className={cn(
                          "h-8 px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all duration-150 active:scale-[0.98] cursor-pointer border",
                          isRecordingState
                            ? "bg-rose-600 text-white border-rose-600 shadow-xs"
                            : "bg-blue-50/90 hover:bg-blue-100 text-[#2563EB] border-blue-200/80"
                        )}
                      >
                        <Mic className={cn("h-3.5 w-3.5", isRecordingState && "animate-pulse")} />
                        <span>{isRecordingState ? "Listening..." : "Dictate"}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleComposerSubmit}
                        disabled={!composerText.trim() || isStreaming || isDictating}
                        title={
                          resolvedComposerIntent === "dictation"
                            ? "Extract clinical draft"
                            : "Send to Copilot"
                        }
                        className={cn(
                          "h-8 w-8 rounded-xl flex items-center justify-center shrink-0 transition-all duration-150 active:scale-[0.96] cursor-pointer",
                          composerText.trim() && !isStreaming && !isDictating
                            ? "bg-[#2563EB] hover:bg-blue-700 text-white shadow-xs"
                            : "bg-slate-100 text-slate-400 cursor-not-allowed"
                        )}
                      >
                        {isStreaming || isDictating ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <ArrowUp className="h-4 w-4 stroke-[2.25]" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* 4. QUICK ACTIONS GRID (Only before encounter starts) */}
            {!hasEncounterStarted && (
              <div className="max-w-2xl w-full mx-auto px-4 sm:px-6 pb-8 space-y-3 animate-in fade-in slide-in-from-bottom-2 duration-300">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {STARTER_PROMPTS.map((chip, i) => {
                    const Icon = chip.icon;
                    return (
                      <button
                        key={i}
                        type="button"
                        onClick={() => {
                          setComposerMode("chat");
                          handleSendMessage(chip.query);
                        }}
                        className="group text-left p-3 rounded-xl border border-slate-200/80 bg-white hover:border-[#2563EB]/40 hover:bg-slate-50/70 hover:shadow-xs transition-all duration-150 active:scale-[0.98] flex items-start gap-2.5 cursor-pointer"
                      >
                        <div
                          className={cn(
                            "h-7 w-7 rounded-lg flex items-center justify-center shrink-0 transition-colors duration-150",
                            chip.accent
                          )}
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-800 group-hover:text-slate-950">
                            {chip.title}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate mt-0.5">
                            {chip.label}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center justify-center pt-1">
                  <button
                    type="button"
                    onClick={handleLoadSampleVisit}
                    disabled={isDictating || isStreaming}
                    className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 hover:text-[#2563EB] transition-colors cursor-pointer"
                  >
                    <AudioLines className="h-3.5 w-3.5" />
                    <span>Try a sample Hinglish clinical dictation</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* RIGHT PANE: Clinical Drafts (Patient Details, Rx, Bill) + Docked Right-Aligned Action Bar */}
          {hasDrafts && (
            <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-slate-50/80 animate-in fade-in slide-in-from-right-3 duration-250 ease-[cubic-bezier(0.23,1,0.32,1)]">
              {/* Draft Panel Header & Segmented Section Tabs (Patient Details | Prescription | Bill) */}
              <div className="shrink-0 bg-white border-b border-slate-200/90 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 bg-slate-100/90 p-0.5 rounded-xl border border-slate-200/80 overflow-x-auto max-w-full">
                  <button
                    type="button"
                    onClick={() => setDraftViewTab("patient")}
                    className={cn(
                      "px-3 py-1.5 rounded-lg text-xs font-semibold transition-all duration-150 flex items-center gap-1.5 cursor-pointer whitespace-nowrap",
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
                          "px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums",
                          showPatientValidationErrors
                            ? "bg-rose-100 text-rose-700"
                            : "bg-amber-100 text-amber-800"
                        )}
                      >
                        {patientDraftValidation.missingCount} req
                      </span>
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setDraftViewTab("rx")}
                    className={cn(
                      "px-3 py-1.5 rounded-lg text-xs font-semibold transition-all duration-150 flex items-center gap-1.5 cursor-pointer whitespace-nowrap",
                      draftViewTab === "rx"
                        ? "bg-white text-[#2563EB] shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    )}
                  >
                    <Pill className="h-3.5 w-3.5 shrink-0" />
                    <span>Prescription</span>
                    <span
                      className={cn(
                        "px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums",
                        draftViewTab === "rx"
                          ? "bg-blue-50 text-[#2563EB]"
                          : "bg-slate-200/80 text-slate-700"
                      )}
                    >
                      {prescriptionItems.length + therapies.length}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDraftViewTab("bill")}
                    className={cn(
                      "px-3 py-1.5 rounded-lg text-xs font-semibold transition-all duration-150 flex items-center gap-1.5 cursor-pointer whitespace-nowrap",
                      draftViewTab === "bill"
                        ? "bg-white text-[#2563EB] shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    )}
                  >
                    <Receipt className="h-3.5 w-3.5 shrink-0" />
                    <span>Bill</span>
                    <span
                      className={cn(
                        "px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums",
                        draftViewTab === "bill"
                          ? "bg-blue-50 text-[#2563EB]"
                          : "bg-slate-200/80 text-slate-700"
                      )}
                    >
                      {invoiceItems.length}
                    </span>
                  </button>
                </div>

                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 font-semibold px-2.5 py-1 rounded-full text-[10px] border shrink-0",
                    isApproved
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : "bg-amber-50/80 text-amber-800 border-amber-200/80"
                  )}
                >
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      isApproved ? "bg-emerald-500" : "bg-amber-500"
                    )}
                  />
                  {isApproved ? "Approved & Locked" : "Draft Mode"}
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
          workupSummary: resolvedClinicalSummary || undefined,
          causeLabel: undefined,
        }}
        doctor={activeDoctorObj}
        patient={printablePatient}
      />
    </div>
  );
}
