"use client";

import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { DateInputDDMMYYYY, formatIsoToDDMMYYYY } from "@/components/ui/date-input-ddmmyyyy";
import { invalidateSwrCache } from "@/lib/client-swr";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { handleEnterNavigation } from "@/utils/form-navigation";
import { formatSlot12h, getLocalDateStr } from "@/utils/appointment-time";
import {
  computeRangeDurationMinutes,
  nextSlotRange,
} from "@/utils/appointment-slot-range";
import { useActiveBranch } from "@/hooks/useActiveBranch";
import { AppointmentService } from "@/services/appointment.service";
import { readSwrCache, writeSwrCache } from "@/lib/client-swr";
import { TokenSlipPrintModal } from "@/components/appointments/TokenSlipPrintModal";
import {
  SharedPhonePromptDialog,
  type SharedPhonePatientCandidate,
} from "@/components/appointments/SharedPhonePromptDialog";
import {
  RecurringSessionScheduler,
  type VisitBookingMode,
  type RecurringSessionDraft,
  type MatrixSlotOption,
} from "@/components/appointments/RecurringSessionScheduler";
import {
  TherapyStationSlotPicker,
  type SelectedTherapySession,
} from "@/components/therapy/TherapyStationSlotPicker";
import type { Appointment, Patient } from "@/types/hms";
import {
  Clock,
  UserCheck,
  Search,
  Zap,
  X,
  Check,
  Loader2,
  AlertCircle,
  Phone,
  User,
  MapPin,
  ShieldAlert,
  CalendarClock,
} from "lucide-react";
import { StaffMentionInput, type StaffMentionOption } from "@/components/notifications/StaffMentionInput";
import { dispatchStaffMentions } from "@/lib/notifications/dispatch-client";
import { toast } from "sonner";
import { PrescribedTherapyPicker } from "@/components/therapy/PrescribedTherapyPicker";
import type { TherapyOrderView } from "@/lib/opd/therapy-plan";

interface AppointmentBookingModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onBookSuccess?: (appointment: Appointment) => void;
  isQuickWalkIn?: boolean;
  initialPatient?: Patient | null;
  initialDate?: string;
  initialDoctorId?: string;
  initialTimeSlot?: string;
  initialChiefComplaints?: string;
  /** Optional initial visit mode (e.g. CARE_PLAN when launched from the Therapy Plans tab). */
  initialVisitMode?: VisitBookingMode;
  /** The prescribed therapy plan to book sessions for. */
  initialCarePlanId?: string;
  initialEnquiryTicket?: {
    id: string;
    patientName: string;
    phone: string;
    branchId?: string | null;
    preferredAppointmentTypeId?: string | null;
    preferredDate?: string | null;
    chiefComplaint?: string | null;
    channel?: string;
    referralSource?: string | null;
    referringDoctorName?: string | null;
  } | null;
}

interface BranchOption {
  id: string;
  name: string;
  branchCode: string;
  branchType: "PRIMARY" | "OUTSTATION";
  isPrimary: boolean;
  advanceBookingWindowDays: number;
}

interface AppointmentTypeOption {
  id: string;
  code: string;
  name: string;
  category: string;
  durationMinutes: number;
  durationMaxMinutes: number | null;
  bufferAfterMinutes: number;
  practitionerRule: string;
  preferredDoctorId: string | null;
  allowedBranchIds?: string[];
  allowedDoctorIds?: string[];
  isActive?: boolean;
  preRegMode: string;
  requiresReferral: boolean;
  requiresExistingPatient: boolean;
  allowExistingOrReferral: boolean;
  requiresDoctorApproval: boolean;
  defaultFee?: number | null;
}

interface DoctorBranchAssignmentOption {
  branchId: string;
  assignmentMode: string;
  minNoticeHours: number;
  isActive?: boolean;
  allowedAppointmentTypeCodes?: string[];
}

interface DoctorOption {
  id: string;
  fullName: string;
  roleTitle?: string | null;
  specialty: string;
  consultationFee: string;
  minAdvanceNoticeHours: number;
  isActive?: boolean;
  coveredAppointmentTypeCodes?: string[];
  blockedAppointmentTypeCodes?: string[];
  branchAssignments?: DoctorBranchAssignmentOption[];
}

function isClientPractitionerEligibleForType(params: {
  appointmentType: AppointmentTypeOption;
  doctor: DoctorOption;
  assignment?: DoctorBranchAssignmentOption | null;
  branchId?: string;
}): boolean {
  const { appointmentType, doctor, assignment, branchId } = params;
  if (appointmentType.isActive === false || doctor.isActive === false) return false;

  const allowedBranchIds = appointmentType.allowedBranchIds || [];
  if (branchId && allowedBranchIds.length > 0 && !allowedBranchIds.includes(branchId)) {
    return false;
  }

  const blockedCodes = doctor.blockedAppointmentTypeCodes || [];
  if (blockedCodes.includes(appointmentType.code)) {
    return false;
  }

  const coveredCodes = doctor.coveredAppointmentTypeCodes || [];
  if (coveredCodes.length > 0 && !coveredCodes.includes(appointmentType.code)) {
    return false;
  }

  if (branchId) {
    if (!assignment || assignment.isActive === false || assignment.assignmentMode === "UNAVAILABLE") {
      return false;
    }
    const branchAllowedCodes = assignment.allowedAppointmentTypeCodes || [];
    if (branchAllowedCodes.length > 0 && !branchAllowedCodes.includes(appointmentType.code)) {
      return false;
    }
  }

  const allowedDocIds = appointmentType.allowedDoctorIds || [];
  switch (appointmentType.practitionerRule) {
    case "REQUIRED":
      if (appointmentType.preferredDoctorId && doctor.id !== appointmentType.preferredDoctorId) {
        return false;
      }
      if (allowedDocIds.length > 0 && !allowedDocIds.includes(doctor.id)) {
        return false;
      }
      return true;
    case "SPECIFIC_LIST":
    case "PREFERRED":
    case "ANY_AVAILABLE":
    default:
      if (allowedDocIds.length > 0 && !allowedDocIds.includes(doctor.id)) {
        return false;
      }
      return true;
  }
}

interface LiveSlot {
  slotStart: string;
  slotEnd: string;
  timeSlot: string;
  localDisplay: string;
  durationMinutes?: number;
  bufferMinutes?: number;
}

interface SlotRecommendation {
  nextBranchSlots: Array<{
    date: string;
    doctorId: string;
    doctorName: string;
    slot: LiveSlot;
  }>;
  alternateBranches: Array<{
    branchId: string;
    branchName: string;
    branchCode: string;
    doctorId: string;
    doctorName: string;
    date: string;
    slots: LiveSlot[];
  }>;
}

let bookingMetadataCache: {
  orgKey: string;
  branches: BranchOption[];
  allAppointmentTypes: AppointmentTypeOption[];
  allDoctors: DoctorOption[];
  selectedBranchId: string;
  selectedTypeId: string;
  selectedDoctorId: string;
} | null = null;

function getActiveOrgCacheKey(): string {
  if (typeof window === "undefined") return "default";
  try {
    return window.localStorage.getItem("hms_last_active_org_id") || "default";
  } catch {
    return "default";
  }
}

function readBookingMetadataCache() {
  if (bookingMetadataCache && bookingMetadataCache.orgKey === getActiveOrgCacheKey()) {
    return bookingMetadataCache;
  }
  const stored = readSwrCache<typeof bookingMetadataCache>("booking:meta:v1", 10 * 60 * 1000);
  if (stored && stored.orgKey === getActiveOrgCacheKey()) {
    bookingMetadataCache = stored;
    return stored;
  }
  return null;
}

function formatSlotEndDisplay(slotEndIso: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(new Date(slotEndIso));
  } catch {
    return "";
  }
}

function resolveDoctorFee(doc: DoctorOption | null | undefined): number {
  if (!doc?.consultationFee) return 0;
  const parsed = parseFloat(doc.consultationFee);
  return Number.isFinite(parsed) ? parsed : 0;
}

function resolveBookingFee(
  typeObj: AppointmentTypeOption | null | undefined,
  doc: DoctorOption | null | undefined
): number {
  const doctorFee = resolveDoctorFee(doc);
  if (doctorFee > 0) {
    return doctorFee;
  }
  if (
    typeObj &&
    typeof typeObj.defaultFee === "number" &&
    Number.isFinite(typeObj.defaultFee) &&
    typeObj.defaultFee > 0
  ) {
    return typeObj.defaultFee;
  }
  return 0;
}

export function AppointmentBookingModal({
  open,
  onOpenChange,
  onBookSuccess,
  isQuickWalkIn = false,
  initialPatient = null,
  initialDate,
  initialDoctorId,
  initialTimeSlot,
  initialChiefComplaints,
  initialVisitMode = "CONSULTATION",
  initialCarePlanId,
  initialEnquiryTicket = null,
}: AppointmentBookingModalProps) {
  const { activeBranchId } = useActiveBranch();

  const [branches, setBranches] = React.useState<BranchOption[]>(
    () => readBookingMetadataCache()?.branches || []
  );
  const [selectedBranchId, setSelectedBranchId] = React.useState<string>(
    () => readBookingMetadataCache()?.selectedBranchId || ""
  );

  const [allAppointmentTypes, setAllAppointmentTypes] = React.useState<AppointmentTypeOption[]>(
    () => readBookingMetadataCache()?.allAppointmentTypes || []
  );
  const [selectedTypeId, setSelectedTypeId] = React.useState<string>(
    () => readBookingMetadataCache()?.selectedTypeId || ""
  );

  const [allDoctors, setAllDoctors] = React.useState<DoctorOption[]>(
    () => readBookingMetadataCache()?.allDoctors || []
  );
  const [canOverrideDuration, setCanOverrideDuration] = React.useState(false);
  /** The time asked for when the form opened, until it is chosen or the day or doctor changes. */
  const initialTimeSlotRef = React.useRef<string>("");
  const openedDateRef = React.useRef("");
  const [missedSlot, setMissedSlot] = React.useState<string | null>(null);
  const bookingIdempotencyKeyRef = React.useRef<string>("");
  const [contextLoaded, setContextLoaded] = React.useState(false);
  const [loadingDoctors, setLoadingDoctors] = React.useState(false);

  const slotsCacheRef = React.useRef<
    Map<
      string,
      {
        slots: LiveSlot[];
        matrixSlots?: MatrixSlotOption[];
        unavailableReason: string | null;
        recommendations: SlotRecommendation | null;
      }
    >
  >(new Map());

  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [bookingError, setBookingError] = React.useState<string | null>(null);
  const [errorSuggestions, setErrorSuggestions] = React.useState<LiveSlot[]>([]);
  const [errorAltBranches, setErrorAltBranches] = React.useState<
    SlotRecommendation["alternateBranches"]
  >([]);

  // Live dynamic slot availability state (zero fake fallback slots)
  const [liveSlots, setLiveSlots] = React.useState<LiveSlot[]>([]);
  const [matrixSlots, setMatrixSlots] = React.useState<MatrixSlotOption[]>([]);
  const [unavailableReason, setUnavailableReason] = React.useState<string | null>(null);
  const [recommendations, setRecommendations] = React.useState<SlotRecommendation | null>(null);
  const [loadingSlots, setLoadingSlots] = React.useState(false);

  // Patient live search from real DB
  const [searchPatient, setSearchPatient] = React.useState("");
  const [dbPatientSuggestions, setDbPatientSuggestions] = React.useState<any[]>([]);
  const [searchingPatients, setSearchingPatients] = React.useState(false);
  const [selectedPatient, setSelectedPatient] = React.useState<Patient | null>(initialPatient);

  // Clinical flags & optional Branch Incharge duration override
  const [hasReferral, setHasReferral] = React.useState(false);
  const [bookingChannel, setBookingChannel] = React.useState<string>(
    isQuickWalkIn ? "WALK_IN" : "WEB"
  );
  const [patientGender, setPatientGender] = React.useState<"male" | "female" | "other">("male");
  const [patientDob, setPatientDob] = React.useState("");
  const [patientAge, setPatientAge] = React.useState("");
  const [patientAddress, setPatientAddress] = React.useState("");
  const [sameAsPermanentAddress, setSameAsPermanentAddress] = React.useState(true);
  const [permanentAddress, setPermanentAddress] = React.useState("");
  const [referralSource, setReferralSource] = React.useState<string>("WALK_IN");
  const [referringDoctorName, setReferringDoctorName] = React.useState("");
  const [mentionedStaff, setMentionedStaff] = React.useState<StaffMentionOption[]>([]);
  const [specialRequirements, setSpecialRequirements] = React.useState("");
  const [communicationConsent, setCommunicationConsent] = React.useState(true);
  const [patientLookupInfo, setPatientLookupInfo] = React.useState<{
    isReturning: boolean;
    ageGroup: string | null;
    previousVisitSummary: any | null;
    duplicateAlert: { triggered: boolean; reason: string | null; matchCount: number } | null;
  } | null>(null);
  const [sharedPhoneCandidates, setSharedPhoneCandidates] = React.useState<
    SharedPhonePatientCandidate[]
  >([]);
  const [sharedPhoneDialogOpen, setSharedPhoneDialogOpen] = React.useState(false);
  const [sharedPhoneMode, setSharedPhoneMode] = React.useState<
    "UNDECIDED" | "USE_EXISTING" | "REGISTER_NEW"
  >("UNDECIDED");
  const promptedPhoneRef = React.useRef<string>("");
  const [suggestingType, setSuggestingType] = React.useState(false);
  const [typeSuggestionNote, setTypeSuggestionNote] = React.useState<string | null>(null);
  const [waitlistOpen, setWaitlistOpen] = React.useState(false);
  const [waitlistDateEnd, setWaitlistDateEnd] = React.useState("");
  const [waitlistTimeWindow, setWaitlistTimeWindow] = React.useState<
    "ANY" | "MORNING" | "AFTERNOON" | "EVENING"
  >("ANY");
  const [submittingWaitlist, setSubmittingWaitlist] = React.useState(false);
  const [waitlistSavedMsg, setWaitlistSavedMsg] = React.useState<string | null>(null);
  const [enableDurationOverride, setEnableDurationOverride] = React.useState(false);
  const [overrideDurationMins, setOverrideDurationMins] = React.useState<number>(60);
  const [overrideReason, setOverrideReason] = React.useState("");
  const [visitMode, setVisitMode] = React.useState<VisitBookingMode>("CONSULTATION");
  const [visitType, setVisitType] = React.useState<"ON_CENTRE" | "TELECOMMUNICATION">("ON_CENTRE");
  const [recurringSessions, setRecurringSessions] = React.useState<RecurringSessionDraft[]>([]);
  const [therapySessions, setTherapySessions] = React.useState<SelectedTherapySession[]>([]);
  const [therapyFollowUpDate, setTherapyFollowUpDate] = React.useState("");
  const [therapyRemarks, setTherapyRemarks] = React.useState("");
  const [prescribedTherapy, setPrescribedTherapy] = React.useState<TherapyOrderView | null>(null);
  const [selectedSlotRange, setSelectedSlotRange] = React.useState<LiveSlot[]>([]);
  const [tokenPrintAppointment, setTokenPrintAppointment] = React.useState<Appointment | null>(null);
  const scrollBodyRef = React.useRef<HTMLDivElement>(null);

  const showValidationError = React.useCallback((message: string) => {
    setBookingError(message);
    scrollBodyRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const [formData, setFormData] = React.useState({
    fullName: initialPatient?.fullName || "",
    phone: (initialPatient?.phone || "").replace(/\D/g, "").slice(-10),
    uhid: initialPatient?.uhid || "",
    doctorId: "",
    doctorName: "",
    department: "",
    appointmentDate: initialDate || getLocalDateStr(),
    timeSlot: "",
    selectedSlotStart: "",
    selectedSlotEnd: "",
    priority: "normal" as "normal" | "urgent" | "emergency",
    chiefComplaints: "",
    fee: 0,
  });

  // 1. Unified single-request modal bootstrap: branches + appointment types + doctors + initial live slots
  React.useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    let active = true;

    const targetDate =
      initialEnquiryTicket?.preferredDate ||
      initialDate ||
      getLocalDateStr();
    openedDateRef.current = targetDate;

    const run = async () => {
      // Instant paint: if branch/type/practitioner metadata is already cached (warmed by the
      // appointments page prefetch or a prior open), hydrate the upper section synchronously so it
      // never shows a skeleton while the live booking context refreshes in the background.
      const cachedMeta = readBookingMetadataCache();
      if (cachedMeta && cachedMeta.branches.length > 0) {
        setBranches(cachedMeta.branches);
        setAllAppointmentTypes(cachedMeta.allAppointmentTypes);
        setAllDoctors(cachedMeta.allDoctors);
        setSelectedBranchId(cachedMeta.selectedBranchId);
        setSelectedTypeId(cachedMeta.selectedTypeId);
      }
      slotsCacheRef.current.clear();
      setContextLoaded(false);
      setLoadingDoctors(true);
      setLoadingSlots(true);
      setLiveSlots([]);
      setMatrixSlots([]);
      setUnavailableReason(null);
      setRecommendations(null);
      setBookingError(null);
      setErrorSuggestions([]);
      setErrorAltBranches([]);
      setWaitlistOpen(false);
      setWaitlistSavedMsg(null);
      setVisitMode(initialVisitMode || "CONSULTATION");
      setVisitType("ON_CENTRE");
      bookingIdempotencyKeyRef.current =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `book-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      setRecurringSessions([]);
      setTherapySessions([]);
      setTherapyFollowUpDate("");
      setTherapyRemarks("");
      setSelectedSlotRange([]);
      setEnableDurationOverride(false);
      setOverrideReason("");
      setCanOverrideDuration(false);
      initialTimeSlotRef.current = initialTimeSlot || "";
      setMissedSlot(null);
      setTypeSuggestionNote(null);
      setSearchPatient("");
      setDbPatientSuggestions([]);
      setBookingChannel(
        initialEnquiryTicket?.channel || (isQuickWalkIn ? "WALK_IN" : "WEB")
      );

      if (initialPatient) {
        setSelectedPatient(initialPatient);
        setPatientLookupInfo(null);
        setSharedPhoneCandidates([]);
        setSharedPhoneDialogOpen(false);
        setSharedPhoneMode("UNDECIDED");
        promptedPhoneRef.current = "";
        setPatientGender(initialPatient.gender || "male");
        setPatientDob(initialPatient.dateOfBirth || "");
        setPatientAge(initialPatient.age !== undefined ? String(initialPatient.age) : "");
        const curAddr = initialPatient.address || "";
        const permAddr = initialPatient.permanentAddress || "";
        setPatientAddress(curAddr);
        setSameAsPermanentAddress(!permAddr || permAddr === curAddr);
        setPermanentAddress(permAddr || curAddr);
        setReferralSource(initialPatient.referralSource || "WALK_IN");
        setReferringDoctorName(initialPatient.referringDoctorName || "");
        setHasReferral(initialPatient.referralSource === "DOCTOR_REFERRAL");
        setSpecialRequirements(initialPatient.specialRequirements || "");
        setCommunicationConsent(initialPatient.communicationConsent ?? true);
        setFormData((prev) => ({
          ...prev,
          fullName: initialPatient.fullName,
          phone: (initialPatient.phone || "").replace(/\D/g, "").slice(-10),
          uhid: initialPatient.uhid,
          chiefComplaints: initialChiefComplaints || "",
          appointmentDate: targetDate,
          timeSlot: "",
          selectedSlotStart: "",
          selectedSlotEnd: "",
        }));
      } else if (initialEnquiryTicket) {
        setSelectedPatient(null);
        setPatientLookupInfo(null);
        setSharedPhoneCandidates([]);
        setSharedPhoneDialogOpen(false);
        setSharedPhoneMode("UNDECIDED");
        promptedPhoneRef.current = "";
        setPatientGender("male");
        setPatientDob("");
        setPatientAge("");
        setPatientAddress("");
        setSameAsPermanentAddress(true);
        setPermanentAddress("");
        setReferralSource(initialEnquiryTicket.referralSource || "PHONE");
        setReferringDoctorName(initialEnquiryTicket.referringDoctorName || "");
        setHasReferral(initialEnquiryTicket.referralSource === "DOCTOR_REFERRAL");
        setSpecialRequirements("");
        setCommunicationConsent(true);
        setFormData((prev) => ({
          ...prev,
          fullName: initialEnquiryTicket.patientName || "",
          phone: initialEnquiryTicket.phone.replace(/\D/g, "").slice(-10),
          uhid: "",
          chiefComplaints: initialEnquiryTicket.chiefComplaint || "",
          appointmentDate: targetDate,
          timeSlot: "",
          selectedSlotStart: "",
          selectedSlotEnd: "",
        }));
      } else {
        setSelectedPatient(null);
        setPatientLookupInfo(null);
        setSharedPhoneCandidates([]);
        setSharedPhoneDialogOpen(false);
        setSharedPhoneMode("UNDECIDED");
        promptedPhoneRef.current = "";
        setPatientGender("male");
        setPatientDob("");
        setPatientAge("");
        setPatientAddress("");
        setSameAsPermanentAddress(true);
        setPermanentAddress("");
        setReferralSource("WALK_IN");
        setReferringDoctorName("");
        setHasReferral(false);
        setSpecialRequirements("");
        setCommunicationConsent(true);
        setFormData((prev) => ({
          ...prev,
          fullName: "",
          phone: "",
          uhid: "",
          doctorId: isQuickWalkIn ? "" : prev.doctorId,
          chiefComplaints: "",
          appointmentDate: targetDate,
          timeSlot: "",
          selectedSlotStart: "",
          selectedSlotEnd: "",
        }));
      }

      try {
        const params = new URLSearchParams({
          date: targetDate,
          isQuickWalkIn: isQuickWalkIn ? "true" : "false",
        });
        const requestedBranchId = initialEnquiryTicket?.branchId || activeBranchId || "";
        if (requestedBranchId) {
          params.set("branchId", requestedBranchId);
        }
        if (initialEnquiryTicket?.preferredAppointmentTypeId) {
          params.set("appointmentTypeId", initialEnquiryTicket.preferredAppointmentTypeId);
        }
        if (initialDoctorId) {
          params.set("doctorId", initialDoctorId);
        }

        const res = await fetch(`/api/crm/appointments/booking-context?${params.toString()}`, {
          signal: controller.signal,
        });
        const data = await res.json();
        if (!active) return;

        if (data.success) {
          const loadedBranches: BranchOption[] = Array.isArray(data.branches) ? data.branches : [];
          const loadedTypes: AppointmentTypeOption[] = Array.isArray(data.allAppointmentTypes)
            ? data.allAppointmentTypes
            : [];
          const loadedDoctors: DoctorOption[] = Array.isArray(data.allDoctors)
            ? data.allDoctors
            : [];
          const initBranchId: string =
            data.selectedBranchId ||
            (activeBranchId && loadedBranches.some((b) => b.id === activeBranchId)
              ? activeBranchId
              : "") ||
            "";
          const initTypeId: string = data.selectedTypeId || "";
          const initDoctorId: string = data.selectedDoctorId || initialDoctorId || "";
          const initSlots: LiveSlot[] = Array.isArray(data.slots) ? data.slots : [];
          const initReason: string | null = data.unavailableReason || null;
          const initRecs: SlotRecommendation | null = data.recommendations || null;

          setBranches(loadedBranches);
          setAllAppointmentTypes(loadedTypes);
          setAllDoctors(loadedDoctors);
          setSelectedBranchId(initBranchId);
          setSelectedTypeId(initTypeId);
          setLiveSlots(initSlots);
          setMatrixSlots([]);
          setUnavailableReason(initReason);
          setRecommendations(initRecs);
          setCanOverrideDuration(data.canOverrideDuration === true);

          bookingMetadataCache = {
            orgKey: getActiveOrgCacheKey(),
            branches: loadedBranches,
            allAppointmentTypes: loadedTypes,
            allDoctors: loadedDoctors,
            selectedBranchId: initBranchId,
            selectedTypeId: initTypeId,
            selectedDoctorId: initDoctorId,
          };
          writeSwrCache("booking:meta:v1", bookingMetadataCache);

          const chosenType = loadedTypes.find((t) => t.id === initTypeId);
          const chosenDoc = loadedDoctors.find((d) => d.id === initDoctorId);
          const askedSlot = initialTimeSlotRef.current;
          const firstSlot = askedSlot
            ? initSlots.find((s) => s.timeSlot === askedSlot || s.localDisplay === askedSlot)
            : initSlots[0];
          setSelectedSlotRange(firstSlot ? [firstSlot] : []);

          setFormData((prev) => ({
            ...prev,
            doctorId: initDoctorId,
            doctorName: chosenDoc?.fullName || "",
            department: chosenType?.name || chosenDoc?.specialty || "",
            fee: resolveBookingFee(chosenType, chosenDoc),
            appointmentDate: targetDate,
            timeSlot: firstSlot ? firstSlot.timeSlot : "",
            selectedSlotStart: firstSlot ? firstSlot.slotStart : "",
            selectedSlotEnd: firstSlot ? firstSlot.slotEnd : "",
          }));

          if (initDoctorId) {
            const cacheKey = [initBranchId, initTypeId, initDoctorId, targetDate, ""].join("|");
            slotsCacheRef.current.set(cacheKey, {
              slots: initSlots,
              unavailableReason: initReason,
              recommendations: initRecs,
            });
          }
          if (data.prefetchedSlotsByDoctor && typeof data.prefetchedSlotsByDoctor === "object") {
            for (const [docId, entry] of Object.entries(
              data.prefetchedSlotsByDoctor as Record<
                string,
                { slots: LiveSlot[]; unavailableReason: string | null }
              >
            )) {
              const docCacheKey = [initBranchId, initTypeId, docId, targetDate, ""].join("|");
              if (!slotsCacheRef.current.has(docCacheKey)) {
                slotsCacheRef.current.set(docCacheKey, {
                  slots: Array.isArray(entry.slots) ? entry.slots : [],
                  unavailableReason: entry.unavailableReason || null,
                  recommendations: null,
                });
              }
            }
          }
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      } finally {
        if (active) {
          setLoadingDoctors(false);
          setLoadingSlots(false);
          setContextLoaded(true);
        }
      }
    };

    void run();
    const handleScheduleUpdated = () => {
      slotsCacheRef.current.clear();
    };
    window.addEventListener("hms-doctor-schedule-updated", handleScheduleUpdated);
    return () => {
      active = false;
      window.removeEventListener("hms-doctor-schedule-updated", handleScheduleUpdated);
      controller.abort();
    };
  }, [
    open,
    initialPatient,
    initialDate,
    initialDoctorId,
    initialTimeSlot,
    initialChiefComplaints,
    initialEnquiryTicket,
    isQuickWalkIn,
    initialVisitMode,
    activeBranchId,
  ]);

  const getEligibleTypesForBranch = React.useCallback(
    (branchId: string, typesList = allAppointmentTypes) => {
      if (!branchId) return typesList;
      return typesList.filter((t) => {
        const allowed = t.allowedBranchIds || [];
        return allowed.length === 0 || allowed.includes(branchId);
      });
    },
    [allAppointmentTypes]
  );

  const getEligibleDoctors = React.useCallback(
    (branchId: string, typeObj: AppointmentTypeOption | null, docsList = allDoctors) => {
      return docsList.filter((doc) => {
        const assign = branchId
          ? doc.branchAssignments?.find((a) => a.branchId === branchId) ?? null
          : null;
        if (
          branchId &&
          (!assign || assign.isActive === false || assign.assignmentMode === "UNAVAILABLE")
        ) {
          return false;
        }
        if (typeObj) {
          return isClientPractitionerEligibleForType({
            appointmentType: typeObj,
            doctor: doc,
            assignment: assign,
            branchId: branchId || undefined,
          });
        }
        return true;
      });
    },
    [allDoctors]
  );

  // 2. Synchronously filter appointment types for the selected branch (0ms, no extra HTTP fetch)
  const appointmentTypes = React.useMemo(
    () => getEligibleTypesForBranch(selectedBranchId),
    [getEligibleTypesForBranch, selectedBranchId]
  );

  const selectedBranch = React.useMemo(
    () => branches.find((b) => b.id === selectedBranchId) || null,
    [branches, selectedBranchId]
  );

  const selectedType = React.useMemo(
    () =>
      appointmentTypes.find((t) => t.id === selectedTypeId) ||
      (isQuickWalkIn ? appointmentTypes.find((t) => t.code === "WALK_IN") : undefined) ||
      appointmentTypes[0] ||
      null,
    [appointmentTypes, selectedTypeId, isQuickWalkIn]
  );
  const effectiveTypeId = selectedType?.id || "";

  // 3. Synchronously filter eligible practitioners for branch + appointment type (0ms, no extra HTTP fetch)
  const realDoctors = React.useMemo(
    () => getEligibleDoctors(selectedBranchId, selectedType),
    [getEligibleDoctors, selectedBranchId, selectedType]
  );

  const pickPreferredDoctor = React.useCallback(
    (
      eligible: DoctorOption[],
      branchId: string,
      typeObj: AppointmentTypeOption | null,
      currentDoctorId?: string
    ) => {
      if (eligible.length === 0) return null;
      const stillValid = currentDoctorId
        ? eligible.find((d) => d.id === currentDoctorId)
        : undefined;
      if (stillValid) return stillValid;
      const preferred = typeObj?.preferredDoctorId
        ? eligible.find((d) => d.id === typeObj.preferredDoctorId)
        : undefined;
      const immediateDoc = isQuickWalkIn
        ? eligible.find((d) => {
            const assign = branchId
              ? d.branchAssignments?.find((a) => a.branchId === branchId)
              : undefined;
            return Math.max(d.minAdvanceNoticeHours || 0, assign?.minNoticeHours || 0) === 0;
          })
        : undefined;
      return preferred || immediateDoc || eligible[0];
    },
    [isQuickWalkIn]
  );

  const effectiveDoctor = React.useMemo(
    () => pickPreferredDoctor(realDoctors, selectedBranchId, selectedType, formData.doctorId),
    [pickPreferredDoctor, realDoctors, selectedBranchId, selectedType, formData.doctorId]
  );
  const effectiveDoctorId = effectiveDoctor?.id || "";

  const doctors = React.useMemo(() => {
    return realDoctors.map((d) => {
      const cleanName = (d.fullName || "").replace(/^(Dr\.?\s*)+/i, "").trim();
      const assign = selectedBranchId
        ? d.branchAssignments?.find((a) => a.branchId === selectedBranchId)
        : undefined;
      return {
        id: d.id,
        name: d.fullName.startsWith("Dr.") ? d.fullName : cleanName,
        dept: d.specialty || "Optometry",
        fee: resolveDoctorFee(d),
        assignmentMode: assign?.assignmentMode || "PRIMARY",
        minNoticeHours: 0,
      };
    });
  }, [realDoctors, selectedBranchId]);

  const selectedRangeDurationMins = React.useMemo(
    () => computeRangeDurationMinutes(selectedSlotRange, selectedType?.bufferAfterMinutes ?? 0),
    [selectedSlotRange, selectedType]
  );

  const selectedTimeRangeLabel = React.useMemo(() => {
    if (selectedSlotRange.length === 0) return "";
    const first = selectedSlotRange[0];
    const last = selectedSlotRange[selectedSlotRange.length - 1];
    const endLabel = formatSlotEndDisplay(last.slotEnd);
    const dur = selectedRangeDurationMins ? ` (${selectedRangeDurationMins}m)` : "";
    return endLabel ? `${first.localDisplay} – ${endLabel}${dur}` : first.localDisplay;
  }, [selectedSlotRange, selectedRangeDurationMins]);

  const effectiveDurationMins = React.useMemo(() => {
    if (enableDurationOverride) return overrideDurationMins;
    return selectedRangeDurationMins;
  }, [enableDurationOverride, overrideDurationMins, selectedRangeDurationMins]);

  const needsDurationOverride = React.useMemo(
    () =>
      effectiveDurationMins != null &&
      selectedType != null &&
      effectiveDurationMins !== selectedType.durationMinutes,
    [effectiveDurationMins, selectedType]
  );

  const handleSlotClick = React.useCallback(
    (slot: LiveSlot) => {
      const orderedSlots =
        matrixSlots.length > 0
          ? matrixSlots
          : liveSlots.map((s) => ({ ...s, status: "AVAILABLE" as const }));
      const nextRange = nextSlotRange(selectedSlotRange, slot, orderedSlots, {
        allowRange: canOverrideDuration,
      });
      if (nextRange.length > 1) {
        setEnableDurationOverride(false);
        setOverrideReason("");
      }
      setSelectedSlotRange(nextRange);
      const first = nextRange[0];
      const last = nextRange[nextRange.length - 1];
      setFormData((prev) => ({
        ...prev,
        timeSlot: first.timeSlot,
        selectedSlotStart: first.slotStart,
        selectedSlotEnd: last.slotEnd,
      }));
    },
    [matrixSlots, liveSlots, selectedSlotRange, canOverrideDuration]
  );

  // 4. Query verified available slots when user changes practitioner, date, branch, type, or duration
  React.useEffect(() => {
    if (!open || !contextLoaded) return;

    const controller = new AbortController();
    let active = true;

    const applySlotResult = (payload: {
      slots: LiveSlot[];
      matrixSlots?: MatrixSlotOption[];
      unavailableReason: string | null;
      recommendations: SlotRecommendation | null;
    }) => {
      setLiveSlots(payload.slots);
      setMatrixSlots(payload.matrixSlots ?? []);
      setUnavailableReason(payload.unavailableReason);
      setRecommendations(payload.recommendations);

      if (payload.slots.length === 0 || visitMode === "CARE_PLAN") {
        setSelectedSlotRange([]);
        setFormData((prev) => ({
          ...prev,
          timeSlot: "",
          selectedSlotStart: "",
          selectedSlotEnd: "",
        }));
        return;
      }

      const isFirstChoice =
        formData.appointmentDate === openedDateRef.current &&
        (!initialDoctorId || effectiveDoctorId === initialDoctorId);
      if (!isFirstChoice) initialTimeSlotRef.current = "";
      const requestedTimeSlot = initialTimeSlotRef.current;
      const matched =
        (requestedTimeSlot
          ? payload.slots.find(
              (s) => s.timeSlot === requestedTimeSlot || s.localDisplay === requestedTimeSlot
            )
          : undefined) ||
        payload.slots.find(
          (s) => s.timeSlot === formData.timeSlot || s.localDisplay === formData.timeSlot
        ) ||
        (requestedTimeSlot ? undefined : payload.slots[0]);
      setMissedSlot(matched ? null : requestedTimeSlot);
      // Another time than the one asked for is never chosen silently.
      if (!matched) {
        setSelectedSlotRange([]);
        setFormData((prev) => ({
          ...prev,
          timeSlot: "",
          selectedSlotStart: "",
          selectedSlotEnd: "",
        }));
        return;
      }
      initialTimeSlotRef.current = "";

      setSelectedSlotRange([matched]);
      setFormData((prev) => ({
        ...prev,
        timeSlot: matched.timeSlot,
        selectedSlotStart: matched.slotStart,
        selectedSlotEnd: matched.slotEnd,
      }));
    };

    const run = async () => {
      if (!effectiveDoctorId || !formData.appointmentDate) {
        setLiveSlots([]);
        setMatrixSlots([]);
        setUnavailableReason(null);
        setRecommendations(null);
        setLoadingSlots(false);
        return;
      }

      const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        effectiveDoctorId
      );
      if (!isUUID) return;

      const overrideKey =
        enableDurationOverride && overrideDurationMins >= 5 ? String(overrideDurationMins) : "";
      const cacheKey = [
        selectedBranchId,
        effectiveTypeId,
        effectiveDoctorId,
        formData.appointmentDate,
        overrideKey,
      ].join("|");

      const cached = slotsCacheRef.current.get(cacheKey);
      if (cached && Array.isArray(cached.matrixSlots)) {
        setLoadingSlots(false);
        applySlotResult(cached);
        return;
      }

      const params = new URLSearchParams({
        doctorId: effectiveDoctorId,
        date: formData.appointmentDate,
        includeMatrix: "true",
      });
      if (selectedBranchId) params.set("branchId", selectedBranchId);
      if (effectiveTypeId) params.set("appointmentTypeId", effectiveTypeId);
      if (overrideKey) {
        params.set("durationOverrideMinutes", overrideKey);
      }

      setLoadingSlots(true);
      setUnavailableReason(null);
      try {
        const res = await fetch(`/api/crm/appointments/slots?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await res.json();
        if (!active) return;
        if (data.success && Array.isArray(data.slots)) {
          const entry = {
            slots: data.slots as LiveSlot[],
            matrixSlots: Array.isArray(data.matrixSlots)
              ? (data.matrixSlots as MatrixSlotOption[])
              : [],
            unavailableReason: (data.unavailableReason || null) as string | null,
            recommendations: (data.recommendations || null) as SlotRecommendation | null,
          };
          slotsCacheRef.current.set(cacheKey, entry);
          applySlotResult(entry);
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (active) {
          setLiveSlots([]);
          setUnavailableReason("Could not verify live slots.");
        }
      } finally {
        if (active) setLoadingSlots(false);
      }
    };

    void run();
    const handleScheduleUpdated = () => {
      slotsCacheRef.current.clear();
    };
    window.addEventListener("hms-doctor-schedule-updated", handleScheduleUpdated);
    return () => {
      active = false;
      window.removeEventListener("hms-doctor-schedule-updated", handleScheduleUpdated);
      controller.abort();
    };
  }, [
    open,
    contextLoaded,
    effectiveDoctorId,
    formData.appointmentDate,
    selectedBranchId,
    effectiveTypeId,
    enableDurationOverride,
    overrideDurationMins,
    visitMode,
  ]);

  // 4b. Keep doctor name, department, and fee in sync with the effective practitioner/type
  React.useEffect(() => {
    if (!open || !contextLoaded || !effectiveDoctor) return;
    const nextDepartment = selectedType?.name || effectiveDoctor.specialty || "";
    const nextFee = resolveBookingFee(selectedType, effectiveDoctor);
    const t = window.setTimeout(() => {
      setFormData((prev) => {
        if (
          prev.doctorId === effectiveDoctor.id &&
          prev.doctorName === effectiveDoctor.fullName &&
          prev.department === nextDepartment &&
          prev.fee === nextFee
        ) {
          return prev;
        }
        return {
          ...prev,
          doctorId: effectiveDoctor.id,
          doctorName: effectiveDoctor.fullName,
          department: nextDepartment,
          fee: nextFee,
        };
      });
    }, 0);
    return () => window.clearTimeout(t);
  }, [open, contextLoaded, effectiveDoctor, selectedType]);

  // 5. Search real registered patients from Postgres
  React.useEffect(() => {
    if (!searchPatient.trim() || searchPatient.length < 2) {
      return;
    }
    const timer = setTimeout(() => {
      setSearchingPatients(true);
      fetch(`/api/crm/patients?query=${encodeURIComponent(searchPatient.trim())}`)
        .then((res) => res.json())
        .then((data) => {
          if (data.success && Array.isArray(data.patients)) {
            setDbPatientSuggestions(data.patients);
          }
        })
        .catch(() => {})
        .finally(() => setSearchingPatients(false));
    }, 200);

    return () => clearTimeout(timer);
  }, [searchPatient]);

  const mergedPatientSuggestions = React.useMemo(() => {
    if (!searchPatient.trim() || searchPatient.length < 2) {
      return [];
    }
    return dbPatientSuggestions.slice(0, 8);
  }, [dbPatientSuggestions, searchPatient]);

  const selectSuggestedPatient = (p: any) => {
    setSelectedPatient(p);
    setPatientGender(p.gender || "male");
    setPatientDob(p.dateOfBirth || "");
    setPatientAge(p.age !== undefined && p.age !== null ? String(p.age) : "");
    const curAddr = p.address || "";
    const permAddr = p.permanentAddress || "";
    setPatientAddress(curAddr);
    setSameAsPermanentAddress(!permAddr || permAddr === curAddr);
    setPermanentAddress(permAddr || curAddr);
    if (p.referralSource) setReferralSource(p.referralSource);
    if (p.referringDoctorName) setReferringDoctorName(p.referringDoctorName);
    if (p.specialRequirements) setSpecialRequirements(p.specialRequirements);
    if (typeof p.communicationConsent === "boolean") {
      setCommunicationConsent(p.communicationConsent);
    }
    setFormData((prev) => ({
      ...prev,
      fullName: p.fullName,
      phone: (p.phone || "").replace(/\D/g, "").slice(-10),
      uhid: p.uhid,
    }));
    setSearchPatient("");
  };

  React.useEffect(() => {
    const clean = formData.phone.replace(/\D/g, "");
    if (!open || clean.length < 10) {
      return;
    }
    let active = true;
    // Debounced so typing the patient name after a full phone number does not fire a lookup POST
    // on every keystroke (the shared-phone prompt would otherwise flicker).
    const timer = setTimeout(() => {
    fetch("/api/crm/patients/lookup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        phone: clean,
        fullName: formData.fullName || undefined,
      }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (data.success && data.isReturning && data.patient) {
          const candidates: SharedPhonePatientCandidate[] =
            Array.isArray(data.potentialDuplicates) && data.potentialDuplicates.length > 0
              ? data.potentialDuplicates
              : [data.patient];
          setSharedPhoneCandidates(candidates);
          setPatientLookupInfo({
            isReturning: true,
            ageGroup: data.ageGroup || null,
            previousVisitSummary: data.previousVisitSummary || null,
            duplicateAlert: data.duplicateAlert || null,
          });
          if (!selectedPatient && promptedPhoneRef.current !== clean) {
            promptedPhoneRef.current = clean;
            setSharedPhoneDialogOpen(true);
          }
        } else {
          setPatientLookupInfo(null);
          setSharedPhoneCandidates([]);
          setSharedPhoneDialogOpen(false);
          setSharedPhoneMode("UNDECIDED");
          promptedPhoneRef.current = "";
        }
      })
      .catch(() => {});
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, formData.phone, formData.fullName, selectedPatient]);

  const handleSuggestAppointmentType = async () => {
    if (!formData.chiefComplaints.trim()) return;
    setSuggestingType(true);
    setTypeSuggestionNote(null);
    try {
      const res = await fetch("/api/crm/enquiries/suggest-type", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chiefComplaint: formData.chiefComplaints.trim(),
          branchId: selectedBranchId || null,
          isOutstation: selectedBranch?.branchType === "OUTSTATION",
        }),
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.suggestions) && data.suggestions.length > 0) {
        const best = data.suggestions[0];
        if (best.appointmentType?.id) {
          setSelectedTypeId(best.appointmentType.id);
          setTypeSuggestionNote(`Suggested: ${best.appointmentType.name} — ${best.rationale}`);
        }
      }
    } catch {
      // ignore
    } finally {
      setSuggestingType(false);
    }
  };

  const handleAddToWaitlist = async () => {
    const cleanPhone = formData.phone.replace(/\D/g, "");
    if (!formData.fullName.trim() || cleanPhone.length < 10 || !selectedBranchId) {
      setBookingError("Enter patient name, 10-digit mobile, and branch before joining waitlist.");
      return;
    }
    if (!communicationConsent) {
      setBookingError("Communication consent is required to send waitlist WhatsApp alerts.");
      return;
    }
    if (referralSource === "DOCTOR_REFERRAL" && !referringDoctorName.trim()) {
      setBookingError("Referring Doctor Name is mandatory when Referral Source is Doctor Referral.");
      return;
    }

    setSubmittingWaitlist(true);
    setBookingError(null);
    try {
      let patientId = selectedPatient?.id;
      const isUUID =
        patientId &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(patientId);

      if (!isUUID) {
        const sameNameMatch =
          sharedPhoneMode === "REGISTER_NEW"
            ? sharedPhoneCandidates.find(
                (c) =>
                  c.fullName.trim().toLowerCase() ===
                  formData.fullName.trim().toLowerCase()
              )
            : null;
        if (sameNameMatch) {
          showValidationError(
            `A patient named "${sameNameMatch.fullName}" (${sameNameMatch.uhid}) is already registered with this mobile number. Select them or enter a different full name.`
          );
          setSubmittingWaitlist(false);
          return;
        }

        const patRes = await fetch("/api/crm/patients", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            branchId: selectedBranchId || undefined,
            fullName: formData.fullName.trim(),
            phone: cleanPhone,
            gender: patientGender,
            dateOfBirth: patientDob || undefined,
            age: patientAge ? Number(patientAge) : undefined,
            referralSource,
            referringDoctorName:
              referralSource === "DOCTOR_REFERRAL" ? referringDoctorName.trim() : undefined,
            specialRequirements: specialRequirements.trim() || undefined,
            communicationConsent,
            requireConsent: true,
            onDuplicate:
              sharedPhoneMode === "REGISTER_NEW"
                ? "CREATE_NEW_WITH_SHARED_PHONE"
                : "RETURN_EXISTING",
          }),
        });
        const patData = await patRes.json();
        if (!patRes.ok || !patData.patient?.id) {
          throw new Error(patData.error || "Failed to register patient for waitlist.");
        }
        patientId = patData.patient.id;
      }

      const endDate =
        waitlistDateEnd && waitlistDateEnd >= formData.appointmentDate
          ? waitlistDateEnd
          : formData.appointmentDate;

      const wlRes = await fetch("/api/crm/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branchId: selectedBranchId,
          patientId,
          appointmentTypeId: effectiveTypeId || null,
          preferredDoctorId: effectiveDoctorId || null,
          preferredDateStart: formData.appointmentDate,
          preferredDateEnd: endDate,
          preferredTimeWindow: waitlistTimeWindow,
          priority: formData.priority,
          channel: bookingChannel,
          enquiryTicketId: initialEnquiryTicket?.id || null,
          hasReferral: hasReferral || referralSource === "DOCTOR_REFERRAL",
          referralSource,
          referringDoctorName:
            referralSource === "DOCTOR_REFERRAL" ? referringDoctorName.trim() : null,
          chiefComplaints: formData.chiefComplaints.trim() || null,
        }),
      });
      const wlData = await wlRes.json();
      if (!wlRes.ok || !wlData.success) {
        throw new Error(wlData.error || "Could not add patient to waitlist.");
      }

      setWaitlistSavedMsg(
        `Added to ${selectedBranch?.branchCode || "branch"} waitlist (${formData.appointmentDate} to ${endDate}). WhatsApp auto-alert will fire when a slot opens.`
      );
      setWaitlistOpen(false);
    } catch (err: any) {
      setBookingError(err.message || "Waitlist submission failed.");
    } finally {
      setSubmittingWaitlist(false);
    }
  };

  const handleDoctorChange = (docId: string) => {
    const doc = doctors.find((d) => d.id === docId);
    if (doc) {
      setFormData((prev) => ({
        ...prev,
        doctorId: doc.id,
        doctorName: doc.name,
        department: selectedType?.name || doc.dept,
        fee: resolveBookingFee(selectedType, realDoctors.find((d) => d.id === doc.id)),
      }));
    }
  };

  const applyRecommendedDateSlot = (date: string, doctorId: string, slot: LiveSlot) => {
    setBookingError(null);
    setErrorSuggestions([]);
    setSelectedSlotRange([slot]);
    setFormData((prev) => ({
      ...prev,
      doctorId,
      appointmentDate: date,
      timeSlot: slot.timeSlot,
      selectedSlotStart: slot.slotStart,
      selectedSlotEnd: slot.slotEnd,
    }));
  };

  const applyAlternateBranch = (
    branchId: string,
    doctorId: string,
    date: string,
    slot: LiveSlot
  ) => {
    setBookingError(null);
    setErrorSuggestions([]);
    setErrorAltBranches([]);
    setSelectedBranchId(branchId);
    setSelectedSlotRange([slot]);
    setFormData((prev) => ({
      ...prev,
      doctorId,
      appointmentDate: date,
      timeSlot: slot.timeSlot,
      selectedSlotStart: slot.slotStart,
      selectedSlotEnd: slot.slotEnd,
    }));
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!formData.fullName.trim()) {
      showValidationError("Please enter the patient's full name before issuing a token.");
      return;
    }

    const cleanPhone = formData.phone.replace(/\D/g, "");
    if (cleanPhone.length < 10) {
      showValidationError("Please enter a valid 10-digit mobile number.");
      return;
    }
    if (visitMode !== "CARE_PLAN" && (doctors.length === 0 || !effectiveDoctorId)) {
      showValidationError("No eligible practitioner is available for this branch and appointment type.");
      return;
    }

    if (visitMode === "CARE_PLAN") {
      if (!selectedBranchId) {
        showValidationError("Please select a clinic branch for the therapy slot.");
        return;
      }
      if (therapySessions.length === 0) {
        showValidationError("Please pick at least one available therapy slot.");
        return;
      }
      if (therapySessions.length > 30) {
        showValidationError("You can book at most 30 therapy sessions at once.");
        return;
      }
    } else if (!formData.timeSlot) {
      showValidationError(
        unavailableReason ||
          "No verified slot is selected. Please select an open slot, choose another practitioner/date, or add the patient to the Waitlist."
      );
      return;
    }

    if (!communicationConsent) {
      showValidationError("Communication consent (WhatsApp/SMS/Email opt-in) is required before confirming.");
      return;
    }
    if (referralSource === "DOCTOR_REFERRAL" && !referringDoctorName.trim()) {
      showValidationError("Referring Doctor Name is mandatory when Referral Source is Doctor Referral.");
      return;
    }

    setIsSubmitting(true);
    setBookingError(null);
    setErrorSuggestions([]);
    setErrorAltBranches([]);

    try {
      let patientId = selectedPatient?.id;
      let uhid = formData.uhid;

      const isUUID =
        patientId &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(patientId);

      if (!isUUID) {
        const sameNameMatch =
          sharedPhoneMode === "REGISTER_NEW"
            ? sharedPhoneCandidates.find(
                (c) =>
                  c.fullName.trim().toLowerCase() ===
                  formData.fullName.trim().toLowerCase()
              )
            : null;
        if (sameNameMatch) {
          showValidationError(
            `A patient named "${sameNameMatch.fullName}" (${sameNameMatch.uhid}) is already registered with this mobile number. Select them or enter a different full name.`
          );
          setIsSubmitting(false);
          return;
        }

        const trimmedAddress = patientAddress.trim();
        const resolvedPermanentAddress = sameAsPermanentAddress
          ? trimmedAddress
          : permanentAddress.trim();

        const patRes = await fetch("/api/crm/patients", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            branchId: selectedBranchId || undefined,
            fullName: formData.fullName.trim(),
            phone: cleanPhone,
            gender: patientGender,
            dateOfBirth: patientDob || undefined,
            age: patientAge ? Number(patientAge) : undefined,
            address: trimmedAddress || undefined,
            permanentAddress: resolvedPermanentAddress || undefined,
            referralSource,
            referringDoctorName:
              referralSource === "DOCTOR_REFERRAL" ? referringDoctorName.trim() : undefined,
            specialRequirements: specialRequirements.trim() || undefined,
            communicationConsent,
            requireConsent: true,
            onDuplicate:
              sharedPhoneMode === "REGISTER_NEW"
                ? "CREATE_NEW_WITH_SHARED_PHONE"
                : "RETURN_EXISTING",
          }),
        });
        const patData = await patRes.json().catch(() => ({}));
        if (!patRes.ok) {
          throw new Error(patData.error || "Failed to register patient in clinic database.");
        }
        patientId = patData.patient?.id;
        uhid = patData.patient?.uhid;
      } else {
        const trimmedAddress = patientAddress.trim();
        const resolvedPermanentAddress = sameAsPermanentAddress
          ? trimmedAddress
          : permanentAddress.trim();
        const prevAddress = (selectedPatient?.address || "").trim();
        const prevPermanentAddress = (selectedPatient?.permanentAddress || "").trim();
        if (
          (trimmedAddress || resolvedPermanentAddress) &&
          (trimmedAddress !== prevAddress || resolvedPermanentAddress !== prevPermanentAddress)
        ) {
          await fetch(`/api/crm/patients/${patientId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              address: trimmedAddress || undefined,
              permanentAddress: resolvedPermanentAddress || null,
            }),
          }).catch(() => {});
        }
      }

      const isWalkInBooking = isQuickWalkIn || bookingChannel === "WALK_IN";

      if (visitMode === "CARE_PLAN") {
        const thRes = await fetch("/api/crm/therapy-slots/book", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            branchId: selectedBranchId,
            patientId,
            appointmentTypeId: effectiveTypeId || null,
            visitType,
            isWalkIn: isWalkInBooking,
            bookingChannel,
            chiefComplaints: formData.chiefComplaints || null,
            followUpDate: therapyFollowUpDate || null,
            remarks: therapyRemarks || null,
            planName: selectedType?.name || "Therapy Station Plan",
            carePlanId: prescribedTherapy?.id ?? null,
            sessions: therapySessions.map((s) => ({
              appointmentDate: s.appointmentDate,
              timeSlot: s.timeSlot,
              stationNumber: s.stationNumber,
            })),
          }),
        });
        const thData = await thRes.json().catch(() => ({}));
        if (!thRes.ok || !thData?.success) {
          throw new Error(thData?.error || "Failed to book therapy station slot(s).");
        }
        const bookedList: any[] = Array.isArray(thData.appointments) ? thData.appointments : [];
        const bookedFirst = bookedList[0];
        const bookedCount = bookedList.length || 1;
        invalidateSwrCache("appts:list:");
        invalidateSwrCache("opd:appts:");
        invalidateSwrCache("dashboard:appts:");
        window.dispatchEvent(
          new CustomEvent("hms-appointments-updated", {
            detail: {
              appointmentDate: bookedFirst?.appointmentDate || therapySessions[0]?.appointmentDate,
              branchId: selectedBranchId,
              isTherapy: true,
            },
          })
        );
        let mappedTherapy: Appointment | null = null;
        if (bookedFirst) {
          mappedTherapy = AppointmentService.createAppointmentRecord(
            {
              organizationId: bookedFirst.organizationId,
              branchId: bookedFirst.branchId || selectedBranchId,
              patientId: patientId!,
              patientName: formData.fullName,
              patientPhone: cleanPhone,
              patientUhid: uhid || "",
              doctorId: bookedFirst.doctorId || "",
              doctorName: "",
              department: bookedFirst.department || "Vision Therapy",
              appointmentDate: bookedFirst.appointmentDate || therapySessions[0]?.appointmentDate,
              timeSlot: bookedFirst.timeSlot || therapySessions[0]?.timeSlot,
              priority: isWalkInBooking ? "urgent" : "normal",
              chiefComplaints: formData.chiefComplaints,
              consultationFee: 0,
            },
            bookedFirst.tokenNumber
          );
          mappedTherapy.id = bookedFirst.id;
          mappedTherapy.tokenNumber = bookedFirst.tokenNumber;
          mappedTherapy.status = bookedFirst.status;
          mappedTherapy.source = isWalkInBooking ? "walk_in" : "sys";
          mappedTherapy.bookingChannel = bookedFirst.bookingChannel || bookingChannel;
          mappedTherapy.branchName = selectedBranch?.name;
          mappedTherapy.branchCode = selectedBranch?.branchCode;
          mappedTherapy.seriesId = bookedFirst.seriesId ?? undefined;
          mappedTherapy.sessionNumber = bookedFirst.sessionNumber ?? undefined;
          mappedTherapy.totalSessions = bookedFirst.totalSessions ?? undefined;
          (mappedTherapy as Appointment & { therapyStationNumber?: number | null }).therapyStationNumber =
            bookedFirst.therapyStationNumber ?? null;
          if (onBookSuccess) {
            onBookSuccess(mappedTherapy);
          }
        }
        toast.success(
          bookedCount > 1
            ? `Booked ${bookedCount} therapy station sessions.`
            : `Therapy slot booked on Station S${bookedFirst?.therapyStationNumber ?? "?"}.`
        );
        onOpenChange(false);
        if (mappedTherapy) {
          setTokenPrintAppointment(mappedTherapy);
        }
        return;
      }

      const selectedDoc = doctors.find((d) => d.id === effectiveDoctorId) || doctors[0];
      const isDocUUID =
        selectedDoc?.id &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(selectedDoc.id);

      if (!isDocUUID) {
        throw new Error("Please select an eligible practitioner for this branch & appointment type.");
      }

      // Only send durationMinutes when the computed duration actually differs from the appointment
      // type's standard duration AND the user is permitted to override it. Normal single-slot and
      // multi-slot range bookings omit durationMinutes entirely so the backend uses the type default.
      const durationPayload =
        needsDurationOverride && canOverrideDuration && effectiveDurationMins != null
          ? {
              durationMinutes: effectiveDurationMins,
              durationOverrideReason:
                overrideReason.trim() ||
                (enableDurationOverride
                  ? "Supervisor extended slot duration"
                  : `Multi-slot range booking (${selectedSlotRange.length} slots)`),
            }
          : {};

      const apptRes = await fetch("/api/crm/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientId,
          doctorId: selectedDoc.id,
          branchId: selectedBranchId || null,
          appointmentTypeId: effectiveTypeId || null,
          ...durationPayload,
          hasReferral: hasReferral || referralSource === "DOCTOR_REFERRAL",
          referralSource,
          referringDoctorName:
            referralSource === "DOCTOR_REFERRAL" ? referringDoctorName.trim() : null,
          communicationConsent,
          enquiryTicketId: initialEnquiryTicket?.id || null,
          idempotencyKey: bookingIdempotencyKeyRef.current || undefined,
          bookingChannel,
          visitType,
          isWalkIn: isWalkInBooking,
          department: selectedType?.name || selectedDoc.dept,
          appointmentDate: formData.appointmentDate,
          timeSlot: formData.timeSlot,
          ...(formData.selectedSlotStart ? { slotStart: formData.selectedSlotStart } : {}),
          ...(formData.selectedSlotEnd ? { slotEnd: formData.selectedSlotEnd } : {}),
          priority: isWalkInBooking ? "urgent" : formData.priority,
          chiefComplaints: formData.chiefComplaints || undefined,
          consultationFee: String(
            formData.fee || resolveBookingFee(selectedType, realDoctors.find((d) => d.id === selectedDoc.id))
          ),
          source:
            bookingChannel === "WHATSAPP"
              ? "WHATSAPP"
              : bookingChannel === "VOICE_DOGRAH"
              ? "VOICE_DOGRAH"
              : "WEB",
        }),
      });

      const apptData = await apptRes.json().catch(() => ({}));

      if (!apptRes.ok) {
        if (Array.isArray(apptData.suggestedSlots)) {
          setErrorSuggestions(apptData.suggestedSlots);
        }
        if (Array.isArray(apptData.alternateBranches)) {
          setErrorAltBranches(apptData.alternateBranches);
        }
        throw new Error(
          apptData.error || "Failed to schedule appointment in clinic database."
        );
      }

      const createdList: any[] = Array.isArray(apptData.appointments)
        ? apptData.appointments
        : [apptData.appointment];

      let firstRecord: Appointment | null = null;
      for (const realAppointment of createdList) {
        const record = AppointmentService.createAppointmentRecord(
          {
            organizationId: realAppointment.organizationId,
            branchId: realAppointment.branchId || selectedBranchId || "",
            patientId: patientId!,
            patientName: formData.fullName,
            patientPhone: cleanPhone,
            patientUhid: uhid || "",
            doctorId: selectedDoc.id,
            doctorName: selectedDoc.name,
            department: selectedType?.name || selectedDoc.dept,
            appointmentDate: realAppointment.appointmentDate || formData.appointmentDate,
            timeSlot: realAppointment.timeSlot || formData.timeSlot,
            priority: isWalkInBooking ? "urgent" : formData.priority,
            chiefComplaints: formData.chiefComplaints,
            consultationFee: formData.fee,
          },
          realAppointment.tokenNumber
        );
        record.id = realAppointment.id;
        // Keep the exact DB-assigned token (createAppointmentRecord recomputes from local state)
        record.tokenNumber = realAppointment.tokenNumber;
        record.status = realAppointment.status;
        record.source = isWalkInBooking
          ? "walk_in"
          : bookingChannel === "WHATSAPP" || bookingChannel === "WEBSITE"
          ? "online"
          : "sys";
        record.durationMinutes = realAppointment.durationMinutes ?? selectedType?.durationMinutes;
        record.bufferMinutes = realAppointment.bufferMinutes ?? selectedType?.bufferAfterMinutes;
        record.bookingChannel = realAppointment.bookingChannel || bookingChannel;
        record.branchName = selectedBranch?.name;
        record.branchCode = selectedBranch?.branchCode;
        record.appointmentTypeName = selectedType?.name;
        record.approvalStatus = realAppointment.approvalStatus;
        record.seriesId = realAppointment.seriesId ?? undefined;
        record.sessionNumber = realAppointment.sessionNumber ?? undefined;
        record.totalSessions = realAppointment.totalSessions ?? undefined;

        if (!firstRecord) firstRecord = record;
      }

      if (mentionedStaff.length > 0 && firstRecord) {
        try {
          const { sentCount } = await dispatchStaffMentions({
            recipientUserIds: mentionedStaff.map((s) => s.userId),
            message:
              formData.chiefComplaints.trim() ||
              `Tagged you on new appointment for ${formData.fullName}`,
            sourcePage: "Appointments",
            sourcePath: `/appointments?date=${firstRecord.appointmentDate}`,
            patientId: patientId || null,
            patientName: formData.fullName,
            patientUhid: uhid || null,
            patientPhone: cleanPhone,
            appointmentId: firstRecord.id,
            branchId: firstRecord.branchId || null,
            metadataJson: {
              doctorName: selectedDoc.name,
              department: selectedType?.name || selectedDoc.dept,
              tokenNumber: firstRecord.tokenNumber ?? null,
              appointmentDate: firstRecord.appointmentDate,
              timeSlot: firstRecord.timeSlot,
            },
          });
          if (sentCount > 0) {
            toast.success(`Notified ${sentCount} tagged staff member${sentCount > 1 ? "s" : ""}`);
          }
          setMentionedStaff([]);
        } catch {
          // Non-fatal: appointment already created
        }
      }

      bookingIdempotencyKeyRef.current = "";
      slotsCacheRef.current.clear();
      invalidateSwrCache("appts:list:");
      invalidateSwrCache("opd:appts:");
      invalidateSwrCache("dashboard:appts:");
      if (firstRecord && onBookSuccess) onBookSuccess(firstRecord);
      onOpenChange(false);
      if (firstRecord) {
        toast.success(
          createdList.length > 1
            ? `Booked ${createdList.length} sessions — Token #${firstRecord.tokenNumber}`
            : `Appointment booked — Token #${firstRecord.tokenNumber}`
        );
        setTokenPrintAppointment(firstRecord);
      }
    } catch (err: any) {
      let friendlyMsg = err.message || "Failed to schedule appointment.";
      if (
        friendlyMsg.includes("insert into") ||
        friendlyMsg.includes("values (")
      ) {
        friendlyMsg = "A database conflict occurred while saving. Please pick another slot.";
      }
      showValidationError(friendlyMsg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
        className="max-w-2xl max-h-[92vh] flex flex-col p-0 overflow-hidden sm:rounded-2xl shadow-2xl border-slate-200"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between shrink-0 bg-slate-50/80">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600 shrink-0">
              {isQuickWalkIn ? (
                <Zap className="h-4 w-4 text-amber-500 fill-amber-500" />
              ) : (
                <Clock className="h-4 w-4 text-[#2563EB]" />
              )}
            </div>
            <div>
              <DialogTitle className="text-sm font-bold text-slate-900 leading-tight">
                {isQuickWalkIn
                  ? "Issue Instant Walk-In Token"
                  : "Book Branch-Aware Clinic Appointment"}
              </DialogTitle>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Branch &rarr; Visit Mode &rarr; Medical Type &rarr; Visit Type &rarr; Eligible Practitioner &rarr; Verified Live Slots
              </p>
            </div>
          </div>
        </div>

        <form
          noValidate
          onSubmit={handleSubmit}
          onKeyDown={(e) => handleEnterNavigation(e)}
          className="flex-1 flex flex-col min-h-0 overflow-hidden"
        >
          <div ref={scrollBodyRef} className="overflow-y-auto px-5 py-4 space-y-4 flex-1">
            {/* Scheduling Error Alert + One-Click Alternative Suggestions */}
            {bookingError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs space-y-2 shadow-2xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold block">Scheduling Notice:</span>
                      <span>{bookingError}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setBookingError(null)}
                    className="text-rose-500 hover:text-rose-800 p-0.5"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {errorSuggestions.length > 0 && (
                  <div className="pt-1 border-t border-rose-200/80">
                    <span className="text-[11px] font-semibold block mb-1">
                      Suggested Open Slots at Branch:
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {errorSuggestions.map((s) => (
                        <button
                          key={s.slotStart}
                          type="button"
                          onClick={() =>
                            applyRecommendedDateSlot(
                              formData.appointmentDate,
                              formData.doctorId,
                              s
                            )
                          }
                          className="px-2.5 py-1 rounded-md bg-white border border-rose-300 text-rose-900 font-mono text-[11px] hover:bg-rose-100 cursor-pointer"
                        >
                          {s.localDisplay}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {errorAltBranches.length > 0 && (
                  <div className="pt-1 border-t border-rose-200/80">
                    <span className="text-[11px] font-semibold block mb-1">
                      Available at Alternate Branch:
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {errorAltBranches.map((ab) =>
                        ab.slots[0] ? (
                          <button
                            key={ab.branchId}
                            type="button"
                            onClick={() =>
                              applyAlternateBranch(
                                ab.branchId,
                                ab.doctorId,
                                ab.date,
                                ab.slots[0]
                              )
                            }
                            className="px-2.5 py-1 rounded-md bg-white border border-blue-300 text-blue-800 text-[11px] hover:bg-blue-50 cursor-pointer"
                          >
                            {ab.branchCode}: {ab.doctorName} ({ab.slots[0].localDisplay})
                          </button>
                        ) : null
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Step 1, Step 2, Step 3 & Step 4: Branch, Visit Mode, Medical Type, Visit Type */}
            {!contextLoaded && branches.length === 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 animate-pulse">
                <div className="h-14 rounded-md bg-slate-200/70" />
                <div className="h-14 rounded-md bg-slate-200/70" />
                <div className="h-14 rounded-md bg-slate-200/70" />
                <div className="h-14 rounded-md bg-slate-200/70" />
              </div>
            ) : branches.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <label className="text-xs font-semibold text-slate-700 flex items-center gap-1 mb-1">
                    <MapPin className="h-3.5 w-3.5 text-blue-600" />
                    <span>1. Clinic Branch</span>
                  </label>
                  <select
                    value={selectedBranchId}
                    onChange={(e) => {
                      const nextBranchId = e.target.value;
                      const nextTypes = getEligibleTypesForBranch(nextBranchId);
                      const typeStillValid = nextTypes.some((t) => t.id === effectiveTypeId);
                      const nextType = typeStillValid
                        ? nextTypes.find((t) => t.id === effectiveTypeId) || null
                        : (isQuickWalkIn
                            ? nextTypes.find((t) => t.code === "WALK_IN")
                            : undefined) ||
                          nextTypes[0] ||
                          null;
                      const nextDocs = getEligibleDoctors(nextBranchId, nextType);
                      const nextDoc = pickPreferredDoctor(
                        nextDocs,
                        nextBranchId,
                        nextType,
                        effectiveDoctorId
                      );

                      setSelectedBranchId(nextBranchId);
                      setSelectedTypeId(nextType?.id || "");
                      if (nextType) {
                        setOverrideDurationMins(
                          nextType.durationMaxMinutes || nextType.durationMinutes || 30
                        );
                        setEnableDurationOverride(false);
                        setOverrideReason("");
                      }
                      setFormData((prev) => ({
                        ...prev,
                        doctorId: nextDoc?.id || "",
                        doctorName: nextDoc?.fullName || "",
                        department: nextType?.name || nextDoc?.specialty || "",
                        fee: resolveBookingFee(nextType, nextDoc),
                      }));
                    }}
                    className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-800"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.branchCode} — {b.name}{" "}
                        {b.branchType === "OUTSTATION"
                          ? `(Outstation • ${b.advanceBookingWindowDays}d window)`
                          : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 flex items-center gap-1 mb-1">
                    <CalendarClock className="h-3.5 w-3.5 text-blue-600" />
                    <span>2. Visit Mode</span>
                  </label>
                  <select
                    value={visitMode}
                    onChange={(e) => {
                      const nextMode = e.target.value as VisitBookingMode;
                      setVisitMode(nextMode);
                      if (nextMode === "CARE_PLAN") {
                        setSelectedSlotRange([]);
                        setEnableDurationOverride(false);
                        setOverrideReason("");
                        setFormData((prev) => ({
                          ...prev,
                          timeSlot: "",
                          selectedSlotStart: "",
                          selectedSlotEnd: "",
                        }));
                      }
                    }}
                    className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 cursor-pointer"
                  >
                    <option value="CONSULTATION">Consultation (Single Day)</option>
                    <option value="CARE_PLAN">Therapy (Station Slots · Single / Multi-Day)</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 flex items-center gap-1 mb-1">
                    <CalendarClock className="h-3.5 w-3.5 text-indigo-600" />
                    <span>3. Medical Type</span>
                  </label>
                  <select
                    value={effectiveTypeId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      const nextType = appointmentTypes.find((t) => t.id === nextId) || null;
                      const nextDocs = getEligibleDoctors(selectedBranchId, nextType);
                      const nextDoc = pickPreferredDoctor(
                        nextDocs,
                        selectedBranchId,
                        nextType,
                        effectiveDoctorId
                      );

                      setSelectedTypeId(nextId);
                      if (nextType) {
                        setOverrideDurationMins(
                          nextType.durationMaxMinutes || nextType.durationMinutes || 30
                        );
                        setEnableDurationOverride(false);
                        setOverrideReason("");
                        if (
                          nextType.category === "THERAPY" ||
                          nextType.category === "REHABILITATION"
                        ) {
                          setVisitMode("CARE_PLAN");
                        }
                      }
                      setFormData((prev) => ({
                        ...prev,
                        doctorId: nextDoc?.id || "",
                        doctorName: nextDoc?.fullName || "",
                        department: nextType?.name || nextDoc?.specialty || "",
                        fee: resolveBookingFee(nextType, nextDoc),
                      }));
                    }}
                    className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-800"
                  >
                    {appointmentTypes.length === 0 ? (
                      <option value="">No appointment types configured</option>
                    ) : (
                      appointmentTypes.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.durationMinutes}m
                          {t.bufferAfterMinutes > 0 ? ` + ${t.bufferAfterMinutes}m buf` : ""})
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 flex items-center gap-1 mb-1">
                    <Phone className="h-3.5 w-3.5 text-violet-600" />
                    <span>4. Visit Type</span>
                  </label>
                  <select
                    value={visitType}
                    onChange={(e) =>
                      setVisitType(
                        e.target.value === "TELECOMMUNICATION"
                          ? "TELECOMMUNICATION"
                          : "ON_CENTRE"
                      )
                    }
                    className={`w-full h-9 rounded-md border px-2.5 text-xs font-semibold cursor-pointer ${
                      visitType === "TELECOMMUNICATION"
                        ? "border-violet-300 bg-violet-50/70 text-violet-800"
                        : "border-slate-200 bg-white text-slate-800"
                    }`}
                  >
                    <option value="ON_CENTRE">On Centre</option>
                    <option value="TELECOMMUNICATION">Teleconsultation</option>
                  </select>
                </div>

                {selectedType && (
                  <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center gap-1.5 text-[10px]">
                    <Badge variant="outline" className="bg-white font-mono">
                      Occupancy: {effectiveDurationMins ?? selectedType.durationMinutes}m
                      {selectedType.bufferAfterMinutes > 0
                        ? ` + ${selectedType.bufferAfterMinutes}m buffer`
                        : ""}
                    </Badge>
                    {selectedType.preRegMode !== "NONE" && (
                      <Badge className="bg-blue-50 text-blue-700 border-blue-200">
                        Pre-Reg: {selectedType.preRegMode}
                      </Badge>
                    )}
                    {selectedType.requiresReferral && (
                      <Badge className="bg-purple-50 text-purple-700 border-purple-200">
                        Referral Required
                      </Badge>
                    )}
                    {selectedType.requiresExistingPatient && (
                      <Badge className="bg-teal-50 text-teal-700 border-teal-200">
                        Existing Patient Only
                      </Badge>
                    )}
                    {selectedType.requiresDoctorApproval && (
                      <Badge className="bg-amber-50 text-amber-800 border-amber-200">
                        Requires Doctor Approval
                      </Badge>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Doctor Approval Notice + Referral Toggle + Duration Override */}
            {selectedType?.requiresDoctorApproval && (
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
                <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  <b>Doctor Approval Required:</b> {selectedType.name} will be saved as{" "}
                  <b>Pending Approval</b> until Dr. Rajeev Prasad approves it.
                </span>
              </div>
            )}

            {(selectedType?.requiresReferral || selectedType?.allowExistingOrReferral) && (
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasReferral}
                  onChange={(e) => setHasReferral(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                <span className="font-medium">
                  Patient has valid clinical referral on file
                  {selectedType.requiresReferral ? " (Mandatory)" : ""}
                </span>
              </label>
            )}

            {/* Patient Search & Autocomplete */}
            <div className="relative">
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                Search Registered Patient (MRD / Phone / Name)
              </label>
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  value={searchPatient}
                  onChange={(e) => setSearchPatient(e.target.value)}
                  placeholder="Type name, phone (e.g. 81789...) or MRD..."
                  className="pl-9 text-xs h-9"
                />
                {searchingPatients && (
                  <Loader2 className="absolute right-3 top-2.5 h-4 w-4 text-slate-400 animate-spin" />
                )}
              </div>

              {mergedPatientSuggestions.length > 0 && (
                <div className="absolute top-full left-0 right-0 z-30 mt-1 max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl p-1 divide-y divide-slate-100">
                  {mergedPatientSuggestions.map((p) => (
                    <button
                      key={p.id || p.uhid}
                      type="button"
                      onClick={() => selectSuggestedPatient(p)}
                      className="w-full p-2 text-left hover:bg-blue-50/80 rounded-lg flex items-center justify-between text-xs transition-colors cursor-pointer"
                    >
                      <div>
                        <span className="font-semibold text-slate-900">{p.fullName}</span>
                        <span className="text-slate-400 ml-2 font-mono text-[11px]">
                          ({p.uhid})
                        </span>
                      </div>
                      <span className="font-mono text-slate-600 text-[11px]">{p.phone}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {selectedPatient && (
              <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <UserCheck className="h-4 w-4 text-[#2563EB] shrink-0" />
                    <span className="font-semibold text-blue-900">
                      {patientLookupInfo?.isReturning ? "Returning Patient: " : "Linked Patient: "}
                      {selectedPatient.fullName || formData.fullName}{" "}
                      <span className="font-mono text-blue-700">
                        ({selectedPatient.uhid || formData.uhid})
                      </span>
                    </span>
                    {patientLookupInfo?.ageGroup && (
                      <Badge variant="outline" className="text-[10px] bg-white text-blue-800">
                        {patientLookupInfo.ageGroup}
                      </Badge>
                    )}
                    {patientLookupInfo?.previousVisitSummary?.isFrequentRescheduler && (
                      <Badge className="text-[10px] bg-amber-100 text-amber-900 border-amber-300">
                        Frequent Reschedule ({patientLookupInfo.previousVisitSummary.rescheduleCount90d}x / 90d)
                      </Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {sharedPhoneCandidates.length > 0 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setSharedPhoneDialogOpen(true)}
                        className="h-6 text-[10px] text-emerald-700 hover:text-emerald-900 hover:bg-emerald-100 cursor-pointer"
                      >
                        Register Another on #
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setSelectedPatient(null);
                        setPatientLookupInfo(null);
                        setSharedPhoneCandidates([]);
                        setSharedPhoneDialogOpen(false);
                        setSharedPhoneMode("UNDECIDED");
                        promptedPhoneRef.current = "";
                        setFormData((prev) => ({ ...prev, fullName: "", phone: "", uhid: "" }));
                      }}
                      className="h-6 text-[10px] text-blue-700 hover:text-blue-900 hover:bg-blue-100 cursor-pointer"
                    >
                      Change
                    </Button>
                  </div>
                </div>

                {patientLookupInfo?.previousVisitSummary && (
                  <div className="text-[11px] text-blue-900/90 bg-white/80 rounded-lg px-2.5 py-1.5 border border-blue-200/70 space-y-0.5">
                    <div className="text-[10px] text-slate-600">
                      <b>Verbally Confirm:</b> {selectedPatient.fullName || formData.fullName} •{" "}
                      <span className="capitalize">{selectedPatient.gender || patientGender}</span>
                      {selectedPatient.dateOfBirth
                        ? ` • DOB: ${selectedPatient.dateOfBirth}`
                        : selectedPatient.age
                        ? ` • Age: ${selectedPatient.age}y`
                        : ""}
                    </div>
                    <div>
                      <span className="font-semibold">Previous Visit Summary: </span>
                      {patientLookupInfo.previousVisitSummary.lastVisitDate ? (
                        <>
                          {patientLookupInfo.previousVisitSummary.lastVisitDate} •{" "}
                          {patientLookupInfo.previousVisitSummary.lastBranchCode || "Clinic"} •{" "}
                          {patientLookupInfo.previousVisitSummary.lastDoctorName || "Practitioner"}
                          {patientLookupInfo.previousVisitSummary.lastDiagnosis
                            ? ` • Dx: ${patientLookupInfo.previousVisitSummary.lastDiagnosis}`
                            : ""}
                        </>
                      ) : (
                        "Registered on file — 0 prior visits."
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {!selectedPatient && sharedPhoneCandidates.length > 0 && (
              <div className="p-2.5 rounded-xl bg-emerald-50/80 border border-emerald-200 flex items-center justify-between gap-2 text-xs">
                <div className="text-[11px] text-emerald-900 min-w-0">
                  <b>{sharedPhoneMode === "REGISTER_NEW" ? "New Patient on Shared Mobile:" : "Existing Patient Found:"}</b>{" "}
                  Number already linked to{" "}
                  <span className="font-semibold">
                    {sharedPhoneCandidates.map((c) => c.fullName).join(", ")}
                  </span>
                  {sharedPhoneMode === "REGISTER_NEW" && " — enter a different full name below."}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSharedPhoneDialogOpen(true)}
                  className="h-7 text-[11px] border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-100 shrink-0 cursor-pointer"
                >
                  Select Existing
                </Button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Patient Full Name *
                </label>
                <div className="relative">
                  <User className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <Input
                    value={formData.fullName}
                    onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                    placeholder="Enter patient name"
                    className="pl-8 text-xs h-9"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  10-Digit Mobile Number *
                </label>
                <div className="relative">
                  <Phone className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <Input
                    value={formData.phone}
                    onChange={(e) => {
                      const val = e.target.value.replace(/\D/g, "").slice(0, 10);
                      setFormData({ ...formData, phone: val });
                      if (
                        selectedPatient &&
                        val !== (selectedPatient.phone || "").replace(/\D/g, "").slice(-10)
                      ) {
                        setSelectedPatient(null);
                      }
                      if (val.length < 10) {
                        setPatientLookupInfo(null);
                        setSharedPhoneCandidates([]);
                        setSharedPhoneMode("UNDECIDED");
                        promptedPhoneRef.current = "";
                      }
                    }}
                    placeholder="Enter 10-digit mobile"
                    inputMode="numeric"
                    maxLength={10}
                    className="pl-8 text-xs h-9 font-mono"
                    required
                  />
                </div>
              </div>
            </div>

            {!selectedPatient && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Gender *
                  </label>
                  <select
                    value={patientGender}
                    onChange={(e) =>
                      setPatientGender(e.target.value as "male" | "female" | "other")
                    }
                    className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-800"
                  >
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Date of Birth
                  </label>
                  <Input
                    type="date"
                    value={patientDob}
                    onChange={(e) => setPatientDob(e.target.value)}
                    className="h-9 text-xs"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Age (if DOB unknown)
                  </label>
                  <Input
                    type="number"
                    min={0}
                    max={120}
                    value={patientAge}
                    onChange={(e) => setPatientAge(e.target.value)}
                    placeholder="Years"
                    className="h-9 text-xs"
                  />
                </div>
              </div>
            )}

            {/* Patient Address (Current & Permanent) */}
            <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-700">
                  {sameAsPermanentAddress ? "Patient Address" : "Current Address"}
                </label>
                <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={sameAsPermanentAddress}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setSameAsPermanentAddress(checked);
                      if (checked) {
                        setPermanentAddress(patientAddress);
                      }
                    }}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                  />
                  <span>Same address for Current &amp; Permanent Address</span>
                </label>
              </div>
              {sameAsPermanentAddress ? (
                <Input
                  value={patientAddress}
                  onChange={(e) => {
                    setPatientAddress(e.target.value);
                    setPermanentAddress(e.target.value);
                  }}
                  placeholder="Enter full address (current & permanent)"
                  className="h-9 text-xs bg-white"
                />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-medium text-slate-600 block mb-1">
                      Current Address
                    </label>
                    <Input
                      value={patientAddress}
                      onChange={(e) => setPatientAddress(e.target.value)}
                      placeholder="Enter current residential address"
                      className="h-9 text-xs bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-slate-600 block mb-1">
                      Permanent Address
                    </label>
                    <Input
                      value={permanentAddress}
                      onChange={(e) => setPermanentAddress(e.target.value)}
                      placeholder="Enter permanent address"
                      className="h-9 text-xs bg-white"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Step 4: Eligible Practitioner Selection (Hidden for Therapy — station-based & not doctor-dependent) */}
            {visitMode !== "CARE_PLAN" && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-slate-700">
                  4. Select Eligible Practitioner
                </label>
                <span className="text-[10px] text-slate-400">
                  {loadingDoctors ? "Filtering matrix..." : `${doctors.length} eligible`}
                </span>
              </div>
              {doctors.length === 0 ? (
                <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-800">
                  No practitioners are eligible for this Appointment Type at the selected Branch.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {doctors.map((doc) => {
                    const isSelected = effectiveDoctorId === doc.id;
                    return (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => handleDoctorChange(doc.id)}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                          isSelected
                            ? "border-[#2563EB] bg-blue-50/70 ring-1 ring-blue-500 shadow-2xs"
                            : "border-slate-200 hover:border-slate-300 bg-white"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <div className="font-bold text-xs text-slate-900 truncate">
                            {doc.name}
                          </div>
                          <Badge variant="outline" className="text-[9px] font-mono shrink-0">
                            {doc.assignmentMode}
                          </Badge>
                        </div>
                        <div className="text-[10px] text-slate-500 truncate mt-0.5">
                          {doc.dept}
                        </div>
                        <div className="flex items-center justify-between mt-1.5">
                          <span className="text-[11px] font-bold text-[#2563EB]">
                            ₹{doc.fee}
                          </span>
                          {doc.minNoticeHours > 0 && (
                            <span className="text-[10px] font-medium text-amber-700">
                              Min {doc.minNoticeHours}h notice
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            )}

            {/* Live Station-Based Therapy Slot Picker (No Doctor Required) */}
            {visitMode === "CARE_PLAN" && selectedPatient?.id && (
              <PrescribedTherapyPicker
                key={selectedPatient.id}
                patientId={selectedPatient.id}
                preferredId={initialCarePlanId}
                value={prescribedTherapy}
                onChange={setPrescribedTherapy}
              />
            )}
            {visitMode === "CARE_PLAN" && (
              <TherapyStationSlotPicker
                branchId={selectedBranchId}
                patientId={selectedPatient?.id}
                selectedDate={formData.appointmentDate}
                onDateChange={(d) =>
                  setFormData((prev) => ({ ...prev, appointmentDate: d }))
                }
                sessions={therapySessions}
                onChangeSessions={setTherapySessions}
                followUpDate={therapyFollowUpDate}
                onFollowUpDateChange={setTherapyFollowUpDate}
                remarks={therapyRemarks}
                onRemarksChange={setTherapyRemarks}
                isWalkIn={isQuickWalkIn || bookingChannel === "WALK_IN"}
              />
            )}

            {/* Appointment Date, Priority & Optional Duration Override */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {visitMode === "CONSULTATION" && (
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Appointment Date
                  </label>
                  <DateInputDDMMYYYY
                    value={formData.appointmentDate}
                    onChange={(iso) => setFormData({ ...formData, appointmentDate: iso })}
                    className="text-xs h-9"
                    min={getLocalDateStr()}
                  />
                </div>
              )}
              <div className={visitMode === "CARE_PLAN" ? "sm:col-span-2" : ""}>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Priority Triage
                </label>
                <select
                  value={formData.priority}
                  onChange={(e) => setFormData({ ...formData, priority: e.target.value as any })}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
                >
                  <option value="normal">Normal Outpatient</option>
                  <option value="urgent">Urgent Consult</option>
                  <option value="emergency">Emergency Fast-Track</option>
                </select>
              </div>
            </div>

            {/* Optional Supervisor Duration Override (permission-gated server-side) */}
            {selectedType && (
              <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
                {canOverrideDuration ? (
                  <>
                    <label className="flex items-center justify-between text-xs cursor-pointer">
                      <span className="font-medium text-slate-700">
                        Branch Incharge Duration Override (Standard: {selectedType.durationMinutes}m
                        {selectedType.durationMaxMinutes
                          ? `–${selectedType.durationMaxMinutes}m`
                          : ""}
                        )
                      </span>
                      <input
                        type="checkbox"
                        checked={enableDurationOverride}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setEnableDurationOverride(checked);
                          if (checked && selectedSlotRange.length > 1) {
                            const first = selectedSlotRange[0];
                            setSelectedSlotRange([first]);
                            setFormData((prev) => ({
                              ...prev,
                              timeSlot: first.timeSlot,
                              selectedSlotStart: first.slotStart,
                              selectedSlotEnd: first.slotEnd,
                            }));
                          }
                        }}
                        className="h-4 w-4 rounded border-slate-300 text-blue-600"
                      />
                    </label>
                    {enableDurationOverride && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                        <div>
                          <Input
                            type="number"
                            min={5}
                            max={240}
                            value={overrideDurationMins}
                            onChange={(e) => setOverrideDurationMins(Number(e.target.value))}
                            className="h-8 text-xs bg-white"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <Input
                            value={overrideReason}
                            onChange={(e) => setOverrideReason(e.target.value)}
                            placeholder="Audit reason (e.g. Complex binocular evaluation)"
                            className="h-8 text-xs bg-white"
                          />
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-[11px] text-slate-500">
                    Standard duration: <b>{selectedType.durationMinutes}m</b>. Extending duration or
                    selecting a multi-slot range requires Branch Incharge, Admin, or Owner permission.
                  </p>
                )}
              </div>
            )}

            {/* Step 5: Live Verified Slots (Single Consultation Only; Recurring manages its own preview) */}
            {visitMode === "CONSULTATION" && <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-blue-600" />
                  <span>5. Verified Available Time Slots</span>
                </label>
                {loadingSlots ? (
                  <span className="text-[10px] text-slate-400 flex items-center gap-1">
                    <Loader2 className="h-3 w-3 animate-spin" /> Checking calendar &amp; locks...
                  </span>
                ) : liveSlots.length > 0 ? (
                  <Badge
                    variant="outline"
                    className="text-[10px] text-emerald-700 bg-emerald-50 border-emerald-200 font-medium"
                  >
                    ● {liveSlots.length} Verified Open
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className="text-[10px] text-rose-700 bg-rose-50 border-rose-200"
                  >
                    0 Slots Open
                  </Badge>
                )}
              </div>

              {loadingSlots ? (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2" aria-busy="true">
                  {Array.from({ length: 8 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="h-8 rounded-lg bg-slate-100 border border-slate-200/80 animate-pulse"
                    />
                  ))}
                </div>
              ) : liveSlots.length > 0 ? (
                <div className="space-y-2">
                  {selectedTimeRangeLabel && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-xs">
                      <span className="font-semibold text-blue-900">
                        Booked Time Range:{" "}
                        <span className="font-mono font-bold text-blue-700">
                          {selectedTimeRangeLabel}
                        </span>
                      </span>
                      <span className="text-[10px] text-blue-700">
                        {canOverrideDuration
                          ? `Click adjacent slots to extend range (${selectedSlotRange.length} slot${
                              selectedSlotRange.length > 1 ? "s" : ""
                            })`
                          : "Single-slot selection (range requires override permission)"}
                      </span>
                    </div>
                  )}
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                    {(matrixSlots.length > 0
                      ? matrixSlots
                      : liveSlots.map((s) => ({
                          ...s,
                          status: "AVAILABLE" as const,
                          unavailableLabel: null,
                        }))
                    ).map((slot) => {
                      const isAvailable = slot.status === "AVAILABLE";
                      const isSelected =
                        isAvailable &&
                        selectedSlotRange.some((s) => s.slotStart === slot.slotStart);
                      return (
                        <button
                          key={`${slot.slotStart}-${slot.timeSlot}`}
                          type="button"
                          disabled={!isAvailable}
                          onClick={() => isAvailable && handleSlotClick(slot)}
                          title={
                            isAvailable
                              ? `Select ${slot.localDisplay}`
                              : `${slot.localDisplay} — ${slot.unavailableLabel || slot.status}`
                          }
                          className={`py-2 px-2 rounded-lg text-xs font-mono font-medium transition-all flex flex-col items-center justify-center ${
                            !isAvailable
                              ? "bg-slate-100 border border-slate-200 text-slate-400 cursor-not-allowed line-through opacity-75"
                              : isSelected
                              ? "bg-[#2563EB] text-white shadow-xs font-bold ring-2 ring-blue-300 cursor-pointer"
                              : "bg-white border border-slate-200 text-slate-700 hover:border-blue-400 hover:bg-blue-50/30 cursor-pointer"
                          }`}
                        >
                          <span>{slot.localDisplay}</span>
                          {!isAvailable && (
                            <span className="text-[9px] font-sans not-italic no-underline text-rose-500 font-semibold mt-0.5">
                              {slot.unavailableLabel || slot.status}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-700 space-y-2">
                  <p className="font-medium text-slate-800">
                    {unavailableReason ||
                      "No open slots available for the selected practitioner, branch, and date."}
                  </p>

                  {recommendations && recommendations.nextBranchSlots.length > 0 && (
                    <div>
                      <span className="text-[11px] font-semibold text-slate-600 block mb-1">
                        Next Open Slots at {selectedBranch?.branchCode || "Branch"}:
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {recommendations.nextBranchSlots.map((item, idx) => (
                          <button
                            key={`${item.date}-${item.slot.timeSlot}-${idx}`}
                            type="button"
                            onClick={() =>
                              applyRecommendedDateSlot(item.date, item.doctorId, item.slot)
                            }
                            className="px-2.5 py-1 rounded-md bg-white border border-blue-200 text-blue-700 text-[11px] font-mono hover:bg-blue-50 cursor-pointer"
                          >
                            {item.date} • {item.slot.localDisplay}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {recommendations && recommendations.alternateBranches.length > 0 && (
                    <div>
                      <span>
                        Alternate Branch Availability ({formatIsoToDDMMYYYY(formData.appointmentDate)}):
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {recommendations.alternateBranches.map((ab) =>
                          ab.slots[0] ? (
                            <button
                              key={ab.branchId}
                              type="button"
                              onClick={() =>
                                applyAlternateBranch(
                                  ab.branchId,
                                  ab.doctorId,
                                  ab.date,
                                  ab.slots[0]
                                )
                              }
                              className="px-2.5 py-1 rounded-md bg-white border border-emerald-200 text-emerald-700 text-[11px] hover:bg-emerald-50 cursor-pointer"
                            >
                              Switch to {ab.branchCode} ({ab.doctorName} •{" "}
                              {ab.slots[0].localDisplay})
                            </button>
                          ) : null
                        )}
                      </div>
                    </div>
                  )}

                  {/* SOP Step 6 & Page 7: Add to Branch Waitlist rather than turning patient away */}
                  <div className="pt-2 border-t border-slate-200 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-600">
                        Alternatives unsuitable? Add patient to branch auto-cascade waitlist:
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setWaitlistDateEnd(formData.appointmentDate);
                          setWaitlistOpen((v) => !v);
                        }}
                        className="h-7 text-[11px] bg-white border-blue-300 text-blue-700"
                      >
                        {waitlistOpen ? "Hide Waitlist" : "Add to Waitlist"}
                      </Button>
                    </div>

                    {waitlistSavedMsg && (
                      <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-medium">
                        {waitlistSavedMsg}
                      </div>
                    )}

                    {waitlistOpen && (
                      <div className="p-2.5 rounded-lg bg-white border border-blue-200 grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                            Preferred Until Date
                          </label>
                          <DateInputDDMMYYYY
                            min={formData.appointmentDate}
                            value={waitlistDateEnd || formData.appointmentDate}
                            onChange={(iso) => setWaitlistDateEnd(iso)}
                            className="h-8 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                            Time Window
                          </label>
                          <select
                            value={waitlistTimeWindow}
                            onChange={(e) => setWaitlistTimeWindow(e.target.value as any)}
                            className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs"
                          >
                            <option value="ANY">Any Time</option>
                            <option value="MORNING">Morning (&lt;12 PM)</option>
                            <option value="AFTERNOON">Afternoon (12–4 PM)</option>
                            <option value="EVENING">Evening (4–7 PM)</option>
                          </select>
                        </div>
                        <div className="flex items-end">
                          <Button
                            type="button"
                            size="sm"
                            disabled={submittingWaitlist}
                            onClick={handleAddToWaitlist}
                            className="w-full h-8 bg-[#2563EB] hover:bg-blue-700 text-xs"
                          >
                            {submittingWaitlist ? "Saving..." : "Confirm Waitlist"}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>}

            {/* Chief Complaints + Auto-Suggest Appointment Type */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-700">
                  Chief Complaints &amp; Visit Notes
                </label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={suggestingType || !formData.chiefComplaints.trim()}
                  onClick={handleSuggestAppointmentType}
                  className="h-6 text-[10px] border-indigo-200 text-indigo-700 hover:bg-indigo-50"
                >
                  {suggestingType ? "Matching..." : "Suggest Appointment Type"}
                </Button>
              </div>
              <StaffMentionInput
                value={formData.chiefComplaints}
                onChange={(val, mentions) => {
                  setFormData({ ...formData, chiefComplaints: val });
                  setMentionedStaff(mentions);
                }}
                placeholder="e.g. Blurred distance vision, or type @ to tag staff..."
              />
              {typeSuggestionNote && (
                <p className="text-[11px] text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-md px-2 py-1">
                  {typeSuggestionNote}
                </p>
              )}
            </div>

            {/* Channel, Referral Governance, Special Requirements & Communication Consent */}
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Booking Channel
                  </label>
                  <select
                    value={bookingChannel}
                    onChange={(e) => setBookingChannel(e.target.value)}
                    className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs"
                  >
                    <option value="WEB">CRM Web Desk</option>
                    <option value="WALK_IN">Walk-in Counter</option>
                    <option value="PHONE_IVR">Phone / IVR</option>
                    <option value="WHATSAPP">WhatsApp Business</option>
                    <option value="WEBSITE">Website Form</option>
                    <option value="GOOGLE">Google Business</option>
                    <option value="JUSTDIAL">JustDial</option>
                    <option value="SOCIAL_MEDIA">Social Media DM</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Referral Source *
                  </label>
                  <select
                    value={referralSource}
                    onChange={(e) => {
                      const val = e.target.value;
                      setReferralSource(val);
                      if (val === "DOCTOR_REFERRAL") setHasReferral(true);
                    }}
                    className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs"
                  >
                    <option value="WALK_IN">Walk-in</option>
                    <option value="WHATSAPP">WhatsApp</option>
                    <option value="PHONE">Phone</option>
                    <option value="WEBSITE">Website</option>
                    <option value="GOOGLE">Google</option>
                    <option value="JUSTDIAL">JustDial</option>
                    <option value="DOCTOR_REFERRAL">Doctor Referral</option>
                    <option value="SOCIAL_MEDIA">Social Media</option>
                  </select>
                </div>

                {referralSource === "DOCTOR_REFERRAL" ? (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Referring Doctor Name *
                    </label>
                    <Input
                      value={referringDoctorName}
                      onChange={(e) => setReferringDoctorName(e.target.value)}
                      placeholder="Mandatory doctor name"
                      className="h-8 text-xs bg-white"
                      required
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Special Requirements
                    </label>
                    <Input
                      value={specialRequirements}
                      onChange={(e) => setSpecialRequirements(e.target.value)}
                      placeholder="Wheelchair, paediatric, interpreter"
                      className="h-8 text-xs bg-white"
                    />
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-0.5">
                <input
                  type="checkbox"
                  checked={communicationConsent}
                  onChange={(e) => setCommunicationConsent(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                <span>
                  <b>Communication Consent (Required):</b> WhatsApp / SMS / Email confirmations &amp; reminders opt-in
                </span>
              </label>
            </div>
          </div>

          {/* Footer */}
          {/* Booking errors render as the rich alert at the top of the scroll body (the form also
              scrolls there on validation failure), so the footer no longer duplicates the message. */}
          {missedSlot && !formData.timeSlot && !loadingSlots && !bookingError && (
            <div
              role="alert"
              className="px-5 py-2 bg-amber-50 border-t border-amber-300 text-amber-900 text-xs font-medium flex items-center gap-2 shrink-0"
            >
              <Clock className="h-3.5 w-3.5 shrink-0" />
              {formatSlot12h(missedSlot)} is not open on this day. Choose another time.
            </div>
          )}
          <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/80 flex items-center justify-between shrink-0">
            <div className="text-xs text-slate-600">
              {visitMode === "CARE_PLAN" ? (
                <span>
                  Therapy Booking:{" "}
                  <span className="font-bold text-slate-900">
                    {therapySessions.length} {therapySessions.length === 1 ? "session" : "sessions"}
                  </span>
                </span>
              ) : (
                <>
                  Consultation Fee:{" "}
                  <span className="font-bold text-slate-900 text-sm">₹{formData.fee}</span>
                </>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOpenChange(false)}
                className="text-xs h-8 cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isSubmitting}
                className="bg-[#2563EB] hover:bg-blue-700 text-xs h-8 font-semibold cursor-pointer gap-1.5 shadow-xs"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Scheduling...</span>
                  </>
                ) : selectedType?.requiresDoctorApproval ? (
                  <>
                    <ShieldAlert className="h-3.5 w-3.5" />
                    <span>Submit for Doctor Approval</span>
                  </>
                ) : visitMode === "CARE_PLAN" ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>
                      Book {therapySessions.length || ""} Therapy{" "}
                      {therapySessions.length === 1 ? "Slot" : "Slots"}
                    </span>
                  </>
                ) : isQuickWalkIn ? (
                  <>
                    <Zap className="h-3.5 w-3.5 fill-white" />
                    <span>Issue Token &amp; Print</span>
                  </>
                ) : (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>Generate Token &amp; Confirm</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
    <TokenSlipPrintModal
      open={tokenPrintAppointment !== null}
      onOpenChange={(v) => {
        if (!v) setTokenPrintAppointment(null);
      }}
      appointment={tokenPrintAppointment}
    />
    <SharedPhonePromptDialog
      open={sharedPhoneDialogOpen}
      onOpenChange={setSharedPhoneDialogOpen}
      phone={formData.phone}
      patients={sharedPhoneCandidates}
      mode="booking"
      onSelectExisting={(candidate) => {
        setSharedPhoneMode("USE_EXISTING");
        setSharedPhoneDialogOpen(false);
        selectSuggestedPatient(candidate as Patient);
      }}
      onRegisterNewWithSamePhone={() => {
        setSharedPhoneMode("REGISTER_NEW");
        setSelectedPatient(null);
        setSharedPhoneDialogOpen(false);
        const typedLower = formData.fullName.trim().toLowerCase();
        const matchesExistingName = sharedPhoneCandidates.some(
          (c) => c.fullName.trim().toLowerCase() === typedLower
        );
        setFormData((prev) => ({
          ...prev,
          uhid: "",
          fullName: matchesExistingName ? "" : prev.fullName,
        }));
      }}
    />
    </>
  );
}
