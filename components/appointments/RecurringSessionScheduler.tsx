"use client";

import * as React from "react";
import {
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Plus,
  X,
  Repeat,
  Stethoscope,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { getLocalDateStr } from "@/utils/appointment-time";
import { cn } from "@/lib/utils";

export type VisitBookingMode = "CONSULTATION" | "CARE_PLAN";
export type RecurrencePattern = "WEEKDAYS" | "DAILY" | "ALTERNATE" | "CUSTOM_DATES";

export interface RecurringSessionDraft {
  id: string;
  appointmentDate: string; // YYYY-MM-DD
  timeSlot: string; // HH:mm
  slotStart?: string;
  slotEnd?: string;
  availabilityStatus?: "unchecked" | "checking" | "available" | "conflict";
  conflictReason?: string;
  alternateSlots?: Array<{
    slotStart: string;
    slotEnd: string;
    timeSlot: string;
    localDisplay: string;
  }>;
}

interface LiveSlotOption {
  slotStart: string;
  slotEnd: string;
  timeSlot: string;
  localDisplay: string;
}

interface RecurringSessionSchedulerProps {
  visitMode: VisitBookingMode;
  onVisitModeChange: (mode: VisitBookingMode) => void;
  startDate: string;
  onStartDateChange: (date: string) => void;
  liveSlotsOnStartDate: LiveSlotOption[];
  selectedTimeSlot: string;
  onSelectPreferredTimeSlot: (slot: LiveSlotOption) => void;
  sessions: RecurringSessionDraft[];
  onChangeSessions: (sessions: RecurringSessionDraft[]) => void;
  doctorId: string;
  branchId: string;
  appointmentTypeId: string;
  durationOverrideMinutes?: number;
  disabled?: boolean;
}

const WEEKDAY_LABELS = [
  { day: 1, label: "Mon" },
  { day: 2, label: "Tue" },
  { day: 3, label: "Wed" },
  { day: 4, label: "Thu" },
  { day: 5, label: "Fri" },
  { day: 6, label: "Sat" },
  { day: 0, label: "Sun" },
];

function addDaysToYmd(ymd: string, daysToAdd: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + daysToAdd);
  return dt.toISOString().slice(0, 10);
}

function getWeekdayNumber(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function formatWeekdayShort(ymd: string): string {
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return names[getWeekdayNumber(ymd)] || "";
}

function formatTime24To12(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  if (Number.isNaN(h)) return hhmm;
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr || "00"} ${period}`;
}

export function generateSessionDates(params: {
  startDate: string;
  pattern: RecurrencePattern;
  weekdays: number[];
  count: number;
  customDates: string[];
}): string[] {
  const { startDate, pattern, weekdays, count, customDates } = params;
  const safeCount = Math.max(2, Math.min(30, count || 6));

  if (pattern === "CUSTOM_DATES") {
    return Array.from(new Set(customDates.filter(Boolean))).sort().slice(0, 30);
  }

  const dates: string[] = [];
  const activeDays = weekdays.length > 0 ? new Set(weekdays) : new Set([1, 3, 5]);
  let cursorOffset = 0;

  while (dates.length < safeCount && cursorOffset < 180) {
    const candidate = addDaysToYmd(startDate, cursorOffset);
    const dow = getWeekdayNumber(candidate);

    if (pattern === "DAILY") {
      if (dow !== 0) {
        dates.push(candidate);
      }
      cursorOffset += 1;
    } else if (pattern === "ALTERNATE") {
      if (dow === 0) {
        cursorOffset += 1;
      } else {
        dates.push(candidate);
        cursorOffset += 2;
      }
    } else {
      // WEEKDAYS
      if (activeDays.has(dow)) {
        dates.push(candidate);
      }
      cursorOffset += 1;
    }
  }

  return dates;
}

export function RecurringSessionScheduler({
  visitMode,
  onVisitModeChange,
  startDate,
  onStartDateChange,
  liveSlotsOnStartDate,
  selectedTimeSlot,
  onSelectPreferredTimeSlot,
  sessions,
  onChangeSessions,
  doctorId,
  branchId,
  appointmentTypeId,
  durationOverrideMinutes,
  disabled,
}: RecurringSessionSchedulerProps) {
  const [pattern, setPattern] = React.useState<RecurrencePattern>("WEEKDAYS");
  const [selectedWeekdays, setSelectedWeekdays] = React.useState<number[]>([1, 3, 5]);
  const [sessionCount, setSessionCount] = React.useState<number>(6);
  const [customDateInput, setCustomDateInput] = React.useState<string>(startDate);
  const [customDates, setCustomDates] = React.useState<string[]>([
    startDate,
    addDaysToYmd(startDate, 2),
  ]);
  const [verifyingAll, setVerifyingAll] = React.useState(false);

  // Re-generate session drafts whenever recurrence inputs change while in CARE_PLAN mode
  React.useEffect(() => {
    if (visitMode !== "CARE_PLAN") return;
    const dates = generateSessionDates({
      startDate,
      pattern,
      weekdays: selectedWeekdays,
      count: sessionCount,
      customDates,
    });

    const defaultTime =
      selectedTimeSlot || liveSlotsOnStartDate[0]?.timeSlot || "";

    onChangeSessions(
      dates.map((d, idx) => ({
        id: `sess-${d}-${idx}`,
        appointmentDate: d,
        timeSlot: defaultTime,
        availabilityStatus: "unchecked",
      }))
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    visitMode,
    startDate,
    pattern,
    selectedWeekdays,
    sessionCount,
    customDates,
    selectedTimeSlot,
  ]);

  const toggleWeekday = (day: number) => {
    setSelectedWeekdays((prev) =>
      prev.includes(day)
        ? prev.length > 1
          ? prev.filter((d) => d !== day)
          : prev
        : [...prev, day]
    );
  };

  const handleAddCustomDate = () => {
    if (!customDateInput) return;
    setCustomDates((prev) =>
      prev.includes(customDateInput) ? prev : [...prev, customDateInput].sort()
    );
  };

  const handleRemoveSession = (id: string) => {
    onChangeSessions(sessions.filter((s) => s.id !== id));
  };

  const handleVerifyAllSessions = async () => {
    if (!doctorId || sessions.length === 0) return;
    setVerifyingAll(true);
    try {
      const checked = await Promise.all(
        sessions.map(async (sess) => {
          const qs = new URLSearchParams({
            doctorId,
            date: sess.appointmentDate,
            ...(branchId ? { branchId } : {}),
            ...(appointmentTypeId ? { appointmentTypeId } : {}),
            ...(durationOverrideMinutes
              ? { durationMinutes: String(durationOverrideMinutes) }
              : {}),
          });

          try {
            const res = await fetch(`/api/crm/appointments/slots?${qs.toString()}`);
            const data = await res.json().catch(() => ({}));
            const openSlots: LiveSlotOption[] = Array.isArray(data.slots) ? data.slots : [];
            const match = openSlots.find((o) => o.timeSlot === sess.timeSlot);
            if (match) {
              return {
                ...sess,
                slotStart: match.slotStart,
                slotEnd: match.slotEnd,
                availabilityStatus: "available" as const,
                conflictReason: undefined,
                alternateSlots: openSlots,
              };
            }
            return {
              ...sess,
              slotStart: undefined,
              slotEnd: undefined,
              availabilityStatus: "conflict" as const,
              conflictReason:
                data.unavailableReason ||
                (openSlots.length === 0
                  ? "No slots open on this date"
                  : `${formatTime24To12(sess.timeSlot)} unavailable`),
              alternateSlots: openSlots.slice(0, 6),
            };
          } catch {
            return {
              ...sess,
              availabilityStatus: "conflict" as const,
              conflictReason: "Slot lookup failed",
            };
          }
        })
      );
      onChangeSessions(checked);
    } finally {
      setVerifyingAll(false);
    }
  };

  const conflictCount = sessions.filter((s) => s.availabilityStatus === "conflict").length;
  const availableCount = sessions.filter((s) => s.availabilityStatus === "available").length;

  return (
    <div className="space-y-3">
      {/* Visit Type Selector: Consultation (One-Time) vs Care Plan (Recurring Sessions) */}
      <div>
        <label className="text-xs font-semibold text-slate-700 block mb-1.5">
          Visit Booking Mode
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onVisitModeChange("CONSULTATION")}
            className={cn(
              "p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-start gap-2.5",
              visitMode === "CONSULTATION"
                ? "border-blue-600 bg-blue-50/70 ring-1 ring-blue-500 shadow-2xs"
                : "border-slate-200 bg-white hover:border-slate-300"
            )}
          >
            <div
              className={cn(
                "h-7 w-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5",
                visitMode === "CONSULTATION"
                  ? "bg-blue-600 text-white"
                  : "bg-slate-100 text-slate-500"
              )}
            >
              <Stethoscope className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900">
                Consultation (Single Visit)
              </div>
              <div className="text-[10px] text-slate-500 leading-snug mt-0.5">
                First-time or one-time checkup on a single date &amp; time slot
              </div>
            </div>
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={() => onVisitModeChange("CARE_PLAN")}
            className={cn(
              "p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-start gap-2.5",
              visitMode === "CARE_PLAN"
                ? "border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-500 shadow-2xs"
                : "border-slate-200 bg-white hover:border-slate-300"
            )}
          >
            <div
              className={cn(
                "h-7 w-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5",
                visitMode === "CARE_PLAN"
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 text-slate-500"
              )}
            >
              <Repeat className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900">
                Care Plan / Recurring Sessions
              </div>
              <div className="text-[10px] text-slate-500 leading-snug mt-0.5">
                Regular therapy visits across chosen days, dates &amp; session count
              </div>
            </div>
          </button>
        </div>
      </div>

      {/* Recurring Care Plan Builder */}
      {visitMode === "CARE_PLAN" && (
        <div className="rounded-xl border border-indigo-200/90 bg-indigo-50/35 p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
              <CalendarDays className="h-3.5 w-3.5 text-indigo-600" />
              Recurring Session Schedule
            </span>
            <Badge
              variant="outline"
              className="bg-white border-indigo-200 text-indigo-700 text-[10px] font-semibold"
            >
              {sessions.length} Sessions Planned
            </Badge>
          </div>

          {/* 1. Pattern + Count + Start Date + Preferred Time */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div>
              <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                Schedule Pattern
              </label>
              <select
                value={pattern}
                onChange={(e) => setPattern(e.target.value as RecurrencePattern)}
                className="w-full h-8 rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-800"
              >
                <option value="WEEKDAYS">Selected Weekdays</option>
                <option value="DAILY">Daily (Mon–Sat)</option>
                <option value="ALTERNATE">Alternate Days</option>
                <option value="CUSTOM_DATES">Custom Specific Dates</option>
              </select>
            </div>

            {pattern !== "CUSTOM_DATES" && (
              <div>
                <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                  Total Sessions (2–30)
                </label>
                <div className="flex items-center gap-1">
                  <Input
                    type="number"
                    min={2}
                    max={30}
                    value={sessionCount}
                    onChange={(e) =>
                      setSessionCount(
                        Math.max(2, Math.min(30, Number(e.target.value) || 2))
                      )
                    }
                    className="h-8 text-xs bg-white border-slate-300 w-16 text-center font-bold"
                  />
                  {[4, 6, 8, 12].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setSessionCount(preset)}
                      className={cn(
                        "px-2 h-8 rounded-md text-[11px] font-semibold border cursor-pointer",
                        sessionCount === preset
                          ? "bg-indigo-600 text-white border-indigo-600"
                          : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                      )}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                Start Date
              </label>
              <Input
                type="date"
                min={getLocalDateStr()}
                value={startDate}
                onChange={(e) => onStartDateChange(e.target.value)}
                className="h-8 text-xs bg-white border-slate-300"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                Preferred Time Slot
              </label>
              <select
                value={selectedTimeSlot}
                onChange={(e) => {
                  const chosen = liveSlotsOnStartDate.find(
                    (s) => s.timeSlot === e.target.value
                  );
                  if (chosen) {
                    onSelectPreferredTimeSlot(chosen);
                  }
                }}
                className="w-full h-8 rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-800 font-mono"
              >
                <option value="">- Select Slot -</option>
                {liveSlotsOnStartDate.map((s) => (
                  <option key={s.slotStart} value={s.timeSlot}>
                    {s.localDisplay}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 2. Weekday Multi-Select or Custom Date Picker */}
          {pattern === "WEEKDAYS" && (
            <div>
              <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                Repeat On Days
              </label>
              <div className="flex flex-wrap gap-1.5">
                {WEEKDAY_LABELS.map(({ day, label }) => {
                  const active = selectedWeekdays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => toggleWeekday(day)}
                      className={cn(
                        "px-2.5 py-1 rounded-md text-xs font-semibold border transition-all cursor-pointer",
                        active
                          ? "bg-indigo-600 text-white border-indigo-600 shadow-2xs"
                          : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50"
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {pattern === "CUSTOM_DATES" && (
            <div className="flex flex-wrap items-end gap-2">
              <div>
                <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                  Pick Custom Session Date
                </label>
                <Input
                  type="date"
                  min={getLocalDateStr()}
                  value={customDateInput}
                  onChange={(e) => setCustomDateInput(e.target.value)}
                  className="h-8 text-xs bg-white border-slate-300 w-40"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAddCustomDate}
                className="h-8 text-xs gap-1 border-indigo-300 text-indigo-700 bg-white hover:bg-indigo-50 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Date
              </Button>
            </div>
          )}

          {/* 3. Preview & Live Availability Check */}
          <div className="rounded-lg border border-slate-300/80 bg-white overflow-hidden">
            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[11px]">
                <CalendarClock className="h-3.5 w-3.5 text-indigo-600" />
                <span className="font-bold text-slate-800">
                  Session Preview ({sessions.length})
                </span>
                {availableCount > 0 && (
                  <span className="text-emerald-700 font-semibold">
                    • {availableCount} Open
                  </span>
                )}
                {conflictCount > 0 && (
                  <span className="text-rose-600 font-semibold">
                    • {conflictCount} Conflict(s)
                  </span>
                )}
              </div>

              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={verifyingAll || !doctorId || sessions.length === 0}
                onClick={handleVerifyAllSessions}
                className="h-7 text-[11px] gap-1 border-indigo-300 text-indigo-700 hover:bg-indigo-50 cursor-pointer"
              >
                {verifyingAll ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3 w-3" />
                )}
                Verify All Dates
              </Button>
            </div>

            <div className="max-h-48 overflow-y-auto divide-y divide-slate-100">
              {sessions.map((sess, idx) => (
                <div
                  key={sess.id}
                  className={cn(
                    "px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs",
                    sess.availabilityStatus === "conflict" && "bg-rose-50/60"
                  )}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[10px] font-mono font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded">
                      #{idx + 1}
                    </span>
                    <Input
                      type="date"
                      min={getLocalDateStr()}
                      value={sess.appointmentDate}
                      onChange={(e) => {
                        const next = [...sessions];
                        next[idx] = {
                          ...sess,
                          appointmentDate: e.target.value,
                          availabilityStatus: "unchecked",
                        };
                        onChangeSessions(next);
                      }}
                      className="h-7 text-[11px] w-32 border-slate-200 px-1.5"
                    />
                    <span className="text-[11px] font-semibold text-slate-500 w-8">
                      {formatWeekdayShort(sess.appointmentDate)}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {sess.alternateSlots && sess.alternateSlots.length > 0 ? (
                      <select
                        value={sess.timeSlot}
                        onChange={(e) => {
                          const picked = sess.alternateSlots?.find(
                            (a) => a.timeSlot === e.target.value
                          );
                          const next = [...sessions];
                          next[idx] = {
                            ...sess,
                            timeSlot: e.target.value,
                            slotStart: picked?.slotStart,
                            slotEnd: picked?.slotEnd,
                            availabilityStatus: picked ? "available" : "conflict",
                            conflictReason: picked ? undefined : sess.conflictReason,
                          };
                          onChangeSessions(next);
                        }}
                        className="h-7 rounded border border-slate-200 bg-white px-1.5 text-[11px] font-mono"
                      >
                        {!sess.alternateSlots.some((a) => a.timeSlot === sess.timeSlot) && (
                          <option value={sess.timeSlot}>
                            {formatTime24To12(sess.timeSlot)} (Conflict)
                          </option>
                        )}
                        {sess.alternateSlots.map((a) => (
                          <option key={a.slotStart} value={a.timeSlot}>
                            {a.localDisplay}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-[11px] font-mono font-semibold text-slate-700 bg-slate-100 px-2 py-0.5 rounded">
                        {sess.timeSlot ? formatTime24To12(sess.timeSlot) : "No slot"}
                      </span>
                    )}

                    {sess.availabilityStatus === "available" && (
                      <span title="Verified open" className="inline-flex">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                      </span>
                    )}
                    {sess.availabilityStatus === "conflict" && (
                      <span
                        className="inline-flex items-center gap-0.5 text-[10px] text-rose-600 font-semibold"
                        title={sess.conflictReason}
                      >
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      </span>
                    )}

                    {sessions.length > 2 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveSession(sess.id)}
                        className="p-0.5 rounded text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="Skip this session"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
