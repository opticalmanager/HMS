"use client";

import React, { useMemo, useState } from "react";
import {
  CalendarClock,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Clock,
  Building2,
  Power,
  X,
  Pencil,
  Check,
  ShieldAlert,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { invalidateSwrCache } from "@/lib/client-swr";

export interface DoctorScheduleItem {
  id: string;
  doctorId: string;
  branchId: string | null;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  slotDurationMins: number;
  isActive: boolean;
}

export interface ScheduleBranchOption {
  id: string;
  name: string;
  code: string;
}

const DAYS = [
  { value: 1, short: "Mon", full: "Monday" },
  { value: 2, short: "Tue", full: "Tuesday" },
  { value: 3, short: "Wed", full: "Wednesday" },
  { value: 4, short: "Thu", full: "Thursday" },
  { value: 5, short: "Fri", full: "Friday" },
  { value: 6, short: "Sat", full: "Saturday" },
  { value: 0, short: "Sun", full: "Sunday" },
];

const SLOT_DURATIONS = [5, 10, 15, 20, 30, 45, 60];

interface ScheduleConflictItem {
  appointmentId: string;
  patientName: string;
  appointmentDate: string;
  timeSlot: string;
  reasonCode: string;
  reason: string;
}

function previewTimeSlots(startTime: string, endTime: string, durationMins: number): string[] {
  if (!startTime || !endTime || durationMins <= 0 || startTime >= endTime) return [];
  const [sh, sm] = startTime.split(":").map(Number);
  const [eh, em] = endTime.split(":").map(Number);
  const start = sh * 60 + sm;
  const end = eh * 60 + em;
  const out: string[] = [];
  for (let cur = start; cur + durationMins <= end && out.length < 48; cur += durationMins) {
    const h = Math.floor(cur / 60);
    const m = cur % 60;
    out.push(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
  }
  return out;
}

function invalidateScheduleCaches() {
  invalidateSwrCache("appts:");
  invalidateSwrCache("doctors:");
  invalidateSwrCache("doctor:");
  invalidateSwrCache("slots:");
  invalidateSwrCache("staff:");
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("hms-doctor-schedule-updated"));
  }
}

interface DoctorWeeklyScheduleEditorProps {
  doctorId: string;
  schedules: DoctorScheduleItem[];
  branches: ScheduleBranchOption[];
  defaultBranchId?: string | null;
  canManage?: boolean;
  onSchedulesChanged: () => Promise<void> | void;
}

export function DoctorWeeklyScheduleEditor({
  doctorId,
  schedules,
  branches,
  defaultBranchId,
  canManage = true,
  onSchedulesChanged,
}: DoctorWeeklyScheduleEditorProps) {
  const initialBranchId = defaultBranchId || branches[0]?.id || "";
  const initialBranchSched =
    schedules.find((s) => s.isActive && (!initialBranchId || s.branchId === initialBranchId || s.branchId === null)) ||
    schedules.find((s) => s.isActive) ||
    schedules[0];
  const initialDuration = initialBranchSched?.slotDurationMins || 15;
  const initialStart = initialBranchSched?.startTime.slice(0, 5) || "09:30";
  const initialEnd = initialBranchSched?.endTime.slice(0, 5) || "19:00";

  const [selectedDays, setSelectedDays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [branchId, setBranchId] = useState<string>(initialBranchId);
  const [startTime, setStartTime] = useState(initialStart);
  const [endTime, setEndTime] = useState(initialEnd);
  const [slotDurationMinsState, setSlotDurationMins] = useState<number>(initialDuration);
  const [replaceExisting, setReplaceExisting] = useState<boolean>(true);
  const [durationTouched, setDurationTouched] = useState<boolean>(false);

  const [saving, setSaving] = useState(false);
  const [updatingAllDuration, setUpdatingAllDuration] = useState(false);
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [editingShiftId, setEditingShiftId] = useState<string | null>(null);
  const [editShiftStart, setEditShiftStart] = useState("09:30");
  const [editShiftEnd, setEditShiftEnd] = useState("13:30");
  const [editShiftDuration, setEditShiftDuration] = useState<number>(15);

  const [pendingAction, setPendingAction] = useState<"BULK_UPSERT" | "UPDATE_DURATION" | null>(null);
  const [conflicts, setConflicts] = useState<ScheduleConflictItem[]>([]);

  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const syncedScheduleDuration = useMemo(
    () =>
      schedules.find(
        (s) => s.isActive && (!branchId || s.branchId === branchId || s.branchId === null)
      )?.slotDurationMins ||
      schedules.find((s) => s.isActive)?.slotDurationMins ||
      schedules[0]?.slotDurationMins ||
      null,
    [schedules, branchId]
  );

  const slotDurationMins = durationTouched
    ? slotDurationMinsState
    : syncedScheduleDuration ?? slotDurationMinsState;

  const branchMap = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);

  const draftPreviewSlots = useMemo(
    () => previewTimeSlots(startTime, endTime, slotDurationMins),
    [startTime, endTime, slotDurationMins]
  );

  const toggleDay = (d: number) => {
    setSelectedDays((prev) =>
      prev.includes(d) ? prev.filter((v) => v !== d) : [...prev, d]
    );
  };

  const executeBulkUpsert = async (confirmBookingConflicts = false) => {
    if (!canManage) return;
    setError(null);
    setFeedback(null);

    if (selectedDays.length === 0) {
      setError("Select at least one day of the week.");
      return;
    }
    if (startTime >= endTime) {
      setError("Start time must be earlier than end time.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/crm/schedules/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "BULK_UPSERT",
          doctorId,
          branchId: branchId || null,
          daysOfWeek: selectedDays,
          startTime,
          endTime,
          slotDurationMins,
          isActive: true,
          replaceExisting,
          confirmBookingConflicts,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to save weekly schedule");
      }

      if (data.requiresConfirmation) {
        setPendingAction("BULK_UPSERT");
        setConflicts(data.conflicts || []);
        return;
      }

      setPendingAction(null);
      setConflicts([]);
      setDurationTouched(false);
      invalidateScheduleCaches();
      await onSchedulesChanged();
      setFeedback(
        `Saved ${data.schedules?.length || selectedDays.length} weekly shift(s) (${startTime}–${endTime}, ${slotDurationMins}m slots). Synced across all future dates, Available Slots & Appointment Booking.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save weekly schedule");
    } finally {
      setSaving(false);
    }
  };

  const handleAddShifts = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeBulkUpsert(false);
  };

  const handleApplyDurationToAll = async (confirmBookingConflicts = false) => {
    if (!canManage || schedules.length === 0) return;
    setError(null);
    setFeedback(null);
    setUpdatingAllDuration(true);
    try {
      const res = await fetch("/api/crm/schedules/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_DURATION",
          doctorId,
          branchId: branchId || null,
          slotDurationMins,
          confirmBookingConflicts,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update slot duration");
      }

      if (data.requiresConfirmation) {
        setPendingAction("UPDATE_DURATION");
        setConflicts(data.conflicts || []);
        return;
      }

      setPendingAction(null);
      setConflicts([]);
      setDurationTouched(false);
      invalidateScheduleCaches();
      await onSchedulesChanged();
      setFeedback(
        `Updated slot duration to ${slotDurationMins} min across ${data.schedules?.length || 0} shift(s) and all future calendar dates. Available Slots & Booking updated.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update slot duration");
    } finally {
      setUpdatingAllDuration(false);
    }
  };

  const handleSaveInlineShift = async (sch: DoctorScheduleItem) => {
    if (!canManage) return;
    if (editShiftStart >= editShiftEnd) {
      setError("Shift start time must be earlier than end time.");
      return;
    }
    setMutatingId(sch.id);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/crm/schedules", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: sch.id,
          startTime: editShiftStart,
          endTime: editShiftEnd,
          slotDurationMins: editShiftDuration,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Could not update shift");
      }
      setEditingShiftId(null);
      invalidateScheduleCaches();
      await onSchedulesChanged();
      setFeedback(`Updated shift to ${editShiftStart}–${editShiftEnd} (${editShiftDuration}m slots).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update shift");
    } finally {
      setMutatingId(null);
    }
  };

  const handleToggleActive = async (sch: DoctorScheduleItem) => {
    if (!canManage) return;
    setMutatingId(sch.id);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/crm/schedules", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: sch.id,
          isActive: !sch.isActive,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not update shift status");
      }
      invalidateScheduleCaches();
      await onSchedulesChanged();
      setFeedback(
        `Shift ${sch.isActive ? "paused" : "activated"} — slots updated across all channels.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update shift");
    } finally {
      setMutatingId(null);
    }
  };

  const handleDeleteShift = async (sch: DoctorScheduleItem) => {
    if (!canManage) return;
    setMutatingId(sch.id);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/crm/schedules?id=${sch.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not delete shift");
      }
      invalidateScheduleCaches();
      await onSchedulesChanged();
      setFeedback("Weekly shift removed — slots updated immediately.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete shift");
    } finally {
      setMutatingId(null);
    }
  };

  const schedulesByDay = useMemo(() => {
    const map = new Map<number, DoctorScheduleItem[]>();
    for (const d of DAYS) map.set(d.value, []);
    for (const s of schedules) {
      const list = map.get(s.dayOfWeek) || [];
      list.push(s);
      map.set(s.dayOfWeek, list);
    }
    return map;
  }, [schedules]);

  return (
    <div className="space-y-4">
      {feedback && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{feedback}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {error && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {pendingAction && conflicts.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">
                  {conflicts.length} Upcoming Booked Appointment(s) Affected
                </div>
                <p className="text-[11px] text-amber-800 mt-0.5">
                  Existing bookings are never deleted and remain protected against double-booking.
                  Review them below before applying:
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setPendingAction(null);
                setConflicts([]);
              }}
              className="text-amber-700 hover:text-amber-900"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <ul className="max-h-28 overflow-y-auto space-y-1 rounded-lg border border-amber-200 bg-white/80 p-2 text-[11px]">
            {conflicts.map((c) => (
              <li key={c.appointmentId} className="text-slate-700">
                • {c.reason}
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setPendingAction(null);
                setConflicts([]);
              }}
              className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100/60"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || updatingAllDuration}
              onClick={() => {
                if (pendingAction === "UPDATE_DURATION") {
                  void handleApplyDurationToAll(true);
                } else {
                  void executeBulkUpsert(true);
                }
              }}
              className="rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              Apply Anyway (Keep Bookings Protected)
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* LEFT: Add Recurring Weekly Shifts + Live Slot Preview */}
        {canManage && (
          <form
            onSubmit={handleAddShifts}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4 lg:col-span-5"
          >
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Plus className="h-4 w-4 text-blue-600" />
                Add Weekly Consultation Slots
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Choose the days, hours, and slot duration to show for this doctor during
                appointment booking &amp; Hermes Agent queries.
              </p>
            </div>

            {/* Day selector pills */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-[11px] font-semibold text-slate-600">
                  Days of Week
                </label>
                <div className="flex items-center gap-2 text-[10px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setSelectedDays([1, 2, 3, 4, 5, 6])}
                    className="text-blue-600 hover:underline"
                  >
                    Mon–Sat
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedDays([1, 2, 3, 4, 5])}
                    className="text-blue-600 hover:underline"
                  >
                    Mon–Fri
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedDays([])}
                    className="text-slate-500 hover:underline"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {DAYS.map((day) => {
                  const active = selectedDays.includes(day.value);
                  return (
                    <button
                      key={day.value}
                      type="button"
                      onClick={() => toggleDay(day.value)}
                      className={cn(
                        "rounded-lg border py-1.5 text-center text-[11px] font-bold transition",
                        active
                          ? "border-blue-600 bg-blue-600 text-white"
                          : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                      )}
                    >
                      {day.short}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Branch */}
            {branches.length > 0 && (
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Clinic Centre / Branch
                </label>
                <select
                  value={branchId}
                  onChange={(e) => {
                    const nextBranch = e.target.value;
                    setBranchId(nextBranch);
                    const match =
                      schedules.find(
                        (s) => s.isActive && (!nextBranch || s.branchId === nextBranch || s.branchId === null)
                      ) || schedules.find((s) => !nextBranch || s.branchId === nextBranch);
                    if (match) {
                      setStartTime(match.startTime.slice(0, 5));
                      setEndTime(match.endTime.slice(0, 5));
                      if (!durationTouched) {
                        setSlotDurationMins(match.slotDurationMins || 15);
                      }
                    } else {
                      setStartTime("09:30");
                      setEndTime("19:00");
                    }
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
                >
                  <option value="">All Branches (Clinic-wide)</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Start / End / Duration */}
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Start Time
                </label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  End Time
                </label>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Slot Length
                </label>
                <select
                  value={slotDurationMins}
                  onChange={(e) => {
                    setDurationTouched(true);
                    setSlotDurationMins(Number(e.target.value));
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                >
                  {SLOT_DURATIONS.map((mins) => (
                    <option key={mins} value={mins}>
                      {mins} min
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Quick Shift Presets */}
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: "Morning 09:30–13:30", s: "09:30", e: "13:30" },
                { label: "Afternoon 14:30–18:30", s: "14:30", e: "18:30" },
                { label: "Full Day 09:30–19:00", s: "09:30", e: "19:00" },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setStartTime(p.s);
                    setEndTime(p.e);
                  }}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100"
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Live Slot Preview */}
            <div className="rounded-lg border border-blue-100 bg-blue-50/50 p-3">
              <p className="flex items-center justify-between text-[11px] font-semibold text-blue-900">
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-blue-600" />
                  Generated Time Slots Preview
                </span>
                <span className="tabular-nums text-blue-700">
                  {draftPreviewSlots.length} slots / day
                </span>
              </p>
              {draftPreviewSlots.length === 0 ? (
                <p className="mt-1.5 text-[11px] text-slate-500">
                  Adjust start/end time to preview generated slots.
                </p>
              ) : (
                <div className="mt-2 flex max-h-28 flex-wrap gap-1 overflow-y-auto">
                  {draftPreviewSlots.map((slot) => (
                    <span
                      key={slot}
                      className="rounded border border-blue-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-blue-800 tabular-nums"
                    >
                      {slot}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <label className="flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={replaceExisting}
                onChange={(e) => setReplaceExisting(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Replace existing shifts on selected days (prevents duplicate 15m/30m slots)</span>
            </label>

            <div className="flex flex-col gap-2">
              <button
                type="submit"
                disabled={saving || updatingAllDuration || selectedDays.length === 0}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                {saving
                  ? "Saving Shifts..."
                  : replaceExisting
                    ? `Save & Replace Shifts for ${selectedDays.length} Day(s)`
                    : `Add Shifts for ${selectedDays.length} Day(s)`}
              </button>

              {schedules.length > 0 && (
                <button
                  type="button"
                  disabled={saving || updatingAllDuration}
                  onClick={() => void handleApplyDurationToAll(false)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 py-2 text-xs font-semibold text-blue-700 transition hover:bg-blue-100/80 disabled:opacity-50 cursor-pointer"
                >
                  <Clock className="h-3.5 w-3.5" />
                  {updatingAllDuration
                    ? "Updating Slot Length..."
                    : `Update All Existing Shifts to ${slotDurationMins} min`}
                </button>
              )}
            </div>
          </form>
        )}

        {/* RIGHT: Current Weekly Schedule Table Grouped by Day */}
        <div
          className={cn(
            "rounded-xl border border-slate-200 bg-white p-5 shadow-2xs",
            canManage ? "lg:col-span-7" : "lg:col-span-12"
          )}
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <CalendarClock className="h-4 w-4 text-blue-600" />
                Configured Weekly Shifts ({schedules.length})
              </h2>
              <p className="text-[11px] text-slate-500">
                Active shifts define the exact time slots shown in Appointment Booking and
                Hermes WhatsApp Agent.
              </p>
            </div>
          </div>

          <div className="mt-3.5 space-y-2.5">
            {DAYS.map((day) => {
              const dayShifts = schedulesByDay.get(day.value) || [];
              return (
                <div
                  key={day.value}
                  className="rounded-lg border border-slate-200/80 bg-slate-50/40 p-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">{day.full}</span>
                    <span className="text-[10px] font-semibold text-slate-500 tabular-nums">
                      {dayShifts.length === 0
                        ? "No custom shift (branch default)"
                        : `${dayShifts.filter((s) => s.isActive).length} active shift(s)`}
                    </span>
                  </div>

                  {dayShifts.length > 0 && (
                    <div className="mt-2 space-y-1.5">
                      {dayShifts.map((sch) => {
                        const br = sch.branchId ? branchMap.get(sch.branchId) : null;
                        const generatedCount = previewTimeSlots(
                          sch.startTime.slice(0, 5),
                          sch.endTime.slice(0, 5),
                          sch.slotDurationMins || 15
                        ).length;
                        const busy = mutatingId === sch.id;
                        const isEditingThis = editingShiftId === sch.id;

                        return (
                          <div
                            key={sch.id}
                            className={cn(
                              "flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs",
                              sch.isActive
                                ? "border-slate-200 bg-white"
                                : "border-slate-200/70 bg-slate-100/70 opacity-65"
                            )}
                          >
                            {isEditingThis ? (
                              <div className="flex flex-wrap items-center gap-2 w-full justify-between">
                                <div className="flex flex-wrap items-center gap-2">
                                  <input
                                    type="time"
                                    value={editShiftStart}
                                    onChange={(e) => setEditShiftStart(e.target.value)}
                                    className="rounded border border-slate-200 px-2 py-1 text-xs"
                                  />
                                  <span className="text-slate-400">–</span>
                                  <input
                                    type="time"
                                    value={editShiftEnd}
                                    onChange={(e) => setEditShiftEnd(e.target.value)}
                                    className="rounded border border-slate-200 px-2 py-1 text-xs"
                                  />
                                  <select
                                    value={editShiftDuration}
                                    onChange={(e) => setEditShiftDuration(Number(e.target.value))}
                                    className="rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                                  >
                                    {SLOT_DURATIONS.map((m) => (
                                      <option key={m} value={m}>
                                        {m} min
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleSaveInlineShift(sch)}
                                    className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                                  >
                                    <Check className="h-3 w-3" />
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setEditingShiftId(null)}
                                    className="inline-flex items-center rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-50"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <>
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-bold text-slate-900 tabular-nums">
                                    {sch.startTime.slice(0, 5)} – {sch.endTime.slice(0, 5)}
                                  </span>
                                  <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 tabular-nums">
                                    {sch.slotDurationMins || 15}m ({generatedCount} slots)
                                  </span>
                                  <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                    <Building2 className="h-2.5 w-2.5" />
                                    {br ? br.code : "All Branches"}
                                  </span>
                                  {!sch.isActive && (
                                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                      Paused
                                    </span>
                                  )}
                                </div>

                                {canManage && (
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => {
                                        setEditingShiftId(sch.id);
                                        setEditShiftStart(sch.startTime.slice(0, 5));
                                        setEditShiftEnd(sch.endTime.slice(0, 5));
                                        setEditShiftDuration(sch.slotDurationMins || 15);
                                      }}
                                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                      title="Edit shift hours or slot length"
                                    >
                                      <Pencil className="h-3 w-3" />
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => handleToggleActive(sch)}
                                      className={cn(
                                        "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-semibold transition disabled:opacity-50",
                                        sch.isActive
                                          ? "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                                          : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                      )}
                                    >
                                      <Power className="h-3 w-3" />
                                      {sch.isActive ? "Pause" : "Activate"}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => handleDeleteShift(sch)}
                                      className="inline-flex items-center rounded-md border border-rose-200 bg-white p-1 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                                      title="Delete shift"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
