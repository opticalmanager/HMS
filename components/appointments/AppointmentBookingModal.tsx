"use client";

import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { handleEnterNavigation } from "@/utils/form-navigation";
import { clinicalStore, useClinicalStore } from "@/services/clinical-store";
import { AppointmentService } from "@/services/appointment.service";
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

interface AppointmentBookingModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onBookSuccess?: (appointment: Appointment) => void;
  isQuickWalkIn?: boolean;
  initialPatient?: Patient | null;
  initialDate?: string;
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
  preRegMode: string;
  requiresReferral: boolean;
  requiresExistingPatient: boolean;
  allowExistingOrReferral: boolean;
  requiresDoctorApproval: boolean;
}

interface DoctorOption {
  id: string;
  fullName: string;
  roleTitle?: string | null;
  specialty: string;
  consultationFee: string;
  minAdvanceNoticeHours: number;
  branchAssignments?: Array<{
    branchId: string;
    assignmentMode: string;
    minNoticeHours: number;
  }>;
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

export function AppointmentBookingModal({
  open,
  onOpenChange,
  onBookSuccess,
  isQuickWalkIn = false,
  initialPatient = null,
  initialDate,
}: AppointmentBookingModalProps) {
  const store = useClinicalStore();

  const [branches, setBranches] = React.useState<BranchOption[]>([]);
  const [selectedBranchId, setSelectedBranchId] = React.useState<string>("");

  const [appointmentTypes, setAppointmentTypes] = React.useState<AppointmentTypeOption[]>([]);
  const [selectedTypeId, setSelectedTypeId] = React.useState<string>("");

  const [realDoctors, setRealDoctors] = React.useState<DoctorOption[]>([]);
  const [loadingDoctors, setLoadingDoctors] = React.useState(false);

  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [bookingError, setBookingError] = React.useState<string | null>(null);
  const [errorSuggestions, setErrorSuggestions] = React.useState<LiveSlot[]>([]);
  const [errorAltBranches, setErrorAltBranches] = React.useState<
    SlotRecommendation["alternateBranches"]
  >([]);

  // Live dynamic slot availability state (zero fake fallback slots)
  const [liveSlots, setLiveSlots] = React.useState<LiveSlot[]>([]);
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
  const [enableDurationOverride, setEnableDurationOverride] = React.useState(false);
  const [overrideDurationMins, setOverrideDurationMins] = React.useState<number>(60);
  const [overrideReason, setOverrideReason] = React.useState("");

  const [formData, setFormData] = React.useState({
    fullName: initialPatient?.fullName || "",
    phone: initialPatient?.phone || "",
    uhid: initialPatient?.uhid || "",
    doctorId: "",
    doctorName: "",
    department: "",
    appointmentDate: initialDate || new Date().toISOString().split("T")[0],
    timeSlot: "",
    selectedSlotStart: "",
    selectedSlotEnd: "",
    priority: "normal" as "normal" | "urgent" | "emergency",
    chiefComplaints: "",
    fee: 500,
  });

  // 1. Fetch active clinic branches when modal opens
  React.useEffect(() => {
    if (!open) return;
    let active = true;
    const run = async () => {
      try {
        setBookingError(null);
        setErrorSuggestions([]);
        setErrorAltBranches([]);
        if (initialPatient) {
          setSelectedPatient(initialPatient);
          setFormData((prev) => ({
            ...prev,
            fullName: initialPatient.fullName,
            phone: initialPatient.phone,
            uhid: initialPatient.uhid,
            appointmentDate: initialDate || prev.appointmentDate,
          }));
        } else if (initialDate) {
          setFormData((prev) => ({
            ...prev,
            appointmentDate: initialDate,
          }));
        }

        const res = await fetch("/api/crm/branches?activeOnly=true");
        const data = await res.json();
        if (!active) return;
        if (data.success && Array.isArray(data.branches) && data.branches.length > 0) {
          setBranches(data.branches);
          setSelectedBranchId((prev) => {
            if (prev && data.branches.some((b: BranchOption) => b.id === prev)) return prev;
            const primary =
              data.branches.find((b: BranchOption) => b.isPrimary) || data.branches[0];
            return primary.id;
          });
        }
      } catch {
        // ignore
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [open, initialPatient, initialDate]);

  // 2. Fetch appointment types filtered by branch
  React.useEffect(() => {
    if (!open) return;
    let active = true;
    const run = async () => {
      try {
        const qs = selectedBranchId
          ? `?activeOnly=true&branchId=${selectedBranchId}`
          : `?activeOnly=true`;
        const res = await fetch(`/api/crm/appointment-types${qs}`);
        const data = await res.json();
        if (!active) return;
        if (data.success && Array.isArray(data.appointmentTypes)) {
          const list: AppointmentTypeOption[] = data.appointmentTypes;
          setAppointmentTypes(list);
          if (list.length > 0) {
            setSelectedTypeId((prev) => {
              if (prev && list.some((t) => t.id === prev)) return prev;
              if (isQuickWalkIn) {
                const walkin = list.find((t) => t.code === "WALK_IN");
                if (walkin) return walkin.id;
              }
              return list[0].id;
            });
          } else {
            setSelectedTypeId("");
          }
        }
      } catch {
        // ignore
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [open, selectedBranchId, isQuickWalkIn]);

  const selectedBranch = React.useMemo(
    () => branches.find((b) => b.id === selectedBranchId) || null,
    [branches, selectedBranchId]
  );

  const selectedType = React.useMemo(
    () => appointmentTypes.find((t) => t.id === selectedTypeId) || null,
    [appointmentTypes, selectedTypeId]
  );

  // 3. Fetch eligible practitioners for selected branch + appointment type
  React.useEffect(() => {
    if (!open) return;
    let active = true;
    const run = async () => {
      setLoadingDoctors(true);
      try {
        const params = new URLSearchParams({ includeAssignments: "true" });
        if (selectedBranchId) params.set("branchId", selectedBranchId);
        if (selectedTypeId) params.set("appointmentTypeId", selectedTypeId);

        const res = await fetch(`/api/crm/doctors?${params.toString()}`);
        const data = await res.json();
        if (!active) return;
        if (data.success && Array.isArray(data.doctors)) {
          const mapped: DoctorOption[] = data.doctors;
          setRealDoctors(mapped);
          if (mapped.length === 0) {
            setFormData((prev) => ({ ...prev, doctorId: "", doctorName: "", department: "" }));
          } else {
            setFormData((prev) => {
              const stillValid = mapped.find((d) => d.id === prev.doctorId);
              if (stillValid) return prev;
              const preferred = selectedType?.preferredDoctorId
                ? mapped.find((d) => d.id === selectedType.preferredDoctorId)
                : undefined;
              const chosen = preferred || mapped[0];
              return {
                ...prev,
                doctorId: chosen.id,
                doctorName: chosen.fullName,
                department: selectedType?.name || chosen.specialty || "Optometry",
                fee: chosen.consultationFee ? parseFloat(chosen.consultationFee) : 500,
              };
            });
          }
        } else {
          setRealDoctors([]);
        }
      } catch {
        if (active) setRealDoctors([]);
      } finally {
        if (active) setLoadingDoctors(false);
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [open, selectedBranchId, selectedTypeId, selectedType]);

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
        fee: d.consultationFee ? parseFloat(d.consultationFee) : 500,
        assignmentMode: assign?.assignmentMode || "PRIMARY",
        minNoticeHours: Math.max(d.minAdvanceNoticeHours || 0, assign?.minNoticeHours || 0),
      };
    });
  }, [realDoctors, selectedBranchId]);

  // 4. Query verified available slots from Phase 2 scheduling engine
  React.useEffect(() => {
    if (!open) return;
    let active = true;
    const run = async () => {
      if (!formData.doctorId || !formData.appointmentDate) {
        setLiveSlots([]);
        setUnavailableReason(null);
        setRecommendations(null);
        return;
      }

      const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        formData.doctorId
      );
      if (!isUUID) return;

      const params = new URLSearchParams({
        doctorId: formData.doctorId,
        date: formData.appointmentDate,
        includeAlternatives: "true",
      });
      if (selectedBranchId) params.set("branchId", selectedBranchId);
      if (selectedTypeId) params.set("appointmentTypeId", selectedTypeId);
      if (enableDurationOverride && overrideDurationMins >= 5) {
        params.set("durationOverrideMinutes", String(overrideDurationMins));
      }

      setLoadingSlots(true);
      try {
        const res = await fetch(`/api/crm/appointments/slots?${params.toString()}`);
        const data = await res.json();
        if (!active) return;
        if (data.success && Array.isArray(data.slots)) {
          setLiveSlots(data.slots);
          setUnavailableReason(data.unavailableReason || null);
          setRecommendations(data.recommendations || null);
          if (data.slots.length > 0) {
            setFormData((prev) => {
              const exists = data.slots.find(
                (s: LiveSlot) =>
                  s.timeSlot === prev.timeSlot || s.localDisplay === prev.timeSlot
              );
              const pick = exists || data.slots[0];
              return {
                ...prev,
                timeSlot: pick.timeSlot,
                selectedSlotStart: pick.slotStart,
                selectedSlotEnd: pick.slotEnd,
              };
            });
          } else {
            setFormData((prev) => ({
              ...prev,
              timeSlot: "",
              selectedSlotStart: "",
              selectedSlotEnd: "",
            }));
          }
        }
      } catch {
        if (active) {
          setLiveSlots([]);
          setUnavailableReason("Could not verify live slots.");
        }
      } finally {
        if (active) setLoadingSlots(false);
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [
    open,
    formData.doctorId,
    formData.appointmentDate,
    selectedBranchId,
    selectedTypeId,
    enableDurationOverride,
    overrideDurationMins,
  ]);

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
    const list = [...dbPatientSuggestions];
    const seenPhones = new Set(list.map((p) => p.phone?.replace(/\D/g, "")));
    const clean = searchPatient.toLowerCase();
    store.patients.forEach((p) => {
      const ph = p.phone.replace(/\D/g, "");
      if (
        !seenPhones.has(ph) &&
        (p.fullName.toLowerCase().includes(clean) ||
          p.phone.includes(clean) ||
          p.uhid.toLowerCase().includes(clean))
      ) {
        list.push(p);
        seenPhones.add(ph);
      }
    });
    return list.slice(0, 8);
  }, [dbPatientSuggestions, searchPatient, store.patients]);

  const selectSuggestedPatient = (p: any) => {
    setSelectedPatient(p);
    setFormData((prev) => ({
      ...prev,
      fullName: p.fullName,
      phone: p.phone,
      uhid: p.uhid,
    }));
    setSearchPatient("");
  };

  React.useEffect(() => {
    const clean = formData.phone.replace(/\D/g, "");
    if (clean.length === 10 && !selectedPatient) {
      fetch(`/api/crm/patients?query=${clean}`)
        .then((res) => res.json())
        .then((data) => {
          if (data.success && data.patients && data.patients.length > 0) {
            const match = data.patients.find((p: any) =>
              p.phone?.replace(/\D/g, "").endsWith(clean)
            );
            if (match) {
              setSelectedPatient(match);
              setFormData((prev) => ({
                ...prev,
                fullName: prev.fullName || match.fullName,
                uhid: match.uhid,
              }));
            }
          }
        })
        .catch(() => {});
    }
  }, [formData.phone, selectedPatient]);

  const handleDoctorChange = (docId: string) => {
    const doc = doctors.find((d) => d.id === docId);
    if (doc) {
      setFormData((prev) => ({
        ...prev,
        doctorId: doc.id,
        doctorName: doc.name,
        department: selectedType?.name || doc.dept,
        fee: doc.fee,
      }));
    }
  };

  const applyRecommendedDateSlot = (date: string, doctorId: string, slot: LiveSlot) => {
    setBookingError(null);
    setErrorSuggestions([]);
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
    if (!formData.fullName || !formData.phone) return;

    const cleanPhone = formData.phone.replace(/\D/g, "");
    if (cleanPhone.length < 10) {
      setBookingError("Please enter a valid 10-digit mobile number.");
      return;
    }
    if (!formData.timeSlot) {
      setBookingError("Please select an available verified slot before booking.");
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
        const patRes = await fetch("/api/crm/patients", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fullName: formData.fullName.trim(),
            phone: cleanPhone,
            gender: "other",
          }),
        });
        const patData = await patRes.json().catch(() => ({}));
        if (!patRes.ok) {
          throw new Error(patData.error || "Failed to register patient in clinic database.");
        }
        patientId = patData.patient?.id;
        uhid = patData.patient?.uhid;
      }

      const selectedDoc = doctors.find((d) => d.id === formData.doctorId) || doctors[0];
      const isDocUUID =
        selectedDoc?.id &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(selectedDoc.id);

      if (!isDocUUID) {
        throw new Error("Please select an eligible practitioner for this branch & appointment type.");
      }

      const apptRes = await fetch("/api/crm/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientId,
          doctorId: selectedDoc.id,
          branchId: selectedBranchId || null,
          appointmentTypeId: selectedTypeId || null,
          ...(enableDurationOverride
            ? {
                durationMinutes: overrideDurationMins,
                durationOverrideReason:
                  overrideReason.trim() || "Supervisor extended slot duration",
              }
            : selectedType
            ? { durationMinutes: selectedType.durationMinutes }
            : {}),
          hasReferral,
          department: selectedType?.name || selectedDoc.dept,
          appointmentDate: formData.appointmentDate,
          timeSlot: formData.timeSlot,
          ...(formData.selectedSlotStart ? { slotStart: formData.selectedSlotStart } : {}),
          ...(formData.selectedSlotEnd ? { slotEnd: formData.selectedSlotEnd } : {}),
          priority: isQuickWalkIn ? "urgent" : formData.priority,
          chiefComplaints: formData.chiefComplaints || undefined,
          consultationFee: String(formData.fee || selectedDoc.fee || 500),
          source: "WEB",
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

      const realAppointment = apptData.appointment;

      const record = AppointmentService.createAppointmentRecord(
        {
          organizationId: realAppointment.organizationId,
          branchId: selectedBranchId || "br-main-001",
          patientId: patientId!,
          patientName: formData.fullName,
          patientPhone: cleanPhone,
          patientUhid: uhid || "UHID-GEN",
          doctorId: selectedDoc.id,
          doctorName: selectedDoc.name,
          department: selectedType?.name || selectedDoc.dept,
          appointmentDate: formData.appointmentDate,
          timeSlot: formData.timeSlot,
          priority: isQuickWalkIn ? "urgent" : formData.priority,
          chiefComplaints: formData.chiefComplaints,
          consultationFee: formData.fee,
        },
        realAppointment.tokenNumber || store.appointments.length + 100
      );
      record.id = realAppointment.id;
      record.status = realAppointment.status;
      record.branchName = selectedBranch?.name;
      record.branchCode = selectedBranch?.branchCode;
      record.appointmentTypeName = selectedType?.name;
      record.approvalStatus = realAppointment.approvalStatus;

      if (isQuickWalkIn && realAppointment.status === "scheduled") {
        record.status = "arrived";
        record.isPaid = true;
      }

      clinicalStore.addAppointment(record);
      if (onBookSuccess) onBookSuccess(record);
      onOpenChange(false);
    } catch (err: any) {
      let friendlyMsg = err.message || "Failed to schedule appointment.";
      if (
        friendlyMsg.includes("insert into") ||
        friendlyMsg.includes("values (")
      ) {
        friendlyMsg = "A database conflict occurred while saving. Please pick another slot.";
      }
      setBookingError(friendlyMsg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[92vh] flex flex-col p-0 overflow-hidden sm:rounded-2xl shadow-2xl border-slate-200">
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
                Branch &rarr; Appointment Type &rarr; Eligible Practitioner &rarr; Verified Live Slots
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
            title="Close dialog (Esc)"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          onKeyDown={(e) => handleEnterNavigation(e)}
          className="flex-1 flex flex-col min-h-0 overflow-hidden"
        >
          <div className="overflow-y-auto px-5 py-4 space-y-4 flex-1">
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

            {/* Step 1 & Step 2: Branch & Appointment Type */}
            {branches.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <label className="text-xs font-semibold text-slate-700 flex items-center gap-1 mb-1">
                    <MapPin className="h-3.5 w-3.5 text-blue-600" />
                    <span>1. Clinic Branch</span>
                  </label>
                  <select
                    value={selectedBranchId}
                    onChange={(e) => setSelectedBranchId(e.target.value)}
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
                    <CalendarClock className="h-3.5 w-3.5 text-indigo-600" />
                    <span>2. Appointment Type</span>
                  </label>
                  <select
                    value={selectedTypeId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedTypeId(nextId);
                      const nextType = appointmentTypes.find((t) => t.id === nextId);
                      if (nextType) {
                        setOverrideDurationMins(
                          nextType.durationMaxMinutes || nextType.durationMinutes || 30
                        );
                        setEnableDurationOverride(false);
                        setOverrideReason("");
                      }
                    }}
                    className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-800"
                  >
                    {appointmentTypes.length === 0 ? (
                      <option value="">Standard Consultation (30m)</option>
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

                {selectedType && (
                  <div className="sm:col-span-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                    <Badge variant="outline" className="bg-white font-mono">
                      Occupancy:{" "}
                      {enableDurationOverride
                        ? overrideDurationMins
                        : selectedType.durationMinutes}
                      m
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
                Search Registered Patient (UHID / Phone / Name)
              </label>
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  value={searchPatient}
                  onChange={(e) => setSearchPatient(e.target.value)}
                  placeholder="Type name, phone (e.g. 81789...) or UHID..."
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
              <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <UserCheck className="h-4 w-4 text-[#2563EB] shrink-0" />
                  <span className="font-semibold text-blue-900">
                    Linked Patient: {selectedPatient.fullName}{" "}
                    <span className="font-mono text-blue-700">({selectedPatient.uhid})</span>
                  </span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSelectedPatient(null);
                    setFormData((prev) => ({ ...prev, fullName: "", phone: "", uhid: "" }));
                  }}
                  className="h-6 text-[10px] text-blue-700 hover:text-blue-900 hover:bg-blue-100 cursor-pointer"
                >
                  Change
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

            {/* Step 3: Eligible Practitioner Selection */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-slate-700">
                  3. Select Eligible Practitioner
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
                    const isSelected = formData.doctorId === doc.id;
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

            {/* Appointment Date, Priority & Optional Duration Override */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Appointment Date
                </label>
                <Input
                  type="date"
                  value={formData.appointmentDate}
                  onChange={(e) => setFormData({ ...formData, appointmentDate: e.target.value })}
                  className="text-xs h-9"
                  min={new Date().toISOString().split("T")[0]}
                />
              </div>
              <div>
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

            {/* Optional Supervisor Duration Override */}
            {selectedType && (
              <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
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
                    onChange={(e) => setEnableDurationOverride(e.target.checked)}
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
              </div>
            )}

            {/* Step 4: Live Verified Slots (Zero Unsafe Fallbacks) */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-blue-600" />
                  <span>4. Verified Available Time Slots</span>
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

              {liveSlots.length > 0 ? (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {liveSlots.map((slot) => {
                    const isSelected = formData.timeSlot === slot.timeSlot;
                    return (
                      <button
                        key={slot.slotStart}
                        type="button"
                        onClick={() =>
                          setFormData({
                            ...formData,
                            timeSlot: slot.timeSlot,
                            selectedSlotStart: slot.slotStart,
                            selectedSlotEnd: slot.slotEnd,
                          })
                        }
                        className={`py-2 px-2 rounded-lg text-xs font-mono font-medium transition-all cursor-pointer ${
                          isSelected
                            ? "bg-[#2563EB] text-white shadow-xs font-bold ring-2 ring-blue-300"
                            : "bg-white border border-slate-200 text-slate-700 hover:border-blue-400 hover:bg-blue-50/30"
                        }`}
                      >
                        {slot.localDisplay}
                      </button>
                    );
                  })}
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
                      <span className="text-[11px] font-semibold text-slate-600 block mb-1">
                        Alternate Branch Availability ({formData.appointmentDate}):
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
                </div>
              )}
            </div>

            {/* Chief Complaints */}
            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                Chief Complaints &amp; Visit Notes
              </label>
              <Input
                value={formData.chiefComplaints}
                onChange={(e) => setFormData({ ...formData, chiefComplaints: e.target.value })}
                placeholder="e.g. Blurred distance vision, prism follow-up, scleral lens fit"
                className="text-xs h-9"
              />
            </div>
          </div>

          {/* Footer */}
          <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/80 flex items-center justify-between shrink-0">
            <div className="text-xs text-slate-600">
              Consultation Fee:{" "}
              <span className="font-bold text-slate-900 text-sm">₹{formData.fee}</span>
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
                disabled={isSubmitting || !formData.timeSlot || doctors.length === 0}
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
  );
}
