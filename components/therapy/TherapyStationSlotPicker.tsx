"use client";

import * as React from "react";
import { Clock, Loader2, Plus, Trash2, Calendar, CalendarRange, CheckCircle2, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { formatTime12h, timeToMinutes } from "@/lib/validations/therapy-slots";
import { cn } from "@/lib/utils";
import type { TherapyDayMatrix } from "@/services/domain/therapy-slot-service";

export interface SelectedTherapySession {
  id: string;
  appointmentDate: string;
  timeSlot: string;
  endTime: string;
  stationNumber: number | null; // always null — auto-assigned server-side
}

interface TherapyStationSlotPickerProps {
  branchId: string;
  patientId?: string;
  selectedDate: string;
  onDateChange: (date: string) => void;
  sessions: SelectedTherapySession[];
  onChangeSessions: (sessions: SelectedTherapySession[]) => void;
  followUpDate: string;
  onFollowUpDateChange: (date: string) => void;
  remarks: string;
  onRemarksChange: (val: string) => void;
  isWalkIn?: boolean;
}

type RecurrenceMode = "DAILY" | "WEEKDAYS" | "ALTERNATE" | "WEEKLY";

function getClinicNowIst(): { todayStr: string; nowMinutes: number } {
  const now = new Date();
  const todayStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value || 0);
  const minute = Number(parts.find((p) => p.type === "minute")?.value || 0);
  return { todayStr, nowMinutes: hour * 60 + minute };
}

function isTherapySlotAvailable(
  dateStr: string,
  slot: { startTime: string; endTime?: string; openCount: number },
  clinicNow: { todayStr: string; nowMinutes: number },
  allowOngoing = false
): boolean {
  if (slot.openCount <= 0) return false;
  if (!dateStr) return false;
  if (dateStr < clinicNow.todayStr) return false;
  if (dateStr === clinicNow.todayStr) {
    if (allowOngoing && slot.endTime) {
      return timeToMinutes(slot.endTime) > clinicNow.nowMinutes;
    }
    return timeToMinutes(slot.startTime) > clinicNow.nowMinutes;
  }
  return true;
}

function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days));
  return dt.toISOString().slice(0, 10);
}

function buildDateRange(from: string, to: string, mode: RecurrenceMode): string[] {
  if (!from || !to || from > to) return from ? [from] : [];
  const dates: string[] = [];
  let cur = from;
  let step = 0;
  while (cur <= to && dates.length < 30) {
    const [y, m, d] = cur.split("-").map(Number);
    const dow = new Date(Date.UTC(y, (m || 1) - 1, (d || 1))).getUTCDay();
    if (mode === "DAILY") {
      dates.push(cur);
      cur = addDays(cur, 1);
    } else if (mode === "WEEKDAYS") {
      if (dow !== 0) dates.push(cur);
      cur = addDays(cur, 1);
    } else if (mode === "ALTERNATE") {
      if (step % 2 === 0) dates.push(cur);
      cur = addDays(cur, 1);
      step++;
    } else {
      dates.push(cur);
      cur = addDays(cur, 7);
    }
  }
  return dates;
}

export function TherapyStationSlotPicker({
  branchId,
  patientId,
  selectedDate,
  onDateChange,
  sessions,
  onChangeSessions,
  followUpDate,
  onFollowUpDateChange,
  remarks,
  onRemarksChange,
  isWalkIn = false,
}: TherapyStationSlotPickerProps) {
  const [bookingSpan, setBookingSpan] = React.useState<"single" | "multi">("single");
  const [toDate, setToDate] = React.useState<string>(() => addDays(selectedDate, 6));
  const [recurrence, setRecurrence] = React.useState<RecurrenceMode>("DAILY");
  const [defaultTimeSlot, setDefaultTimeSlot] = React.useState<string>("");
  const [matricesByDate, setMatricesByDate] = React.useState<Record<string, TherapyDayMatrix>>({});
  const [loading, setLoading] = React.useState(false);

  const clinicNow = getClinicNowIst();

  const loadMatrix = React.useCallback(
    async (dateStr: string): Promise<TherapyDayMatrix | null> => {
      if (!branchId || !dateStr) return null;
      try {
        const res = await fetch(
          `/api/crm/therapy-slots/grid?branchId=${encodeURIComponent(branchId)}&date=${encodeURIComponent(dateStr)}`,
          { cache: "no-store" }
        );
        const d = await res.json().catch(() => ({}));
        return d?.success && d.matrix ? (d.matrix as TherapyDayMatrix) : null;
      } catch {
        return null;
      }
    },
    [branchId]
  );

  // Load start date's live therapy slots (always needed for timing dropdown & single-day pills)
  React.useEffect(() => {
    if (!branchId || !selectedDate) return;
    let active = true;
    const t = window.setTimeout(async () => {
      setLoading(true);
      const m = await loadMatrix(selectedDate);
      if (!active) return;
      if (m) {
        const nowCheck = getClinicNowIst();
        setMatricesByDate((prev) => ({ ...prev, [selectedDate]: m }));
        const availableForStart = m.slots.filter((s) =>
          isTherapySlotAvailable(selectedDate, s, nowCheck, isWalkIn)
        );
        setDefaultTimeSlot((prev) => {
          if (prev && availableForStart.some((s) => s.startTime === prev)) return prev;
          return availableForStart[0]?.startTime || "";
        });
      }
      setLoading(false);
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(t);
    };
  }, [branchId, selectedDate, loadMatrix, isWalkIn]);

  const startMatrix = matricesByDate[selectedDate] || null;

  // Slots where this patient is already actively booked on the selected date
  const patientBookedSlotsOn = React.useCallback(
    (dateStr: string): Set<string> => {
      const set = new Set<string>();
      if (!patientId) return set;
      const mat = matricesByDate[dateStr];
      if (!mat) return set;
      for (const s of mat.slots) {
        for (const c of s.cells) {
          if (c.booking && c.booking.patientId === patientId && c.booking.status !== "cancelled") {
            set.add(s.startTime);
          }
        }
      }
      for (const u of mat.unalignedBookings) {
        if (u.patientId === patientId && u.status !== "cancelled") {
          set.add(u.timeSlot);
        }
      }
      return set;
    },
    [patientId, matricesByDate]
  );

  const patientBookedStartSlots = React.useMemo(
    () => patientBookedSlotsOn(selectedDate),
    [patientBookedSlotsOn, selectedDate]
  );

  const availableStartSlots = React.useMemo(() => {
    if (!startMatrix || !startMatrix.isDayActive) return [];
    const nowCheck = getClinicNowIst();
    return startMatrix.slots.filter((slot) =>
      isTherapySlotAvailable(selectedDate, slot, nowCheck, isWalkIn)
    );
  }, [startMatrix, selectedDate, isWalkIn]);

  const toggleSingleDaySlot = (slot: { startTime: string; endTime: string }) => {
    if (patientBookedStartSlots.has(slot.startTime)) return;
    setDefaultTimeSlot(slot.startTime);
    const exists = sessions.some(
      (s) => s.appointmentDate === selectedDate && s.timeSlot === slot.startTime
    );
    if (exists) {
      onChangeSessions(
        sessions.filter(
          (s) => !(s.appointmentDate === selectedDate && s.timeSlot === slot.startTime)
        )
      );
      return;
    }
    const next = [
      ...sessions.filter((s) => s.appointmentDate === selectedDate),
      {
        id: `th-${selectedDate}-${slot.startTime}`,
        appointmentDate: selectedDate,
        timeSlot: slot.startTime,
        endTime: slot.endTime,
        stationNumber: null,
      },
    ].sort((a, b) => a.timeSlot.localeCompare(b.timeSlot));
    onChangeSessions(next);
  };

  const addExtraSlotOnDate = (dateStr: string) => {
    const dayMat = matricesByDate[dateStr] || startMatrix;
    const nowCheck = getClinicNowIst();
    const bookedForPatient = patientBookedSlotsOn(dateStr);
    const chosenOnDay = new Set(
      sessions.filter((s) => s.appointmentDate === dateStr).map((s) => s.timeSlot)
    );
    const openNext = (dayMat?.slots || []).find(
      (opt) =>
        isTherapySlotAvailable(dateStr, opt, nowCheck, isWalkIn) &&
        !chosenOnDay.has(opt.startTime) &&
        !bookedForPatient.has(opt.startTime)
    );
    if (!openNext) return;
    const next = [
      ...sessions,
      {
        id: `th-${dateStr}-${openNext.startTime}-${Date.now()}`,
        appointmentDate: dateStr,
        timeSlot: openNext.startTime,
        endTime: openNext.endTime,
        stationNumber: null,
      },
    ].sort((a, b) =>
      a.appointmentDate === b.appointmentDate
        ? a.timeSlot.localeCompare(b.timeSlot)
        : a.appointmentDate.localeCompare(b.appointmentDate)
    );
    onChangeSessions(next);
  };

  // Generate session rows automatically when in Multi-Day mode and range/pattern/default slot changes
  const applyDateRange = React.useCallback(
    async (from: string, to: string, mode: RecurrenceMode, slotTime: string) => {
      const dates = buildDateRange(from, to, mode);
      const nowCheck = getClinicNowIst();

      // Hydrate live availability for each date in parallel
      const fetched = await Promise.all(
        dates.map(async (d) => ({ d, m: matricesByDate[d] || (await loadMatrix(d)) }))
      );
      const nextMap: Record<string, TherapyDayMatrix> = {};
      for (const { d, m } of fetched) {
        if (m) nextMap[d] = m;
      }
      if (Object.keys(nextMap).length > 0) {
        setMatricesByDate((prev) => ({ ...prev, ...nextMap }));
      }

      const nextSessions: SelectedTherapySession[] = [];
      for (const d of dates) {
        const mat = nextMap[d] || matricesByDate[d];
        const openSlots = mat?.isDayActive
          ? mat.slots.filter((s) => isTherapySlotAvailable(d, s, nowCheck, isWalkIn))
          : [];
        const picked =
          openSlots.find((s) => s.startTime === slotTime) || openSlots[0];
        if (!picked) continue;
        nextSessions.push({
          id: `th-${d}-${picked.startTime}`,
          appointmentDate: d,
          timeSlot: picked.startTime,
          endTime: picked.endTime,
          stationNumber: null,
        });
      }
      onChangeSessions(nextSessions);
    },
    [loadMatrix, matricesByDate, onChangeSessions, isWalkIn]
  );

  const handleSwitchMode = (nextMode: "single" | "multi") => {
    setBookingSpan(nextMode);
    if (nextMode === "multi") {
      const end = toDate >= selectedDate ? toDate : addDays(selectedDate, 6);
      setToDate(end);
      void applyDateRange(selectedDate, end, recurrence, defaultTimeSlot);
    } else {
      const slotObj = availableStartSlots.find((s) => s.startTime === defaultTimeSlot);
      if (slotObj) {
        onChangeSessions([
          {
            id: `th-${selectedDate}-${slotObj.startTime}`,
            appointmentDate: selectedDate,
            timeSlot: slotObj.startTime,
            endTime: slotObj.endTime,
            stationNumber: null,
          },
        ]);
      } else {
        onChangeSessions([]);
      }
    }
  };

  return (
    <div className="rounded-xl border border-cyan-200/80 bg-cyan-50/30 p-3.5 space-y-3">
      {/* Header + Single vs Multi-Day Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-cyan-700" />
            4. Therapy Timing &amp; Schedule
          </div>
          <p className="text-[10.5px] text-slate-500">
            Select 1 or more timings on the same day ({startMatrix?.config.stationCount ?? 6} stations max per slot).
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-2xs">
          <button
            type="button"
            onClick={() => handleSwitchMode("single")}
            className={cn(
              "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer",
              bookingSpan === "single"
                ? "bg-[#2563EB] text-white"
                : "text-slate-600 hover:bg-slate-50"
            )}
          >
            <Calendar className="h-3 w-3" />
            Single Day
          </button>
          <button
            type="button"
            onClick={() => handleSwitchMode("multi")}
            className={cn(
              "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer",
              bookingSpan === "multi"
                ? "bg-[#2563EB] text-white"
                : "text-slate-600 hover:bg-slate-50"
            )}
          >
            <CalendarRange className="h-3 w-3" />
            Multi-Day
          </button>
        </div>
      </div>

      {!branchId ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Select a Clinic Branch above to load available therapy time slots.
        </div>
      ) : loading && !startMatrix ? (
        <div className="flex items-center justify-center gap-2 py-5 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-cyan-700" />
          Loading available therapy timings...
        </div>
      ) : bookingSpan === "single" ? (
        /* SINGLE-DAY MODE (Available slots only) */
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <label className="text-[11px] font-semibold text-slate-700">Date:</label>
            <Input
              type="date"
              min={clinicNow.todayStr}
              value={selectedDate}
              onChange={(e) => {
                onDateChange(e.target.value);
                onChangeSessions([]);
              }}
              className="h-8 w-40 bg-white text-xs"
            />
          </div>

          {!startMatrix || !startMatrix.isDayActive ? (
            <div className="rounded-lg border border-slate-200 bg-white px-3 py-3 text-center text-xs text-slate-500">
              Therapy is closed on this date. Choose another day.
            </div>
          ) : availableStartSlots.length === 0 ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-3 text-center text-xs text-amber-800">
              No available therapy slots left for {selectedDate}. Please choose another day.
            </div>
          ) : (
            <div className="space-y-2">
              {patientBookedStartSlots.size > 0 && (
                <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 py-1.5 text-[10.5px] text-indigo-800">
                  Patient already has{" "}
                  <span className="font-bold">
                    {Array.from(patientBookedStartSlots)
                      .sort()
                      .map((t) => formatTime12h(t))
                      .join(", ")}
                  </span>{" "}
                  booked on {selectedDate}. You can select additional open timings below.
                </div>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5">
                {availableStartSlots.map((slot) => {
                  const isAlreadyBooked = patientBookedStartSlots.has(slot.startTime);
                  const isSelected = sessions.some(
                    (s) => s.appointmentDate === selectedDate && s.timeSlot === slot.startTime
                  );
                  return (
                    <button
                      key={slot.startTime}
                      type="button"
                      disabled={isAlreadyBooked}
                      onClick={() => toggleSingleDaySlot(slot)}
                      className={cn(
                        "flex flex-col items-start rounded-lg border px-2.5 py-1.5 text-left transition-all",
                        isAlreadyBooked
                          ? "border-indigo-200 bg-indigo-50/60 text-indigo-400 cursor-not-allowed"
                          : isSelected
                            ? "border-[#2563EB] bg-blue-50 ring-1 ring-[#2563EB]/30 text-blue-900 cursor-pointer"
                            : "border-slate-200 bg-white text-slate-800 hover:border-blue-300 hover:bg-blue-50/40 cursor-pointer"
                      )}
                    >
                      <span className="font-mono text-[11px] font-bold flex items-center justify-between w-full gap-1">
                        <span className="flex items-center gap-1">
                          {isSelected && <CheckCircle2 className="h-3 w-3 text-[#2563EB] shrink-0" />}
                          {formatTime12h(slot.startTime)}
                        </span>
                        {isAlreadyBooked ? (
                          <span className="rounded bg-indigo-100 px-1 text-[8.5px] font-sans font-bold text-indigo-700">
                            Booked
                          </span>
                        ) : isWalkIn &&
                          selectedDate === clinicNow.todayStr &&
                          timeToMinutes(slot.startTime) <= clinicNow.nowMinutes &&
                          timeToMinutes(slot.endTime) > clinicNow.nowMinutes ? (
                          <span className="rounded bg-emerald-100 px-1 text-[8.5px] font-sans font-bold text-emerald-800">
                            Now
                          </span>
                        ) : null}
                      </span>
                      <span
                        className={cn(
                          "text-[9.5px] font-semibold",
                          isAlreadyBooked
                            ? "text-indigo-500"
                            : slot.openCount <= 2
                              ? "text-amber-700"
                              : "text-emerald-700"
                        )}
                      >
                        {isAlreadyBooked
                          ? "Already booked"
                          : `${slot.openCount} free · ${slot.bookedCount}/${startMatrix?.config.stationCount ?? 6}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* MULTI-DAY DATE RANGE MODE */
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div>
              <label className="text-[10.5px] font-semibold text-slate-600 block mb-1">
                From Date
              </label>
              <Input
                type="date"
                min={clinicNow.todayStr}
                value={selectedDate}
                onChange={(e) => {
                  const nextFrom = e.target.value;
                  onDateChange(nextFrom);
                  const nextTo = toDate >= nextFrom ? toDate : addDays(nextFrom, 6);
                  setToDate(nextTo);
                  void applyDateRange(nextFrom, nextTo, recurrence, defaultTimeSlot);
                }}
                className="h-8 bg-white text-xs"
              />
            </div>
            <div>
              <label className="text-[10.5px] font-semibold text-slate-600 block mb-1">
                To Date
              </label>
              <Input
                type="date"
                value={toDate}
                min={selectedDate}
                onChange={(e) => {
                  const nextTo = e.target.value;
                  setToDate(nextTo);
                  void applyDateRange(selectedDate, nextTo, recurrence, defaultTimeSlot);
                }}
                className="h-8 bg-white text-xs"
              />
            </div>
            <div>
              <label className="text-[10.5px] font-semibold text-slate-600 block mb-1">
                Repeat
              </label>
              <select
                value={recurrence}
                onChange={(e) => {
                  const nextRec = e.target.value as RecurrenceMode;
                  setRecurrence(nextRec);
                  void applyDateRange(selectedDate, toDate, nextRec, defaultTimeSlot);
                }}
                className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900"
              >
                <option value="DAILY">Every Day</option>
                <option value="WEEKDAYS">Mon–Sat</option>
                <option value="ALTERNATE">Alternate Days</option>
                <option value="WEEKLY">Weekly</option>
              </select>
            </div>
            <div>
              <label className="text-[10.5px] font-semibold text-slate-600 block mb-1">
                Default Timing
              </label>
              <select
                value={defaultTimeSlot}
                onChange={(e) => {
                  const nextSlot = e.target.value;
                  setDefaultTimeSlot(nextSlot);
                  void applyDateRange(selectedDate, toDate, recurrence, nextSlot);
                }}
                className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900"
              >
                {availableStartSlots.length === 0 ? (
                  <option value="">No available slots</option>
                ) : (
                  availableStartSlots.map((s) => (
                    <option key={s.startTime} value={s.startTime}>
                      {formatTime12h(s.startTime)} ({s.openCount} free)
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          {/* Per-Date Editable Timing Table */}
          {sessions.length > 0 ? (
            <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full border-collapse text-xs">
                <thead className="sticky top-0 bg-slate-100 text-[10px] font-bold uppercase text-slate-600">
                  <tr>
                    <th className="px-2.5 py-1.5 text-left w-8">#</th>
                    <th className="px-2.5 py-1.5 text-left">Date</th>
                    <th className="px-2.5 py-1.5 text-left">Available Timing</th>
                    <th className="px-2 py-1.5 text-right w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sessions.map((sess, idx) => {
                    const dayMat = matricesByDate[sess.appointmentDate] || startMatrix;
                    const slotOptions = (dayMat?.slots || []).filter((opt) =>
                      isTherapySlotAvailable(sess.appointmentDate, opt, clinicNow)
                    );
                    return (
                      <tr key={sess.id} className="hover:bg-slate-50/70">
                        <td className="px-2.5 py-1.5 font-mono text-[10.5px] text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="px-2.5 py-1.5 font-mono font-semibold text-slate-800 whitespace-nowrap">
                          {sess.appointmentDate}
                        </td>
                        <td className="px-2.5 py-1.5">
                          <select
                            value={sess.timeSlot}
                            onChange={(e) => {
                              const nextTime = e.target.value;
                              const nextObj = slotOptions.find((s) => s.startTime === nextTime);
                              onChangeSessions(
                                sessions.map((row) =>
                                  row.id === sess.id
                                    ? {
                                        ...row,
                                        timeSlot: nextTime,
                                        endTime: nextObj?.endTime || row.endTime,
                                      }
                                    : row
                                )
                              );
                            }}
                            className="h-7 w-full rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-900"
                          >
                            {slotOptions.map((opt) => (
                              <option key={opt.startTime} value={opt.startTime}>
                                {formatTime12h(opt.startTime)} – {formatTime12h(opt.endTime)} ({opt.openCount} free)
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-1.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => addExtraSlotOnDate(sess.appointmentDate)}
                              title="Add another timing on this same day"
                              className="inline-flex items-center gap-0.5 rounded border border-cyan-200 bg-cyan-50 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-800 hover:bg-cyan-100 cursor-pointer"
                            >
                              <Plus className="h-2.5 w-2.5" />
                              Slot
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onChangeSessions(sessions.filter((r) => r.id !== sess.id))
                              }
                              aria-label="Remove date"
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-center text-xs text-amber-800">
              No available therapy slots in the selected date range.
            </div>
          )}
        </div>
      )}

      {/* Compact Selected Summary (supports 1 or multiple same-day slots) */}
      {sessions.length > 0 && bookingSpan === "single" && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800">
          <div className="flex flex-wrap items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            <span>
              {sessions.length} {sessions.length === 1 ? "slot" : "slots"} on {selectedDate}:
            </span>
            {sessions.map((s) => (
              <span
                key={s.id}
                className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-white px-2 py-0.5 font-mono text-[10px] text-emerald-900"
              >
                {formatTime12h(s.timeSlot)}
                <button
                  type="button"
                  aria-label={`Remove ${formatTime12h(s.timeSlot)}`}
                  onClick={() =>
                    onChangeSessions(sessions.filter((row) => row.id !== s.id))
                  }
                  className="cursor-pointer text-emerald-600 hover:text-rose-600"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            ))}
          </div>
          {sessions.length > 1 && (
            <button
              type="button"
              onClick={() => onChangeSessions([])}
              className="text-[10px] font-semibold text-emerald-700 hover:text-rose-600 hover:underline cursor-pointer"
            >
              Clear all
            </button>
          )}
        </div>
      )}

      {/* Follow-up Date & Remarks */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label className="text-[10.5px] font-semibold text-slate-600 block mb-1">
            Follow-up Date (Optional)
          </label>
          <Input
            type="date"
            value={followUpDate}
            onChange={(e) => onFollowUpDateChange(e.target.value)}
            className="h-8 bg-white text-xs"
          />
        </div>
        <div>
          <label className="text-[10.5px] font-semibold text-slate-600 block mb-1">
            Therapy Remarks (Optional)
          </label>
          <Input
            value={remarks}
            onChange={(e) => onRemarksChange(e.target.value)}
            placeholder="Protocol, eye preference, notes..."
            className="h-8 bg-white text-xs"
          />
        </div>
      </div>
    </div>
  );
}
