"use client";

import * as React from "react";
import { Clock, Loader2, Trash2, Calendar, CalendarRange, CheckCircle2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { formatTime12h } from "@/lib/validations/therapy-slots";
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
  selectedDate: string;
  onDateChange: (date: string) => void;
  sessions: SelectedTherapySession[];
  onChangeSessions: (sessions: SelectedTherapySession[]) => void;
  followUpDate: string;
  onFollowUpDateChange: (date: string) => void;
  remarks: string;
  onRemarksChange: (val: string) => void;
}

type RecurrenceMode = "DAILY" | "WEEKDAYS" | "ALTERNATE" | "WEEKLY";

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
  selectedDate,
  onDateChange,
  sessions,
  onChangeSessions,
  followUpDate,
  onFollowUpDateChange,
  remarks,
  onRemarksChange,
}: TherapyStationSlotPickerProps) {
  const [bookingSpan, setBookingSpan] = React.useState<"single" | "multi">("single");
  const [toDate, setToDate] = React.useState<string>(() => addDays(selectedDate, 6));
  const [recurrence, setRecurrence] = React.useState<RecurrenceMode>("DAILY");
  const [defaultTimeSlot, setDefaultTimeSlot] = React.useState<string>("");
  const [matricesByDate, setMatricesByDate] = React.useState<Record<string, TherapyDayMatrix>>({});
  const [loading, setLoading] = React.useState(false);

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
        setMatricesByDate((prev) => ({ ...prev, [selectedDate]: m }));
        setDefaultTimeSlot((prev) => {
          if (prev && m.slots.some((s) => s.startTime === prev)) return prev;
          return m.slots.find((s) => s.openCount > 0)?.startTime || m.slots[0]?.startTime || "";
        });
      }
      setLoading(false);
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(t);
    };
  }, [branchId, selectedDate, loadMatrix]);

  const startMatrix = matricesByDate[selectedDate] || null;

  // Generate session rows automatically when in Multi-Day mode and range/pattern/default slot changes
  const applyDateRange = React.useCallback(
    async (from: string, to: string, mode: RecurrenceMode, slotTime: string) => {
      const dates = buildDateRange(from, to, mode);
      const refMatrix = matricesByDate[from];
      const fallbackSlot = refMatrix?.slots.find((s) => s.startTime === slotTime) || refMatrix?.slots[0];
      const effectiveTime = slotTime || fallbackSlot?.startTime || "09:40";
      const effectiveEnd = fallbackSlot?.endTime || "10:25";

      const nextSessions: SelectedTherapySession[] = dates.map((d) => ({
        id: `th-${d}-${effectiveTime}`,
        appointmentDate: d,
        timeSlot: effectiveTime,
        endTime: effectiveEnd,
        stationNumber: null,
      }));
      onChangeSessions(nextSessions);

      // Hydrate live availability for each date in parallel
      const fetched = await Promise.all(
        dates.map(async (d) => ({ d, m: await loadMatrix(d) }))
      );
      setMatricesByDate((prev) => {
        const next = { ...prev };
        for (const { d, m } of fetched) {
          if (m) next[d] = m;
        }
        return next;
      });
    },
    [loadMatrix, matricesByDate, onChangeSessions]
  );

  const handleSwitchMode = (nextMode: "single" | "multi") => {
    setBookingSpan(nextMode);
    if (nextMode === "multi") {
      const end = toDate >= selectedDate ? toDate : addDays(selectedDate, 6);
      setToDate(end);
      void applyDateRange(selectedDate, end, recurrence, defaultTimeSlot);
    } else {
      const slotObj = startMatrix?.slots.find((s) => s.startTime === defaultTimeSlot);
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
            Stations are auto-assigned by the system from free capacity ({startMatrix?.config.stationCount ?? 6} per time slot).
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
        /* SINGLE-DAY MODE */
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <label className="text-[11px] font-semibold text-slate-700">Date:</label>
            <Input
              type="date"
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
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5">
              {startMatrix.slots.map((slot) => {
                const isFull = slot.openCount <= 0;
                const isSelected = sessions.some(
                  (s) => s.appointmentDate === selectedDate && s.timeSlot === slot.startTime
                );
                return (
                  <button
                    key={slot.startTime}
                    type="button"
                    disabled={isFull}
                    onClick={() => {
                      setDefaultTimeSlot(slot.startTime);
                      onChangeSessions([
                        {
                          id: `th-${selectedDate}-${slot.startTime}`,
                          appointmentDate: selectedDate,
                          timeSlot: slot.startTime,
                          endTime: slot.endTime,
                          stationNumber: null,
                        },
                      ]);
                    }}
                    className={cn(
                      "flex flex-col items-start rounded-lg border px-2.5 py-1.5 text-left transition-all cursor-pointer",
                      isFull
                        ? "border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed"
                        : isSelected
                        ? "border-[#2563EB] bg-blue-50 ring-1 ring-[#2563EB]/30 text-blue-900"
                        : "border-slate-200 bg-white text-slate-800 hover:border-blue-300 hover:bg-blue-50/40"
                    )}
                  >
                    <span className="font-mono text-[11px] font-bold">
                      {formatTime12h(slot.startTime)}
                    </span>
                    <span
                      className={cn(
                        "text-[9.5px] font-semibold",
                        isFull
                          ? "text-rose-500"
                          : slot.openCount <= 2
                          ? "text-amber-700"
                          : "text-emerald-700"
                      )}
                    >
                      {isFull ? "Full" : `${slot.openCount} free`}
                    </span>
                  </button>
                );
              })}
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
                {(startMatrix?.slots || []).map((s) => (
                  <option key={s.startTime} value={s.startTime}>
                    {formatTime12h(s.startTime)} ({s.openCount} free)
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Per-Date Editable Timing Table */}
          {sessions.length > 0 && (
            <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full border-collapse text-xs">
                <thead className="sticky top-0 bg-slate-100 text-[10px] font-bold uppercase text-slate-600">
                  <tr>
                    <th className="px-2.5 py-1.5 text-left w-8">#</th>
                    <th className="px-2.5 py-1.5 text-left">Date</th>
                    <th className="px-2.5 py-1.5 text-left">Timing (Auto-assigns free slot)</th>
                    <th className="px-2 py-1.5 text-right w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sessions.map((sess, idx) => {
                    const dayMat = matricesByDate[sess.appointmentDate] || startMatrix;
                    const slotOptions = dayMat?.slots || [];
                    const currentSlot = slotOptions.find((s) => s.startTime === sess.timeSlot);
                    const isFull = currentSlot ? currentSlot.openCount <= 0 : false;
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
                            className={cn(
                              "h-7 w-full rounded-md border px-2 text-xs",
                              isFull
                                ? "border-rose-300 bg-rose-50 text-rose-700"
                                : "border-slate-300 bg-white text-slate-900"
                            )}
                          >
                            {slotOptions.map((opt) => (
                              <option key={opt.startTime} value={opt.startTime}>
                                {formatTime12h(opt.startTime)} – {formatTime12h(opt.endTime)} (
                                {opt.openCount > 0 ? `${opt.openCount} free` : "Full"})
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-1.5 text-right">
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
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Compact Selected Summary */}
      {sessions.length > 0 && bookingSpan === "single" && (
        <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
          Selected {sessions[0].appointmentDate} at {formatTime12h(sessions[0].timeSlot)} (free station auto-assigned)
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
