"use client";

import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { formatCurrencyINR } from "@/utils/formatting";
import { formatSessionLabel } from "@/utils/appointment-time";
import { getAppointmentStatusMeta } from "@/utils/appointment-status";
import type { Appointment, AppointmentStatus } from "@/types/hms";
import {
  Clock,
  Phone,
  Stethoscope,
  Receipt,
  Send,
  CheckCircle2,
  Calendar,
  XCircle,
  ShieldCheck,
  MapPin,
  Printer,
} from "lucide-react";
import { toast } from "sonner";
import { TokenSlipPrintModal } from "@/components/appointments/TokenSlipPrintModal";

interface AppointmentDetailsPopoverProps {
  appointment: Appointment | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStatusTransition?: (aptId: string, status: AppointmentStatus) => void;
  onReschedule?: (aptId: string, date: string, slot: string) => void;
  onApprovalChanged?: () => void;
  onReferToOpd?: (apt: Appointment) => void;
  onViewSeries?: (seriesId: string) => void;
}

export function AppointmentDetailsPopover({
  appointment,
  open,
  onOpenChange,
  onStatusTransition,
  onReschedule,
  onApprovalChanged,
  onReferToOpd,
  onViewSeries,
}: AppointmentDetailsPopoverProps) {
  const [rescheduleMode, setRescheduleMode] = React.useState(false);
  const [newDate, setNewDate] = React.useState("");
  const [newSlot, setNewSlot] = React.useState("10:00");
  const [rescheduleReason, setRescheduleReason] = React.useState("");
  const [isPatientInitiatedReschedule, setIsPatientInitiatedReschedule] = React.useState(false);
  const [rescheduleSlots, setRescheduleSlots] = React.useState<
    Array<{ timeSlot: string; localDisplay: string }>
  >([]);
  const [reviewingApproval, setReviewingApproval] = React.useState(false);

  // Step 9 Pre-Visit Form & Step 13-14 Mandatory Consultation Close Drawer
  const [preVisitMode, setPreVisitMode] = React.useState(false);
  const [preVisitSymptomsDuration, setPreVisitSymptomsDuration] = React.useState("");
  const [preVisitMedications, setPreVisitMedications] = React.useState("");
  const [preVisitOcularHistory, setPreVisitOcularHistory] = React.useState("");
  const [submittingPreVisit, setSubmittingPreVisit] = React.useState(false);

  const [completeMode, setCompleteMode] = React.useState(false);
  const [slipModalOpen, setSlipModalOpen] = React.useState(false);
  const [consultationNotes, setConsultationNotes] = React.useState("");
  const [diagnosisSummary, setDiagnosisSummary] = React.useState("");
  const [treatmentPlan, setTreatmentPlan] = React.useState("");
  const [recommendedFollowUpDate, setRecommendedFollowUpDate] = React.useState("");
  const [autoScheduleFollowUp, setAutoScheduleFollowUp] = React.useState(false);
  const [completingVisit, setCompletingVisit] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => {
      setRescheduleMode(false);
      setPreVisitMode(false);
      setCompleteMode(false);
      setRescheduleReason("");
      setIsPatientInitiatedReschedule(false);
      setPreVisitSymptomsDuration("");
      setPreVisitMedications("");
      setPreVisitOcularHistory("");
      setConsultationNotes("");
      setDiagnosisSummary("");
      setTreatmentPlan("");
      setRecommendedFollowUpDate("");
      setAutoScheduleFollowUp(false);
    }, 0);
    return () => window.clearTimeout(id);
  }, [open, appointment?.id]);

  React.useEffect(() => {
    if (!rescheduleMode || !appointment || !newDate) return;
    const params = new URLSearchParams({
      doctorId: appointment.doctorId,
      date: newDate,
    });
    if (appointment.branchId && /^[0-9a-f-]{36}$/i.test(appointment.branchId)) {
      params.set("branchId", appointment.branchId);
    }
    if (appointment.appointmentTypeId) {
      params.set("appointmentTypeId", appointment.appointmentTypeId);
    }
    fetch(`/api/crm/appointments/slots?${params.toString()}`)
      .then((res) => res.json())
      .then((data) => {
        if (data.success && Array.isArray(data.slots)) {
          setRescheduleSlots(data.slots);
          if (data.slots.length > 0) {
            setNewSlot(data.slots[0].timeSlot);
          }
        }
      })
      .catch(() => setRescheduleSlots([]));
  }, [rescheduleMode, appointment, newDate]);

  if (!appointment) return null;

  const statusMeta = getAppointmentStatusMeta(appointment.status);

  const handleReviewApproval = async (action: "APPROVE" | "REJECT") => {
    try {
      setReviewingApproval(true);
      const res = await fetch(`/api/crm/appointments/${appointment.id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to process approval");
      }
      toast.success(
        action === "APPROVE"
          ? "Appointment approved and confirmed"
          : "Appointment request rejected"
      );
      if (onApprovalChanged) onApprovalChanged();
      onOpenChange(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Approval failed");
    } finally {
      setReviewingApproval(false);
    }
  };

  const handleStatusChange = async (status: AppointmentStatus) => {
    if (onStatusTransition) {
      onStatusTransition(appointment.id, status);
      onOpenChange(false);
      return;
    }

    try {
      const res = await fetch(`/api/crm/appointments/${appointment.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update appointment status");
      }
      if (status === "arrived" && appointment.patientIsFrequentRescheduler) {
        toast.warning(
          `Checked in. Note: Patient has Frequent Reschedule tag (${appointment.patientRescheduleCount90d ?? 3}x in 90d).`
        );
      } else {
        toast.success(`Status updated to ${status.replace(/_/g, " ")}`);
      }
      if (onApprovalChanged) onApprovalChanged();
      onOpenChange(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Status update failed");
    }
  };

  const handleConfirmReschedule = async () => {
    if (!newDate) return;
    try {
      const res = await fetch(`/api/crm/appointments/${appointment.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appointmentDate: newDate,
          timeSlot: newSlot,
          cancellationReason: rescheduleReason.trim() || undefined,
          isPatientInitiated: isPatientInitiatedReschedule,
          requestApprovalIfNeeded: true,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to reschedule appointment");
      }

      if (data.appointment?.isLateCancellation) {
        toast.warning("Reschedule within 2 hours treated as Late Cancellation — slot released to waitlist.");
      } else if (data.appointment?.rescheduleApprovalStatus === "PENDING") {
        toast.info("Therapy/Rehab reschedule queued for treating practitioner approval.");
      } else {
        toast.success("Appointment rescheduled & old slot released to waitlist.");
      }

      if (onReschedule) {
        onReschedule(appointment.id, newDate, newSlot);
      }
      setRescheduleMode(false);
      onOpenChange(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Reschedule failed");
    }
  };

  const handleReviewRescheduleApproval = async (action: "APPROVE" | "REJECT") => {
    try {
      setReviewingApproval(true);
      const res = await fetch(`/api/crm/appointments/${appointment.id}/approve-reschedule`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to process reschedule approval");
      }
      toast.success(
        action === "APPROVE"
          ? "Therapy/Rehab reschedule approved & updated"
          : "Reschedule request rejected"
      );
      if (onApprovalChanged) onApprovalChanged();
      onOpenChange(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Reschedule approval failed");
    } finally {
      setReviewingApproval(false);
    }
  };

  const handleSubmitPreVisitForm = async () => {
    try {
      setSubmittingPreVisit(true);
      const res = await fetch(`/api/crm/appointments/${appointment.id}/pre-visit-form`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symptomsDuration: preVisitSymptomsDuration,
          currentMedications: preVisitMedications,
          ocularHistory: preVisitOcularHistory,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to save pre-visit form");
      }
      toast.success("Pre-visit patient history form submitted");
      setPreVisitMode(false);
      if (onApprovalChanged) onApprovalChanged();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Pre-visit form failed");
    } finally {
      setSubmittingPreVisit(false);
    }
  };

  const handleCompleteConsultation = async () => {
    if (!consultationNotes.trim() && !diagnosisSummary.trim() && !treatmentPlan.trim()) {
      toast.error("Consultation notes, diagnosis, or treatment plan are mandatory before closing.");
      return;
    }
    try {
      setCompletingVisit(true);
      const res = await fetch(`/api/crm/appointments/${appointment.id}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          consultationNotes: consultationNotes.trim() || null,
          diagnosisSummary: diagnosisSummary.trim() || null,
          treatmentPlan: treatmentPlan.trim() || null,
          recommendedFollowUpDate: recommendedFollowUpDate || null,
          autoScheduleFollowUp,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to complete consultation");
      }
      if (onApprovalChanged) onApprovalChanged();
      toast.success(
        data.followUpAppointment
          ? `Visit closed & follow-up pre-scheduled for ${data.followUpAppointment.appointmentDate} (${data.followUpAppointment.timeSlot})`
          : "Visit closed, Thank You WhatsApp queued & 24h survey scheduled."
      );
      setCompleteMode(false);
      onOpenChange(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to complete visit");
    } finally {
      setCompletingVisit(false);
    }
  };

  const handleCancelAppointment = async () => {
    if (onStatusTransition) {
      onStatusTransition(appointment.id, "cancelled");
      onOpenChange(false);
      return;
    }

    try {
      const res = await fetch(`/api/crm/appointments/${appointment.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "cancelled" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to cancel appointment");
      }
      toast.success("Appointment cancelled & freed slot cascaded to waitlist.");
      if (onApprovalChanged) onApprovalChanged();
      onOpenChange(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Cancellation failed");
    }
  };

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto p-4 sm:p-6 print:hidden">
        <DialogHeader>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="font-mono font-bold text-sm bg-blue-100 text-[#2563EB] px-2 py-0.5 rounded">
                Token #{appointment.tokenNumber}
              </span>
              {formatSessionLabel(appointment) && (
                <Badge
                  variant="outline"
                  className="text-[10px] bg-indigo-50 text-indigo-700 border-indigo-200 font-semibold"
                >
                  {formatSessionLabel(appointment)}
                </Badge>
              )}
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusMeta.chip}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dot}`} aria-hidden="true" />
                {statusMeta.label}
              </span>
            </div>
            <span className="text-xs font-semibold text-slate-500">{appointment.appointmentDate}</span>
          </div>
        </DialogHeader>

        {/* Patient & Doctor Details Card */}
        <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3 mt-2 max-h-[60vh] overflow-y-auto">
          {/* Patient Details */}
          <div>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="text-sm font-bold text-slate-900">{appointment.patientName}</div>
              <div className="flex items-center gap-1 flex-wrap">
                {appointment.patientAgeGroup && (
                  <Badge variant="outline" className="text-[10px] bg-white">
                    {appointment.patientAgeGroup}
                  </Badge>
                )}
                {appointment.patientIsFrequentRescheduler && (
                  <Badge className="text-[10px] bg-amber-100 text-amber-900 border-amber-300">
                    Frequent Reschedule ({appointment.patientRescheduleCount90d ?? 3}x / 90d)
                  </Badge>
                )}
              </div>
            </div>
            <div className="text-xs text-slate-500 font-mono mt-0.5 flex items-center gap-2">
              <span>{appointment.patientUhid}</span>
              <span>•</span>
              <span className="flex items-center gap-1">
                <Phone className="h-3 w-3 text-slate-400" />
                {appointment.patientPhone}
              </span>
            </div>
            {appointment.patientSpecialRequirements && (
              <div className="mt-1 text-[11px] text-indigo-800 bg-indigo-50 border border-indigo-200 rounded px-2 py-0.5">
                <b>Special Req:</b> {appointment.patientSpecialRequirements}
              </div>
            )}
          </div>

          {/* 14-Step Lifecycle Status Strip */}
          <div className="border-t border-slate-200/80 pt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
            <Badge
              variant="outline"
              className={
                appointment.confirmationSentAt
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-white text-slate-500"
              }
            >
              {appointment.confirmationSentAt ? "✓ Confirmed (<2m)" : "Confirmation Pending"}
            </Badge>
            {appointment.preVisitFormStatus && appointment.preVisitFormStatus !== "NOT_REQUIRED" && (
              <Badge
                variant="outline"
                className={
                  appointment.preVisitFormStatus === "SUBMITTED"
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : "bg-amber-50 text-amber-800 border-amber-200"
                }
              >
                Pre-Visit Form: {appointment.preVisitFormStatus}
              </Badge>
            )}
            <Badge
              variant="outline"
              className={
                appointment.reminder48hSentAt
                  ? "bg-blue-50 text-blue-700 border-blue-200"
                  : "bg-white text-slate-400"
              }
            >
              48h {appointment.reminder48hSentAt ? "Sent" : "Queued"}
            </Badge>
            <Badge
              variant="outline"
              className={
                appointment.reminder2hSentAt
                  ? "bg-blue-50 text-blue-700 border-blue-200"
                  : "bg-white text-slate-400"
              }
            >
              2h WA {appointment.reminder2hSentAt ? "Sent" : "Queued"}
            </Badge>
            {typeof appointment.checkInWaitMinutes === "number" && (
              <Badge variant="outline" className="bg-white text-slate-700">
                Check-in Wait: {appointment.checkInWaitMinutes}m
              </Badge>
            )}
          </div>

          {appointment.rescheduleApprovalStatus === "PENDING" &&
            appointment.pendingRescheduleJson && (
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs space-y-2">
                <div className="font-bold text-amber-900">
                  Therapy / Rehab Reschedule Pending Practitioner Approval
                </div>
                <div className="text-[11px] text-amber-800">
                  Requested slot: <b>{appointment.pendingRescheduleJson.appointmentDate}</b> at{" "}
                  <b>{appointment.pendingRescheduleJson.timeSlot}</b>
                  {appointment.pendingRescheduleJson.reason
                    ? ` (${appointment.pendingRescheduleJson.reason})`
                    : ""}
                </div>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={reviewingApproval}
                    onClick={() => handleReviewRescheduleApproval("APPROVE")}
                    className="h-7 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    Approve Reschedule
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={reviewingApproval}
                    onClick={() => handleReviewRescheduleApproval("REJECT")}
                    className="h-7 text-[11px] border-rose-200 text-rose-700"
                  >
                    Reject
                  </Button>
                </div>
              </div>
            )}

          {/* Branch & Appointment Type */}
          {(appointment.branchCode || appointment.appointmentTypeName) && (
            <div className="border-t border-slate-200/80 pt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
              {appointment.branchCode && (
                <Badge variant="outline" className="font-mono text-[10px] bg-white gap-1">
                  <MapPin className="h-3 w-3 text-blue-600" />
                  {appointment.branchCode}
                </Badge>
              )}
              {appointment.appointmentTypeName && (
                <Badge variant="outline" className="text-[10px] bg-white">
                  {appointment.appointmentTypeName}
                  {appointment.durationMinutes ? ` (${appointment.durationMinutes}m` : ""}
                  {appointment.bufferMinutes ? ` + ${appointment.bufferMinutes}m buf)` : appointment.durationMinutes ? ")" : ""}
                </Badge>
              )}
            </div>
          )}

          {/* Doctor Details */}
          <div className="border-t border-slate-200/80 pt-2 flex items-center justify-between text-xs">
            <div className="flex items-center gap-1.5 text-slate-700">
              <Stethoscope className="h-4 w-4 text-[#2563EB]" />
              <span className="font-semibold">{appointment.doctorName}</span>
              <span className="text-slate-400">({appointment.department})</span>
            </div>
            <div className="flex items-center gap-1 font-semibold text-slate-800">
              <Clock className="h-3.5 w-3.5 text-slate-400" />
              {appointment.timeSlot}
            </div>
          </div>

          {/* Chief Complaint */}
          {appointment.chiefComplaints && (
            <div className="border-t border-slate-200/80 pt-2 text-xs">
              <span className="font-semibold text-slate-600 block mb-0.5">Chief Complaints:</span>
              <p className="text-slate-700 italic bg-white p-2 rounded border border-slate-200">
                {appointment.chiefComplaints}
              </p>
            </div>
          )}

          {/* Session Note (Therapy / Care Plan sessions) */}
          {appointment.sessionNotes && (
            <div className="border-t border-slate-200/80 pt-2 text-xs">
              <span className="font-semibold text-slate-600 block mb-0.5">Session Note:</span>
              <p className="text-slate-700 italic bg-white p-2 rounded border border-slate-200">
                {appointment.sessionNotes}
              </p>
            </div>
          )}

          {/* Fee & Billing */}
          <div className="border-t border-slate-200/80 pt-2 flex items-center justify-between text-xs">
            <span className="text-slate-500">Consultation Fee</span>
            <span className="font-mono font-bold text-slate-900">
              {formatCurrencyINR(appointment.consultationFee)}
            </span>
          </div>
        </div>

        {/* Reschedule / Pre-Visit Form / Mandatory Complete Drawers */}
        {completeMode ? (
          <div className="p-3 bg-emerald-50/70 rounded-xl border border-emerald-200 space-y-2.5 mt-2 text-xs">
            <div className="font-bold text-emerald-900">
              Step 13 &amp; 14: Mandatory Consultation Notes &amp; Post-Visit Follow-up
            </div>
            <Input
              value={diagnosisSummary}
              onChange={(e) => setDiagnosisSummary(e.target.value)}
              placeholder="Diagnosis summary (e.g. Bilateral Keratoconus / Binocular Convergence Insufficiency)"
              className="h-8 text-xs bg-white"
            />
            <Input
              value={consultationNotes}
              onChange={(e) => setConsultationNotes(e.target.value)}
              placeholder="Consultation notes (mandatory before closing)*"
              className="h-8 text-xs bg-white"
            />
            <Input
              value={treatmentPlan}
              onChange={(e) => setTreatmentPlan(e.target.value)}
              placeholder="Treatment plan / dispense instructions"
              className="h-8 text-xs bg-white"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
              <div>
                <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                  Recommended Follow-Up Date
                </label>
                <Input
                  type="date"
                  value={recommendedFollowUpDate}
                  onChange={(e) => setRecommendedFollowUpDate(e.target.value)}
                  className="h-8 text-xs bg-white"
                />
              </div>
              <label className="flex items-center gap-1.5 text-[11px] text-slate-700 pt-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoScheduleFollowUp}
                  onChange={(e) => setAutoScheduleFollowUp(e.target.checked)}
                  className="h-3.5 w-3.5 rounded"
                />
                <span>Pre-schedule follow-up slot</span>
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setCompleteMode(false)}
                className="h-7 text-xs focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={completingVisit}
                onClick={handleCompleteConsultation}
                className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 text-white focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                {completingVisit ? "Closing..." : "Save Notes & Close Visit"}
              </Button>
            </div>
          </div>
        ) : preVisitMode ? (
          <div className="p-3 bg-indigo-50/70 rounded-xl border border-indigo-200 space-y-2 mt-2 text-xs">
            <div className="font-bold text-indigo-900">
              Step 9: Digital Pre-Visit Patient History Form
            </div>
            <Input
              value={preVisitSymptomsDuration}
              onChange={(e) => setPreVisitSymptomsDuration(e.target.value)}
              placeholder="Duration of symptoms (e.g. 6 months)"
              className="h-8 text-xs bg-white"
            />
            <Input
              value={preVisitMedications}
              onChange={(e) => setPreVisitMedications(e.target.value)}
              placeholder="Current eye drops / systemic medications"
              className="h-8 text-xs bg-white"
            />
            <Input
              value={preVisitOcularHistory}
              onChange={(e) => setPreVisitOcularHistory(e.target.value)}
              placeholder="Previous eye surgery, glasses, or contact lens history"
              className="h-8 text-xs bg-white"
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setPreVisitMode(false)}
                className="h-7 text-xs focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={submittingPreVisit}
                onClick={handleSubmitPreVisitForm}
                className="h-7 text-xs bg-indigo-600 hover:bg-indigo-700 text-white focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                {submittingPreVisit ? "Saving..." : "Submit Pre-Visit History"}
              </Button>
            </div>
          </div>
        ) : rescheduleMode ? (
          <div className="p-3 bg-blue-50/60 rounded-xl border border-blue-200 space-y-3 mt-2">
            <div className="text-xs font-bold text-blue-900">Reschedule Appointment Slot</div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">New Date</label>
                <Input
                  type="date"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  className="h-8 text-xs bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">New Verified Slot</label>
                <select
                  value={newSlot}
                  onChange={(e) => setNewSlot(e.target.value)}
                  aria-label="New verified slot"
                  className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                >
                  {rescheduleSlots.length === 0 ? (
                    <option value={newSlot}>{newSlot} (Check date)</option>
                  ) : (
                    rescheduleSlots.map((s) => (
                      <option key={s.timeSlot} value={s.timeSlot}>
                        {s.localDisplay}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>
            <Input
              value={rescheduleReason}
              onChange={(e) => setRescheduleReason(e.target.value)}
              placeholder="Reschedule reason (logged for 90-day audit)"
              className="h-8 text-xs bg-white"
            />
            <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isPatientInitiatedReschedule}
                onChange={(e) => setIsPatientInitiatedReschedule(e.target.checked)}
                className="h-3.5 w-3.5 rounded"
              />
              <span>Patient-initiated (&lt;2h cutoff triggers late cancellation + waitlist release)</span>
            </label>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setRescheduleMode(false)}
                className="h-7 text-xs focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleConfirmReschedule}
                className="h-7 text-xs bg-[#2563EB] hover:bg-blue-700 focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                Confirm Reschedule
              </Button>
            </div>
          </div>
        ) : (
          /* Operational Action Buttons */
          <div className="space-y-2 pt-2">
            {/* Primary lifecycle action */}
            <div className="grid grid-cols-2 gap-2">
              {appointment.status === "pending_approval" && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    disabled={reviewingApproval}
                    onClick={() => handleReviewApproval("APPROVE")}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs gap-1 focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" /> Approve &amp; Confirm
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={reviewingApproval}
                    onClick={() => handleReviewApproval("REJECT")}
                    className="border-rose-200 text-rose-700 hover:bg-rose-50 text-xs gap-1 focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                  >
                    <XCircle className="h-3.5 w-3.5" /> Reject Request
                  </Button>
                </>
              )}

              {appointment.status === "scheduled" && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => handleStatusChange("arrived")}
                  className="col-span-2 bg-amber-600 hover:bg-amber-700 text-white text-xs focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                >
                  Confirm Arrival
                </Button>
              )}

              {appointment.status === "arrived" && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => handleStatusChange("in_consultation")}
                  className="col-span-2 bg-blue-600 hover:bg-blue-700 text-white text-xs focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                >
                  Call to Doctor Cabin
                </Button>
              )}

              {(appointment.status === "in_consultation" || appointment.status === "arrived") && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setConsultationNotes(appointment.consultationNotes || "");
                    setDiagnosisSummary(appointment.diagnosisSummary || "");
                    setTreatmentPlan(appointment.treatmentPlan || "");
                    setRecommendedFollowUpDate(appointment.recommendedFollowUpDate || "");
                    setCompleteMode(true);
                  }}
                  className="col-span-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs gap-1 focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Complete Visit (Notes)
                </Button>
              )}
            </div>

            {/* Secondary actions */}
            <div className="grid grid-cols-2 gap-2">
              {appointment.preVisitFormStatus &&
                appointment.preVisitFormStatus !== "NOT_REQUIRED" &&
                appointment.preVisitFormStatus !== "SUBMITTED" && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setPreVisitMode(true)}
                    className="text-xs border-indigo-200 text-indigo-700 hover:bg-indigo-50 focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                  >
                    Fill Pre-Visit Form
                  </Button>
                )}

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setNewDate(appointment.appointmentDate);
                  setNewSlot(appointment.timeSlot);
                  setRescheduleMode(true);
                }}
                className="text-xs gap-1 focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                <Calendar className="h-3.5 w-3.5 text-slate-500" /> Reschedule
              </Button>

              {onViewSeries && appointment.seriesId && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onViewSeries(appointment.seriesId!)}
                  className="text-xs gap-1 border-indigo-200 text-indigo-700 hover:bg-indigo-50 focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                >
                  <Calendar className="h-3.5 w-3.5" /> View Therapy Plan
                </Button>
              )}

              {onReferToOpd &&
                appointment.status !== "pending_approval" &&
                appointment.status !== "cancelled" &&
                appointment.status !== "no_show" && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onReferToOpd(appointment)}
                    className="text-xs gap-1 border-indigo-200 text-indigo-700 hover:bg-indigo-50 focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                  >
                    <Stethoscope className="h-3.5 w-3.5" /> Refer to OPD
                  </Button>
                )}

              <a
                href={`/billing?patientId=${appointment.patientId}`}
                className="inline-flex items-center justify-center rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 h-8 gap-1.5 focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                <Receipt className="h-3.5 w-3.5 text-slate-500" /> Create Bill
              </a>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSlipModalOpen(true)}
                className="h-8 text-xs font-medium border-blue-200 bg-blue-50/70 text-blue-700 hover:bg-blue-100 gap-1.5 cursor-pointer focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                <Printer className="h-3.5 w-3.5" /> Confirmation Slip
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={async () => {
                  try {
                    const res = await fetch("/api/crm/whatsapp/outbox", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        action: "send_appointment_update",
                        appointmentId: appointment.id,
                      }),
                    });
                    const json = await res.json().catch(() => ({}));
                    if (!res.ok || !json.success) {
                      throw new Error(json.error || "Failed to send WhatsApp notification");
                    }
                    toast.success(`WhatsApp notification sent to ${appointment.patientName}`);
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Failed to send WhatsApp notification");
                  }
                }}
                className="h-8 text-xs font-medium border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 gap-1.5 cursor-pointer focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                <Send className="h-3.5 w-3.5" /> Send WhatsApp
              </Button>
            </div>

            {appointment.status !== "cancelled" && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleCancelAppointment}
                className="w-full text-rose-600 hover:text-rose-700 hover:bg-rose-50 text-xs gap-1 focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                <XCircle className="h-3.5 w-3.5" /> Cancel Appointment
              </Button>
            )}
          </div>
        )}

        <DialogFooter className="pt-2">
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <TokenSlipPrintModal
      open={slipModalOpen}
      onOpenChange={setSlipModalOpen}
      appointment={appointment}
    />
    </>
  );
}
