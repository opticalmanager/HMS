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
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { getLocalDateStr } from "@/utils/appointment-time";
import { cn } from "@/lib/utils";

export type VisitBookingMode = "CONSULTATION" | "CARE_PLAN";
export type RecurrencePattern = "DAILY" | "WEEKDAYS" | "ALTERNATE" | "CUSTOM_DATES";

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
  startDate: string;
  onStartDateChange: (date: string) => void;
  liveSlotsOnStartDate: LiveSlotOption[];
  selectedTimeSlot: string;
  selectedTimeRangeLabel?: string;
  onSelectPreferredTimeSlot: (slot: LiveSlotOption) => void;
  sessions: RecurringSessionDraft[];
  onChangeSessions: (sessions: RecurringSessionDraft[]) => void;
  doctorId: string;
  branchId: string;
  appointmentTypeId: string;
  durationOverrideMinutes?: number;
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

export function generateSessionDatesByRange(params: {
  startDate: string;
  endDate: string;
  pattern: RecurrencePattern;
  weekdays: number[];
  customDates: string[];
}): string[] {
  const { startDate, endDate, pattern, weekdays, customDates } = params;

  if (pattern === "CUSTOM_DATES") {
    return Array.from(new Set(customDates.filter(Boolean))).sort().slice(0, 30);
  }

  const effectiveEnd = endDate && endDate >= startDate ? endDate : addDaysToYmd(startDate, 7);
  const dates: string[] = [];
  const activeDays = weekdays.length > 0 ? new Set(weekdays) : new Set([1, 3, 5]);
  let cursorOffset = 0;

  while (dates.length < 30 && cursorOffset < 180) {
    const candidate = addDaysToYmd(startDate, cursorOffset);
    if (candidate > effectiveEnd) break;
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
      if (activeDays.has(dow)) {
        dates.push(candidate);
      }
      cursorOffset += 1;
    }
  }

  return dates;
}

export function RecurringSessionScheduler({
  startDate,
  onStartDateChange,
  liveSlotsOnStartDate,
  selectedTimeSlot,
  selectedTimeRangeLabel,
  onSelectPreferredTimeSlot,
  sessions,
  onChangeSessions,
  doctorId,
  branchId,
  appointmentTypeId,
  durationOverrideMinutes,
}: RecurringSessionSchedulerProps) {
  const [endDate, setEndDate] = React.useState<string>(() => addDaysToYmd(startDate, 6));
  const [pattern, setPattern] = React.useState<RecurrencePattern>("DAILY");
  const [selectedWeekdays, setSelectedWeekdays] = React.useState<number[]>([1, 3, 5]);
  const [customDateInput, setCustomDateInput] = React.useState<string>(startDate);
  const [customDates, setCustomDates] = React.useState<string[]>([
    startDate,
    addDaysToYmd(startDate, 1),
  ]);
  const [verifyingAll, setVerifyingAll] = React.useState(false);

  // Keep endDate >= startDate
  React.useEffect(() => {
    if (endDate < startDate) {
      setEndDate(addDaysToYmd(startDate, 6));
    }
  }, [startDate, endDate]);

  // Re-generate session drafts whenever range/pattern/time changes
  React.useEffect(() => {
    const dates = generateSessionDatesByRange({
      startDate,
      endDate,
      pattern,
      weekdays: selectedWeekdays,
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
  }, [startDate, endDate, pattern, selectedWeekdays, customDates, selectedTimeSlot]);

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
    <div className="rounded-xl border border-indigo-200/90 bg-indigo-50/35 p-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
          <CalendarDays className="h-3.5 w-3.5 text-indigo-600" />
          Service (Follow-ups) — Multi-Day Schedule
        </span>
        <div className="flex items-center gap-1.5">
          {selectedTimeRangeLabel && (
            <Badge
              variant="outline"
              className="bg-blue-50 border-blue-200 text-blue-700 text-[10px] font-mono font-semibold"
            >
              {selectedTimeRangeLabel}
            </Badge>
          )}
          <Badge
            variant="outline"
            className="bg-white border-indigo-200 text-indigo-700 text-[10px] font-semibold"
          >
            {sessions.length} Days / Sessions
          </Badge>
        </div>
      </div>

      {/* From Date -> To Date + Pattern + Preferred Time */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div>
          <label className="text-[11px] font-semibold text-slate-700 block mb-1">
            From Date *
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
            To Date *
          </label>
          <Input
            type="date"
            min={startDate}
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            disabled={pattern === "CUSTOM_DATES"}
            className="h-8 text-xs bg-white border-slate-300"
          />
        </div>

        <div>
          <label className="text-[11px] font-semibold text-slate-700 block mb-1">
            Day Pattern
          </label>
          <select
            value={pattern}
            onChange={(e) => setPattern(e.target.value as RecurrencePattern)}
            className="w-full h-8 rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-800"
          >
            <option value="DAILY">Every Day (Mon–Sat)</option>
            <option value="WEEKDAYS">Selected Weekdays</option>
            <option value="ALTERNATE">Alternate Days</option>
            <option value="CUSTOM_DATES">Custom Specific Dates</option>
          </select>
        </div>

        <div>
          <label className="text-[11px] font-semibold text-slate-700 block mb-1">
            Same Time Each Day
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

      {/* Weekday Multi-Select or Custom Date Picker */}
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

      {/* Session Preview & Live Availability Check */}
      <div className="rounded-lg border border-slate-300/80 bg-white overflow-hidden">
        <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[11px]">
            <CalendarClock className="h-3.5 w-3.5 text-indigo-600" />
            <span className="font-bold text-slate-800">
              Scheduled Dates ({sessions.length})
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

        <div className="max-h-44 overflow-y-auto divide-y divide-slate-100">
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
  );
}
