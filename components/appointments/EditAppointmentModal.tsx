"use client";

import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { DateInputDDMMYYYY } from "@/components/ui/date-input-ddmmyyyy";
import { getLocalDateStr, formatSlot12h } from "@/utils/appointment-time";
import { invalidateSwrCache } from "@/lib/client-swr";
import type { Appointment, AppointmentPriority } from "@/types/hms";
import { CalendarClock, Loader2, Save, Send, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { StaffMentionInput, type StaffMentionOption } from "@/components/notifications/StaffMentionInput";
import { dispatchStaffMentions } from "@/lib/notifications/dispatch-client";

interface EditAppointmentModalProps {
  appointment: Appointment | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: (updated: Appointment) => void;
  /** The new date and time that Eva heard. They are not saved until Save is pressed. */
  prefill?: { appointmentDate?: string; timeSlot?: string };
}

interface SlotOption {
  timeSlot: string;
  localDisplay: string;
  slotStart?: string;
  slotEnd?: string;
}

export function EditAppointmentModal({
  appointment,
  open,
  onOpenChange,
  onSaved,
  prefill,
}: EditAppointmentModalProps) {
  const [fullName, setFullName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [appointmentDate, setAppointmentDate] = React.useState("");
  const [timeSlot, setTimeSlot] = React.useState("");
  const [priority, setPriority] = React.useState<AppointmentPriority>("normal");
  const [chiefComplaints, setChiefComplaints] = React.useState("");
  const [mentionedStaff, setMentionedStaff] = React.useState<StaffMentionOption[]>([]);
  const [slots, setSlots] = React.useState<SlotOption[]>([]);
  const [loadingSlots, setLoadingSlots] = React.useState(false);
  const [isSaving, setIsSaving] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const syncedKey = appointment ? `${appointment.id}:${open}` : "";
  const [prevKey, setPrevKey] = React.useState("");
  if (syncedKey !== prevKey) {
    setPrevKey(syncedKey);
    if (appointment && open) {
      setFullName(appointment.patientName || "");
      setPhone(appointment.patientPhone || "");
      setAppointmentDate(
        prefill?.appointmentDate || appointment.appointmentDate || getLocalDateStr()
      );
      setTimeSlot(prefill?.timeSlot || appointment.timeSlot || "10:00");
      setPriority(appointment.priority || "normal");
      setChiefComplaints(appointment.chiefComplaints || "");
      setMentionedStaff([]);
      setErrorMsg(null);
    }
  }

  React.useEffect(() => {
    if (!open || !appointment?.doctorId || !appointmentDate) return;
    let active = true;
    const params = new URLSearchParams({
      doctorId: appointment.doctorId,
      date: appointmentDate,
    });
    if (appointment.branchId) {
      params.set("branchId", appointment.branchId);
    }

    void Promise.resolve().then(() => {
      if (active) setLoadingSlots(true);
    });

    fetch(`/api/crm/appointments/slots?${params.toString()}`)
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (data?.success && Array.isArray(data.slots)) {
          setSlots(data.slots);
        } else {
          setSlots([]);
        }
      })
      .catch(() => {
        if (active) setSlots([]);
      })
      .finally(() => {
        if (active) setLoadingSlots(false);
      });

    return () => {
      active = false;
    };
  }, [open, appointment?.doctorId, appointment?.branchId, appointmentDate]);

  const isOwnTime =
    timeSlot === appointment?.timeSlot && appointmentDate === appointment?.appointmentDate;
  const slotOptions = React.useMemo(() => {
    const hasCurrent = slots.some((s) => s.timeSlot === timeSlot);
    if (hasCurrent || !timeSlot) return slots;
    return [
      { timeSlot, localDisplay: `${formatSlot12h(timeSlot)} (${isOwnTime ? "Current" : "not open"})` },
      ...slots,
    ];
  }, [slots, timeSlot, isOwnTime]);

  if (!appointment) return null;

  const isUuid = (val?: string | null) =>
    Boolean(
      val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)
    );

  const handleSave = async (sendWhatsAppAfter: boolean) => {
    setErrorMsg(null);
    const trimmedName = fullName.trim();
    const cleanPhone = phone.replace(/\D/g, "");
    if (trimmedName.length < 2) {
      setErrorMsg("Patient name must be at least 2 characters.");
      return;
    }
    if (cleanPhone.length < 10) {
      setErrorMsg("Please enter a valid 10-digit mobile number.");
      return;
    }
    if (!appointmentDate || !timeSlot) {
      setErrorMsg("Please select both date and time slot.");
      return;
    }

    setIsSaving(true);
    try {
      const patientChanged =
        trimmedName !== (appointment.patientName || "").trim() ||
        cleanPhone !== (appointment.patientPhone || "").replace(/\D/g, "");

      if (patientChanged && isUuid(appointment.patientId)) {
        const patRes = await fetch(`/api/crm/patients/${appointment.patientId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fullName: trimmedName,
            phone: cleanPhone,
          }),
        });
        const patData = await patRes.json().catch(() => ({}));
        if (!patRes.ok || !patData.success) {
          throw new Error(patData.error || "Failed to update patient details");
        }
      }

      const chosenSlotObj = slots.find((s) => s.timeSlot === timeSlot);
      const apptBody: Record<string, unknown> = {
        priority,
        chiefComplaints: chiefComplaints.trim(),
      };
      if (
        appointmentDate !== appointment.appointmentDate ||
        timeSlot !== appointment.timeSlot
      ) {
        apptBody.appointmentDate = appointmentDate;
        apptBody.timeSlot = timeSlot;
        if (chosenSlotObj?.slotStart) apptBody.slotStart = chosenSlotObj.slotStart;
        if (chosenSlotObj?.slotEnd) apptBody.slotEnd = chosenSlotObj.slotEnd;
      }

      const apptRes = await fetch(`/api/crm/appointments/${appointment.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(apptBody),
      });
      const apptData = await apptRes.json().catch(() => ({}));
      if (!apptRes.ok || !apptData.success) {
        throw new Error(apptData.error || "Failed to update appointment");
      }

      const updatedAppointment: Appointment = {
        ...appointment,
        patientName: trimmedName,
        patientPhone: cleanPhone,
        appointmentDate,
        timeSlot,
        priority,
        chiefComplaints: chiefComplaints.trim() || undefined,
        ...(apptData.appointment?.status ? { status: apptData.appointment.status } : {}),
        ...(apptData.appointment?.rescheduleCount !== undefined
          ? { rescheduleCount: apptData.appointment.rescheduleCount }
          : {}),
      };

      invalidateSwrCache("appts:list:");
      invalidateSwrCache("opd:appts:");
      invalidateSwrCache("dashboard:appts:");
      invalidateSwrCache("staff:directory:");
      invalidateSwrCache("opd:patients:");
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("hms-appointments-updated"));
      }

      onSaved?.(updatedAppointment);

      if (mentionedStaff.length > 0) {
        try {
          const { sentCount } = await dispatchStaffMentions({
            recipientUserIds: mentionedStaff.map((s) => s.userId),
            message:
              chiefComplaints.trim() ||
              `Tagged you on ${trimmedName}'s appointment`,
            sourcePage: "Appointments",
            sourcePath: `/appointments?date=${appointmentDate}`,
            patientId: isUuid(appointment.patientId) ? appointment.patientId : null,
            patientName: trimmedName,
            patientUhid: appointment.patientUhid ?? null,
            patientPhone: cleanPhone,
            appointmentId: isUuid(appointment.id) ? appointment.id : null,
            branchId: appointment.branchId ?? null,
            metadataJson: {
              doctorName: appointment.doctorName ?? null,
              department: appointment.department ?? null,
              tokenNumber: appointment.tokenNumber ?? null,
              appointmentDate,
              timeSlot: formatSlot12h(timeSlot),
            },
          });
          if (sentCount > 0) {
            toast.success(`Notified ${sentCount} tagged staff member${sentCount > 1 ? "s" : ""}`);
          }
        } catch {
          // Non-fatal: appointment already saved
        }
      }

      if (sendWhatsAppAfter) {
        const waRes = await fetch("/api/crm/whatsapp/outbox", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "send_appointment_update",
            appointmentId: appointment.id,
          }),
        });
        const waData = await waRes.json().catch(() => ({}));
        if (waRes.ok && waData.delivered) {
          toast.success(`Saved & WhatsApp update sent to ${trimmedName}`);
        } else {
          toast.warning(
            waData.error || "Appointment saved, but WhatsApp alert could not be delivered immediately."
          );
        }
      } else {
        toast.success("Appointment & patient details updated");
      }

      onOpenChange(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save changes";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg p-6">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-blue-50 text-blue-600">
              <CalendarClock className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold text-slate-900">
                Edit Appointment &amp; Patient Details
              </DialogTitle>
              <p className="text-xs text-slate-500">
                Token #{appointment.tokenNumber} · {appointment.doctorName || "Doctor"}
              </p>
            </div>
          </div>
        </DialogHeader>

        {errorMsg && (
          <div className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="space-y-3 py-1 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Patient Name *
              </label>
              <Input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="h-8 text-xs"
                placeholder="Patient full name"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Mobile Number *
              </label>
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="h-8 text-xs font-mono"
                placeholder="10-digit mobile"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Appointment Date (dd/mm/yyyy) *
              </label>
              <DateInputDDMMYYYY
                value={appointmentDate}
                onChange={(iso) => setAppointmentDate(iso)}
                className="h-8 text-xs"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Time Slot * {loadingSlots && <span className="text-slate-400 font-normal">(Loading...)</span>}
              </label>
              <select
                value={timeSlot}
                onChange={(e) => setTimeSlot(e.target.value)}
                className="w-full h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-800"
              >
                {slotOptions.map((s) => (
                  <option key={s.timeSlot} value={s.timeSlot}>
                    {s.localDisplay}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as AppointmentPriority)}
                className="w-full h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-800"
              >
                <option value="normal">Normal Routine</option>
                <option value="urgent">Urgent Priority</option>
                <option value="emergency">Emergency</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Chief Complaints / Notes <span className="font-normal text-slate-400">(type @ to tag staff)</span>
              </label>
              <StaffMentionInput
                value={chiefComplaints}
                onChange={(val, mentions) => {
                  setChiefComplaints(val);
                  setMentionedStaff(mentions);
                }}
                placeholder="Reason for visit or @staff handoff note..."
              />
            </div>
          </div>
        </div>

        <DialogFooter className="pt-3 border-t border-slate-200 gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={isSaving}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleSave(false)}
            disabled={isSaving}
            className="text-xs gap-1.5"
          >
            {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            <span>Save Changes</span>
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => void handleSave(true)}
            disabled={isSaving}
            className="bg-emerald-600 hover:bg-emerald-700 text-xs gap-1.5"
          >
            {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            <span>Save &amp; Send WhatsApp</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
