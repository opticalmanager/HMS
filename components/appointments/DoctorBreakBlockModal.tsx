"use client";

import * as React from "react";
import { AlertCircle, Clock, Coffee, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BREAK_REASONS, describeBreak, type DoctorBreak } from "@/lib/doctor-breaks";
import { invalidateSwrCache } from "@/lib/client-swr";
import { cn } from "@/lib/utils";

interface DoctorBreakBlockModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedDate: string;
  doctors: Array<{ id: string; name: string; dept: string }>;
  /** Breaks of the month on screen. */
  breaks: DoctorBreak[];
  /** Null when the page shows all branches. The break then counts at every branch. */
  branchId: string | null;
  onChanged: () => void | Promise<void>;
  /** What Eva heard. Whatever is left out stays empty and is asked for. */
  seed?: {
    doctorId?: string;
    startDate?: string;
    endDate?: string;
    startTime?: string;
    endTime?: string;
    isFullDay?: boolean;
    reason?: string;
  };
}

interface BookedAppointment {
  appointmentId: string;
  patientName: string;
  appointmentDate: string;
  timeSlot: string;
}

const LABEL = "mb-1 block text-xs font-semibold text-slate-700";
const FIELD =
  "h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-[13px] text-slate-800";

async function send(url: string, method: "POST" | "DELETE", body?: object) {
  try {
    const res = await fetch(url, {
      method,
      ...(body
        ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
        : {}),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      conflicts?: BookedAppointment[];
      created?: number;
    };
    return { ...data, ok: res.ok, error: res.ok ? undefined : data.error || "It was not saved." };
  } catch {
    return { ok: false, error: "No connection. Check the internet and try again." };
  }
}

export function DoctorBreakBlockModal({
  open,
  onOpenChange,
  selectedDate,
  doctors,
  breaks,
  branchId,
  onChanged,
  seed,
}: DoctorBreakBlockModalProps) {
  const [doctorId, setDoctorId] = React.useState("all");
  const [startDate, setStartDate] = React.useState(selectedDate);
  const [endDate, setEndDate] = React.useState(selectedDate);
  const [isFullDay, setIsFullDay] = React.useState(false);
  const [startTime, setStartTime] = React.useState("13:00");
  const [endTime, setEndTime] = React.useState("14:00");
  const [reason, setReason] = React.useState<string>(BREAK_REASONS[0]);
  const [notes, setNotes] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  /** Appointments already booked in this time, waiting for the person's decision. */
  const [booked, setBooked] = React.useState<BookedAppointment[] | null>(null);
  const [notifyPatients, setNotifyPatients] = React.useState(false);

  React.useEffect(() => {
    if (!open || !selectedDate) return;
    const timer = window.setTimeout(() => {
      setStartDate(selectedDate);
      setEndDate(selectedDate);
      setBooked(null);
      setProblem(null);
      if (!seed) return;
      const spokenReason = seed.reason?.trim() ?? "";
      const listed = BREAK_REASONS.find((r) =>
        spokenReason.toLowerCase().includes(r.toLowerCase().split(" ")[0])
      );
      setDoctorId(seed.doctorId ?? "");
      setStartDate(seed.startDate ?? "");
      setEndDate(seed.endDate ?? seed.startDate ?? "");
      setIsFullDay(seed.isFullDay === true);
      setStartTime(seed.startTime ?? "");
      setEndTime(seed.endTime ?? "");
      setReason(listed ?? "Other");
      const isOnlyListed = listed?.toLowerCase() === spokenReason.toLowerCase();
      setNotes(isOnlyListed ? "" : spokenReason.slice(0, 200));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open, selectedDate, seed]);
  const missing = (value: string) => seed && !value && "border-amber-400 bg-amber-50";

  /** A change to the form makes the answer about booked appointments out of date. */
  const edit = (change: () => void) => {
    change();
    setBooked(null);
    setProblem(null);
  };

  const afterChange = async () => {
    invalidateSwrCache("slots:");
    invalidateSwrCache("appts:");
    window.dispatchEvent(new CustomEvent("hms-doctor-schedule-updated"));
    await onChanged();
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const body = {
      doctorIds: doctorId === "all" ? doctors.map((d) => d.id) : [doctorId],
      branchId,
      startDate,
      endDate: endDate || startDate,
      startTime: isFullDay ? null : startTime,
      endTime: isFullDay ? null : endTime,
      reason: notes.trim() ? `${reason}: ${notes.trim()}` : reason,
      notifyPatients: booked !== null && notifyPatients,
    };
    setBusy(true);
    setProblem(null);
    if (booked === null) {
      const check = await send("/api/crm/schedules/breaks", "POST", { ...body, dryRun: true });
      if (!check.ok || check.conflicts?.length) {
        setBusy(false);
        if (check.ok) setBooked(check.conflicts ?? []);
        else setProblem(check.error ?? null);
        return;
      }
    }
    const saved = await send("/api/crm/schedules/breaks", "POST", { ...body, dryRun: false });
    if (saved.ok) await afterChange();
    setBusy(false);
    if (!saved.ok) {
      setProblem(saved.error ?? null);
      return;
    }
    setBooked(null);
    toast.success(
      saved.created ? "Time blocked. It can no longer be booked." : "This time was already blocked."
    );
    onOpenChange(false);
  };

  const handleRemove = async (id: string) => {
    setBusy(true);
    setProblem(null);
    const removed = await send(
      `/api/crm/schedules/blocks?id=${encodeURIComponent(id)}`,
      "DELETE"
    );
    if (removed.ok) await afterChange();
    else setProblem(removed.error ?? null);
    setBusy(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-amber-50 p-2 text-amber-700">
              <Coffee className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold text-slate-900">
                Break &amp; Schedule Blocking
              </DialogTitle>
              <p className="text-xs text-slate-500">
                Blocked time cannot be booked by staff, on WhatsApp or by phone.{" "}
                {branchId ? "Counts at the branch chosen at the top of the page." : "Counts at every branch."}
              </p>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSave} className="space-y-3.5 pt-2">
          <label className="block">
            <span className={LABEL}>Doctor</span>
            <select
              value={doctorId}
              onChange={(e) => edit(() => setDoctorId(e.target.value))}
              required
              className={cn(FIELD, missing(doctorId))}
            >
              {!doctorId && <option value="">Choose a doctor</option>}
              <option value="all">All doctors</option>
              {doctors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.dept})
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label>
              <span className={LABEL}>First day</span>
              <Input
                type="date"
                required
                value={startDate}
                onChange={(e) =>
                  edit(() => {
                    setStartDate(e.target.value);
                    if (endDate < e.target.value) setEndDate(e.target.value);
                  })
                }
                className={cn("h-9 text-[13px]", missing(startDate))}
              />
            </label>
            <label>
              <span className={LABEL}>Last day</span>
              <Input
                type="date"
                required
                min={startDate}
                value={endDate}
                onChange={(e) => edit(() => setEndDate(e.target.value))}
                className={cn("h-9 text-[13px]", missing(endDate))}
              />
            </label>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={isFullDay}
              onChange={(e) => edit(() => setIsFullDay(e.target.checked))}
              className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            Whole day (leave or conference)
          </label>

          {!isFullDay && (
            <div className="grid grid-cols-2 gap-3">
              <label>
                <span className={LABEL}>From</span>
                <Input
                  type="time"
                  required
                  step={300}
                  value={startTime}
                  onChange={(e) => edit(() => setStartTime(e.target.value))}
                  className={cn("h-9 text-[13px]", missing(startTime))}
                />
              </label>
              <label>
                <span className={LABEL}>Until</span>
                <Input
                  type="time"
                  required
                  step={300}
                  value={endTime}
                  onChange={(e) => edit(() => setEndTime(e.target.value))}
                  className={cn("h-9 text-[13px]", missing(endTime))}
                />
              </label>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label>
              <span className={LABEL}>Reason</span>
              <select
                value={reason}
                onChange={(e) => edit(() => setReason(e.target.value))}
                className={FIELD}
              >
                {BREAK_REASONS.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
            <label>
              <span className={LABEL}>Notes</span>
              <Input
                value={notes}
                maxLength={200}
                onChange={(e) => edit(() => setNotes(e.target.value))}
                className="h-9 text-[13px]"
              />
            </label>
          </div>

          {booked && booked.length > 0 && (
            <div role="alert" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
              <p className="font-semibold">
                {booked.length === 1
                  ? "1 appointment is already booked in this time. It stays booked."
                  : `${booked.length} appointments are already booked in this time. They stay booked.`}
              </p>
              <ul className="mt-1 max-h-28 space-y-0.5 overflow-y-auto">
                {booked.map((a) => (
                  <li key={a.appointmentId}>
                    {a.patientName}, {a.appointmentDate} at {a.timeSlot}
                  </li>
                ))}
              </ul>
              <label className="mt-2 flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={notifyPatients}
                  onChange={(e) => setNotifyPatients(e.target.checked)}
                  className="h-4 w-4 rounded border-amber-300"
                />
                Send these patients a WhatsApp message to choose another time
              </label>
            </div>
          )}

          {problem && (
            <p role="alert" className="flex items-start gap-1.5 text-xs font-medium text-rose-700">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {problem}
            </p>
          )}

          <DialogFooter className="pt-1">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={busy || doctors.length === 0}
              className="gap-1.5 bg-blue-600 text-xs text-white hover:bg-blue-700"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {booked ? "Block anyway" : "Block time"}
            </Button>
          </DialogFooter>
        </form>

        <div className="mt-4 border-t border-slate-200 pt-3">
          <h3 className="mb-2 text-xs font-bold text-slate-900">
            Blocked this month ({breaks.length})
          </h3>
          {breaks.length === 0 ? (
            <p className="text-xs text-slate-500">No breaks or leave this month.</p>
          ) : (
            <ul className="max-h-48 divide-y divide-slate-100 overflow-y-auto pr-1">
              {breaks.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-900">
                      {b.doctorName} <span className="font-normal text-slate-600">{b.reason}</span>
                    </p>
                    <p className="text-[11px] text-slate-500">
                      <Clock className="mr-1 inline h-3 w-3" />
                      {describeBreak(b)}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => handleRemove(b.id)}
                    aria-label={`Remove the break of ${b.doctorName}, ${describeBreak(b)}`}
                    className="h-8 w-8 shrink-0 p-0 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
