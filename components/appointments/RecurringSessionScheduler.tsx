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
  SlidersHorizontal,
  StickyNote,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { getLocalDateStr } from "@/utils/appointment-time";
import { cn } from "@/lib/utils";

export type VisitBookingMode = "CONSULTATION" | "CARE_PLAN";
export type RecurrencePattern =
  | "DAILY"
  | "WEEKLY"
  | "WEEKDAYS"
  | "ALTERNATE"
  | "CUSTOM_DATES";

export interface MatrixSlotOption {
  slotStart: string;
  slotEnd: string;
  timeSlot: string;
  localDisplay: string;
  status: "AVAILABLE" | "BOOKED" | "BLOCKED" | "PAST" | "RESTRICTED";
  unavailableLabel?: string | null;
}

export interface RecurringSessionDraft {
  id: string;
  appointmentDate: string; // YYYY-MM-DD
  timeSlot: string; // HH:mm
  slotStart?: string;
  slotEnd?: string;
  availabilityStatus?: "unchecked" | "checking" | "available" | "conflict";
  conflictReason?: string;
  alternateSlots?: LiveSlotOption[];
  matrixSlots?: MatrixSlotOption[];
  /** Optional per-session practitioner override (defaults to the plan's base doctor). */
  doctorId?: string;
  /** Optional per-session appointment type override (defaults to the plan's base type). */
  appointmentTypeId?: string;
  /** Optional per-session duration override in minutes. */
  durationMinutes?: number;
  durationOverrideReason?: string;
  /** Optional per-session department override. */
  department?: string;
  /** Optional per-session note (e.g. focus area for this session). */
  sessionNotes?: string;
}

export interface LiveSlotOption {
  slotStart: string;
  slotEnd: string;
  timeSlot: string;
  localDisplay: string;
}

interface RecurringSessionSchedulerProps {
  startDate: string;
  onStartDateChange: (date: string) => void;
  liveSlotsOnStartDate: LiveSlotOption[];
  matrixSlotsOnStartDate?: MatrixSlotOption[];
  selectedTimeSlot: string;
  selectedTimeRangeLabel?: string;
  onSelectPreferredTimeSlot: (slot: LiveSlotOption) => void;
  sessions: RecurringSessionDraft[];
  onChangeSessions: (sessions: RecurringSessionDraft[]) => void;
  doctorId: string;
  branchId: string;
  appointmentTypeId: string;
  durationOverrideMinutes?: number;
  /** Optional practitioner list for per-session overrides. */
  doctors?: Array<{ id: string; name: string }>;
  /** Optional appointment type / service list for per-session overrides. */
  appointmentTypes?: Array<{ id: string; name: string; durationMinutes?: number }>;
  /** When true, each session row can override doctor / service independently. */
  allowPerSessionOverride?: boolean;
}

const MAX_SERIES_SESSIONS = 30;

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
  if (!hhmm) return "";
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
    return Array.from(new Set(customDates.filter(Boolean))).sort();
  }

  const effectiveEnd =
    endDate && endDate >= startDate ? endDate : addDaysToYmd(startDate, 7);
  const dates: string[] = [];
  const activeDays = weekdays.length > 0 ? new Set(weekdays) : new Set([1, 3, 5]);
  const startWeekday = getWeekdayNumber(startDate);
  let cursorOffset = 0;

  while (cursorOffset < 366) {
    const candidate = addDaysToYmd(startDate, cursorOffset);
    if (candidate > effectiveEnd) break;
    const dow = getWeekdayNumber(candidate);

    if (pattern === "DAILY") {
      if (dow !== 0) {
        dates.push(candidate);
      }
      cursorOffset += 1;
    } else if (pattern === "WEEKLY") {
      if (dow === startWeekday) {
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
  matrixSlotsOnStartDate,
  selectedTimeSlot,
  selectedTimeRangeLabel,
  onSelectPreferredTimeSlot,
  sessions,
  onChangeSessions,
  doctorId,
  branchId,
  appointmentTypeId,
  durationOverrideMinutes,
  doctors,
  appointmentTypes,
  allowPerSessionOverride = false,
}: RecurringSessionSchedulerProps) {
  const [endDate, setEndDate] = React.useState<string>(() =>
    addDaysToYmd(startDate, 6)
  );
  const [pattern, setPattern] = React.useState<RecurrencePattern>("DAILY");
  const [selectedWeekdays, setSelectedWeekdays] = React.useState<number[]>([
    1, 3, 5,
  ]);
  const [customDateInput, setCustomDateInput] = React.useState<string>(startDate);
  const [customDates, setCustomDates] = React.useState<string[]>([
    startDate,
    addDaysToYmd(startDate, 1),
  ]);
  const [verifyingAll, setVerifyingAll] = React.useState(false);
  const [generatedDateCount, setGeneratedDateCount] = React.useState(0);
  const [expandedOverrideId, setExpandedOverrideId] = React.useState<string | null>(null);

  const sessionsRef = React.useRef(sessions);
  sessionsRef.current = sessions;
  const fetchRunIdRef = React.useRef(0);
  const daySlotsCacheRef = React.useRef<
    Map<
      string,
      {
        openSlots: LiveSlotOption[];
        matrixSlots: MatrixSlotOption[];
        unavailableReason: string | null;
      }
    >
  >(new Map());

  const getSessionCombo = React.useCallback(
    (
      sess?: Pick<
        RecurringSessionDraft,
        "doctorId" | "appointmentTypeId" | "durationMinutes"
      > | null
    ) => ({
      doctorId: sess?.doctorId || doctorId,
      appointmentTypeId:
        sess?.appointmentTypeId !== undefined ? sess.appointmentTypeId : appointmentTypeId,
      durationMinutes:
        sess?.durationMinutes !== undefined ? sess.durationMinutes : durationOverrideMinutes,
    }),
    [doctorId, appointmentTypeId, durationOverrideMinutes]
  );

  const buildComboKey = React.useCallback(
    (combo: { doctorId: string; appointmentTypeId: string; durationMinutes?: number }) =>
      `${combo.doctorId}|${branchId || ""}|${combo.appointmentTypeId || ""}|${combo.durationMinutes ?? ""}`,
    [branchId]
  );

  const makeCacheKey = React.useCallback(
    (
      date: string,
      combo: { doctorId: string; appointmentTypeId: string; durationMinutes?: number }
    ) => `${buildComboKey(combo)}|${date}`,
    [buildComboKey]
  );

  // Seed startDate into cache when parent already fetched it
  React.useEffect(() => {
    if (!doctorId || !startDate) return;
    const safeMatrix = matrixSlotsOnStartDate ?? [];
    if (liveSlotsOnStartDate.length === 0 && safeMatrix.length === 0) return;
    daySlotsCacheRef.current.set(makeCacheKey(startDate, getSessionCombo(null)), {
      openSlots: liveSlotsOnStartDate,
      matrixSlots:
        safeMatrix.length > 0
          ? safeMatrix
          : liveSlotsOnStartDate.map((s) => ({
              ...s,
              status: "AVAILABLE" as const,
              unavailableLabel: null,
            })),
      unavailableReason: null,
    });
  }, [doctorId, startDate, liveSlotsOnStartDate, matrixSlotsOnStartDate, makeCacheKey, getSessionCombo]);

  // Keep endDate >= startDate
  React.useEffect(() => {
    if (endDate < startDate) {
      setEndDate(addDaysToYmd(startDate, 6));
    }
  }, [startDate, endDate]);

  const fetchDaySlots = React.useCallback(
    async (
      date: string,
      _preferredTimeSlot: string,
      signal?: AbortSignal,
      comboOverride?: { doctorId: string; appointmentTypeId: string; durationMinutes?: number }
    ): Promise<{
      openSlots: LiveSlotOption[];
      matrixSlots: MatrixSlotOption[];
      unavailableReason: string | null;
    }> => {
      const combo = comboOverride ?? getSessionCombo(null);
      const key = makeCacheKey(date, combo);
      const cached = daySlotsCacheRef.current.get(key);
      if (cached) return cached;

      const qs = new URLSearchParams({
        doctorId: combo.doctorId,
        date,
        includeMatrix: "true",
        ...(branchId ? { branchId } : {}),
        ...(combo.appointmentTypeId ? { appointmentTypeId: combo.appointmentTypeId } : {}),
        ...(combo.durationMinutes
          ? { durationOverrideMinutes: String(combo.durationMinutes) }
          : {}),
      });

      const res = await fetch(`/api/crm/appointments/slots?${qs.toString()}`, {
        signal,
      });
      const data = await res.json().catch(() => ({}));
      const openSlots: LiveSlotOption[] = Array.isArray(data.slots)
        ? data.slots
        : [];
      const matrixSlots: MatrixSlotOption[] = Array.isArray(data.matrixSlots)
        ? data.matrixSlots
        : openSlots.map((s) => ({
            ...s,
            status: "AVAILABLE" as const,
            unavailableLabel: null,
          }));
      const result = {
        openSlots,
        matrixSlots,
        unavailableReason: data.unavailableReason || null,
      };
      daySlotsCacheRef.current.set(key, result);
      return result;
    },
    [branchId, getSessionCombo, makeCacheKey]
  );

  const evaluateSessionWithResult = React.useCallback(
    (
      sess: RecurringSessionDraft,
      result: {
        openSlots: LiveSlotOption[];
        matrixSlots: MatrixSlotOption[];
        unavailableReason: string | null;
      },
      preferredTimeSlot: string
    ): RecurringSessionDraft => {
      const { openSlots, matrixSlots, unavailableReason } = result;
      const targetTime = preferredTimeSlot || sess.timeSlot;

      if (targetTime) {
        const match = openSlots.find((o) => o.timeSlot === targetTime);
        if (match) {
          return {
            ...sess,
            timeSlot: match.timeSlot,
            slotStart: match.slotStart,
            slotEnd: match.slotEnd,
            availabilityStatus: "available",
            conflictReason: undefined,
            alternateSlots: openSlots,
            matrixSlots,
          };
        }

        // If user had not forced a common time and this day has open slots, auto-select the first open slot
        if (!selectedTimeSlot && !sess.timeSlot && openSlots.length > 0) {
          const first = openSlots[0];
          return {
            ...sess,
            timeSlot: first.timeSlot,
            slotStart: first.slotStart,
            slotEnd: first.slotEnd,
            availabilityStatus: "available",
            conflictReason: undefined,
            alternateSlots: openSlots,
            matrixSlots,
          };
        }

        const matrixMatch = matrixSlots.find((m) => m.timeSlot === targetTime);
        const reasonSuffix = matrixMatch?.unavailableLabel
          ? ` (${matrixMatch.unavailableLabel})`
          : "";

        return {
          ...sess,
          timeSlot: targetTime,
          slotStart: undefined,
          slotEnd: undefined,
          availabilityStatus: "conflict",
          conflictReason:
            unavailableReason ||
            (openSlots.length === 0
              ? "No slots open on this date"
              : `${formatTime24To12(targetTime)} unavailable${reasonSuffix}`),
          alternateSlots: openSlots,
          matrixSlots,
        };
      }

      // No time chosen yet: auto-pick first available slot if open
      if (openSlots.length > 0) {
        const first = openSlots[0];
        return {
          ...sess,
          timeSlot: first.timeSlot,
          slotStart: first.slotStart,
          slotEnd: first.slotEnd,
          availabilityStatus: "available",
          conflictReason: undefined,
          alternateSlots: openSlots,
          matrixSlots,
        };
      }

      return {
        ...sess,
        timeSlot: "",
        slotStart: undefined,
        slotEnd: undefined,
        availabilityStatus: "conflict",
        conflictReason: unavailableReason || "No slots open on this date",
        alternateSlots: openSlots,
        matrixSlots,
      };
    },
    [selectedTimeSlot]
  );

  const verifySessionsBatch = React.useCallback(
    async (
      targetSessions: RecurringSessionDraft[],
      preferredTimeSlot: string,
      signal?: AbortSignal,
      forceRefresh = false
    ) => {
      if (!doctorId || targetSessions.length === 0) return;
      const runId = ++fetchRunIdRef.current;

      // Group uncached dates by unique (doctorId, appointmentTypeId, durationMinutes) combo
      const combos = new Map<
        string,
        {
          combo: { doctorId: string; appointmentTypeId: string; durationMinutes?: number };
          dates: Set<string>;
        }
      >();
      for (const sess of targetSessions) {
        const combo = getSessionCombo(sess);
        const ck = buildComboKey(combo);
        let entry = combos.get(ck);
        if (!entry) {
          entry = { combo, dates: new Set() };
          combos.set(ck, entry);
        }
        if (
          forceRefresh ||
          !daySlotsCacheRef.current.has(makeCacheKey(sess.appointmentDate, combo))
        ) {
          entry.dates.add(sess.appointmentDate);
        }
      }

      const pendingCombos = Array.from(combos.values()).filter((c) => c.dates.size > 0);

      if (pendingCombos.length === 0) {
        const instant = targetSessions.map((sess) => {
          const combo = getSessionCombo(sess);
          const cached = daySlotsCacheRef.current.get(
            makeCacheKey(sess.appointmentDate, combo)
          );
          return cached
            ? evaluateSessionWithResult(sess, cached, preferredTimeSlot)
            : sess;
        });
        onChangeSessions(instant);
        setVerifyingAll(false);
        return;
      }

      setVerifyingAll(true);

      try {
        await Promise.all(
          pendingCombos.map(async ({ combo, dates }) => {
            const qs = new URLSearchParams({
              doctorId: combo.doctorId,
              dates: Array.from(dates).join(","),
              includeMatrix: "true",
              ...(branchId ? { branchId } : {}),
              ...(combo.appointmentTypeId ? { appointmentTypeId: combo.appointmentTypeId } : {}),
              ...(combo.durationMinutes
                ? { durationOverrideMinutes: String(combo.durationMinutes) }
                : {}),
            });

            const res = await fetch(`/api/crm/appointments/slots?${qs.toString()}`, {
              signal,
            });
            const data = await res.json().catch(() => ({}));
            const byDate = (data?.byDate || {}) as Record<
              string,
              {
                slots?: LiveSlotOption[];
                matrixSlots?: MatrixSlotOption[];
                unavailableReason?: string | null;
              }
            >;

            for (const d of dates) {
              const entry = byDate[d];
              if (entry) {
                const openSlots = Array.isArray(entry.slots) ? entry.slots : [];
                const matrixSlots = Array.isArray(entry.matrixSlots)
                  ? entry.matrixSlots
                  : openSlots.map((s) => ({
                      ...s,
                      status: "AVAILABLE" as const,
                      unavailableLabel: null,
                    }));
                daySlotsCacheRef.current.set(makeCacheKey(d, combo), {
                  openSlots,
                  matrixSlots,
                  unavailableReason: entry.unavailableReason || null,
                });
              }
            }
          })
        );

        if (fetchRunIdRef.current === runId) {
          const checked = targetSessions.map((sess) => {
            const combo = getSessionCombo(sess);
            const cached = daySlotsCacheRef.current.get(
              makeCacheKey(sess.appointmentDate, combo)
            );
            if (cached) {
              return evaluateSessionWithResult(sess, cached, preferredTimeSlot);
            }
            return {
              ...sess,
              availabilityStatus: "conflict" as const,
              conflictReason: "Slot lookup failed",
            };
          });
          onChangeSessions(checked);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      } finally {
        if (fetchRunIdRef.current === runId) {
          setVerifyingAll(false);
        }
      }
    },
    [
      doctorId,
      branchId,
      getSessionCombo,
      buildComboKey,
      makeCacheKey,
      evaluateSessionWithResult,
      onChangeSessions,
    ]
  );

  // Re-generate session drafts & batch-fetch only uncached dates when range/pattern/doctor/branch/type changes
  React.useEffect(() => {
    const allDates = generateSessionDatesByRange({
      startDate,
      endDate,
      pattern,
      weekdays: selectedWeekdays,
      customDates,
    });
    setGeneratedDateCount(allDates.length);
    const dates = allDates.slice(0, MAX_SERIES_SESSIONS);

    const prevByDate = new Map(
      sessionsRef.current.map((s) => [s.appointmentDate, s])
    );

    const nextDrafts: RecurringSessionDraft[] = dates.map((d, idx) => {
      const existing = prevByDate.get(d);
      const combo = getSessionCombo(existing);
      const cached = doctorId ? daySlotsCacheRef.current.get(makeCacheKey(d, combo)) : undefined;
      const timeSlot =
        selectedTimeSlot || existing?.timeSlot || liveSlotsOnStartDate[0]?.timeSlot || "";
      const base: RecurringSessionDraft = {
        id: `sess-${d}-${idx}`,
        appointmentDate: d,
        timeSlot,
        doctorId: existing?.doctorId,
        appointmentTypeId: existing?.appointmentTypeId,
        durationMinutes: existing?.durationMinutes,
        durationOverrideReason: existing?.durationOverrideReason,
        department: existing?.department,
        availabilityStatus: doctorId ? "checking" : "unchecked",
        alternateSlots: cached?.openSlots ?? existing?.alternateSlots,
        matrixSlots: cached?.matrixSlots ?? existing?.matrixSlots,
      };
      return cached ? evaluateSessionWithResult(base, cached, selectedTimeSlot) : base;
    });

    onChangeSessions(nextDrafts);

    if (!doctorId || nextDrafts.length === 0) return;
    const controller = new AbortController();
    void verifySessionsBatch(nextDrafts, selectedTimeSlot, controller.signal, false);
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    startDate,
    endDate,
    pattern,
    selectedWeekdays,
    customDates,
    doctorId,
    branchId,
    appointmentTypeId,
    durationOverrideMinutes,
  ]);

  // Re-evaluate sessions instantly in memory when "Same Time Each Day" changes (zero network calls)
  React.useEffect(() => {
    if (!doctorId || sessionsRef.current.length === 0) return;
    const updated = sessionsRef.current.map((sess) => {
      const cached = daySlotsCacheRef.current.get(
        makeCacheKey(sess.appointmentDate, getSessionCombo(sess))
      );
      if (cached) {
        return evaluateSessionWithResult(sess, cached, selectedTimeSlot);
      }
      return {
        ...sess,
        timeSlot: selectedTimeSlot || sess.timeSlot,
      };
    });
    onChangeSessions(updated);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTimeSlot]);

  const toggleWeekday = (day: number) => {
    setSelectedWeekdays((prev) =>
      prev.includes(day)
        ? prev.length > 1
          ? prev.filter((d) => d !== day)
          : prev
        : [...prev, day]
    );
  };

  const handlePatternChange = (next: RecurrencePattern) => {
    setPattern(next);
    // Weekly plans default to 8 weekly sessions so the preview is immediately useful.
    if (next === "WEEKLY" && endDate < addDaysToYmd(startDate, 7)) {
      setEndDate(addDaysToYmd(startDate, 7 * 7));
    }
  };

  const handleSessionNotesChange = (idx: number, notes: string) => {
    const sess = sessions[idx];
    if (!sess) return;
    const updated = [...sessions];
    updated[idx] = { ...sess, sessionNotes: notes || undefined };
    onChangeSessions(updated);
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

  const handleDateRowChange = async (idx: number, newDate: string) => {
    const sess = sessions[idx];
    if (!sess) return;
    const updated = [...sessions];
    updated[idx] = {
      ...sess,
      appointmentDate: newDate,
      availabilityStatus: doctorId ? "checking" : "unchecked",
    };
    onChangeSessions(updated);

    if (!doctorId || !newDate) return;
    try {
      const result = await fetchDaySlots(
        newDate,
        sess.timeSlot,
        undefined,
        getSessionCombo(sess)
      );
      const evaluated = evaluateSessionWithResult(
        updated[idx],
        result,
        sess.timeSlot
      );
      const latest = [...sessionsRef.current];
      latest[idx] = evaluated;
      onChangeSessions(latest);
    } catch {
      // ignore
    }
  };

  const verifySingleSession = React.useCallback(
    async (idx: number, sessionOverride?: RecurringSessionDraft) => {
      const sess = sessionOverride ?? sessionsRef.current[idx];
      if (!sess || !doctorId) return;
      const combo = getSessionCombo(sess);
      try {
        const result = await fetchDaySlots(sess.appointmentDate, sess.timeSlot, undefined, combo);
        const evaluated = evaluateSessionWithResult(sess, result, selectedTimeSlot);
        const latest = [...sessionsRef.current];
        if (latest[idx]?.id === sess.id) {
          latest[idx] = evaluated;
          onChangeSessions(latest);
        }
      } catch {
        // ignore
      }
    },
    [
      doctorId,
      fetchDaySlots,
      getSessionCombo,
      evaluateSessionWithResult,
      selectedTimeSlot,
      onChangeSessions,
    ]
  );

  const handleSessionOverrideChange = (idx: number, patch: Partial<RecurringSessionDraft>) => {
    const sess = sessions[idx];
    if (!sess) return;
    const updated = [...sessions];
    updated[idx] = {
      ...sess,
      ...patch,
      availabilityStatus: doctorId ? "checking" : "unchecked",
    };
    onChangeSessions(updated);
    void verifySingleSession(idx, updated[idx]);
  };

  // Build unified options for "Same Time Each Day" across start date + fetched schedule dates
  const commonTimeOptions = React.useMemo(() => {
    const byTime = new Map<
      string,
      {
        timeSlot: string;
        localDisplay: string;
        slotStart: string;
        slotEnd: string;
        openDaysCount: number;
        unavailableLabel: string | null;
      }
    >();

    const addOption = (
      opt: {
        timeSlot: string;
        localDisplay: string;
        slotStart: string;
        slotEnd: string;
      },
      isOpen: boolean,
      unavailableLabel: string | null
    ) => {
      const existing = byTime.get(opt.timeSlot);
      if (!existing) {
        byTime.set(opt.timeSlot, {
          ...opt,
          openDaysCount: isOpen ? 1 : 0,
          unavailableLabel: isOpen ? null : unavailableLabel,
        });
      } else if (isOpen) {
        existing.openDaysCount += 1;
        existing.unavailableLabel = null;
        existing.slotStart = opt.slotStart;
        existing.slotEnd = opt.slotEnd;
      }
    };

    if (matrixSlotsOnStartDate && matrixSlotsOnStartDate.length > 0) {
      for (const m of matrixSlotsOnStartDate) {
        addOption(
          m,
          m.status === "AVAILABLE",
          m.unavailableLabel || m.status
        );
      }
    } else {
      for (const s of liveSlotsOnStartDate) {
        addOption(s, true, null);
      }
    }

    for (const sess of sessions) {
      const matrix = sess.matrixSlots;
      if (matrix && matrix.length > 0) {
        for (const m of matrix) {
          addOption(
            m,
            m.status === "AVAILABLE",
            m.unavailableLabel || m.status
          );
        }
      } else if (sess.alternateSlots) {
        for (const s of sess.alternateSlots) {
          addOption(s, true, null);
        }
      }
    }

    return Array.from(byTime.values()).sort((a, b) =>
      a.timeSlot.localeCompare(b.timeSlot)
    );
  }, [liveSlotsOnStartDate, matrixSlotsOnStartDate, sessions]);

  const conflictCount = sessions.filter(
    (s) => s.availabilityStatus === "conflict"
  ).length;
  const availableCount = sessions.filter(
    (s) => s.availabilityStatus === "available"
  ).length;

  const patternLabel: Record<RecurrencePattern, string> = {
    DAILY: "Every Day (Mon–Sat)",
    WEEKLY: "Weekly (Same Weekday)",
    WEEKDAYS: "Selected Weekdays",
    ALTERNATE: "Alternate Days",
    CUSTOM_DATES: "Custom Dates",
  };
  const sortedSessionDates = sessions
    .map((s) => s.appointmentDate)
    .filter(Boolean)
    .sort();
  const scheduleRangeLabel =
    sortedSessionDates.length > 0
      ? sortedSessionDates[0] === sortedSessionDates[sortedSessionDates.length - 1]
        ? sortedSessionDates[0]
        : `${sortedSessionDates[0]} → ${sortedSessionDates[sortedSessionDates.length - 1]}`
      : "";
  const distinctTimes = new Set(sessions.map((s) => s.timeSlot).filter(Boolean));
  const hasMixedTimes = distinctTimes.size > 1 && !selectedTimeSlot;

  return (
    <div className="rounded-xl border border-indigo-200/90 bg-indigo-50/35 p-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
          <CalendarDays className="h-3.5 w-3.5 text-indigo-600" />
          Therapy Plan — Multi-Day Schedule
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

      {sessions.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-600">
          <span className="font-semibold text-indigo-900">
            {sessions.length} session{sessions.length === 1 ? "" : "s"}
          </span>
          {scheduleRangeLabel && (
            <>
              <span className="text-slate-300">•</span>
              <span className="font-mono">{scheduleRangeLabel}</span>
            </>
          )}
          <span className="text-slate-300">•</span>
          <span>{patternLabel[pattern]}</span>
        </div>
      )}

      {hasMixedTimes && (
        <div className="flex items-start gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
          <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5" />
          <span>
            Sessions currently have different times. Pick a slot in <b>Same Time Each Day</b> to
            align all sessions, or set each session individually below.
          </span>
        </div>
      )}

      {generatedDateCount > MAX_SERIES_SESSIONS && (
        <div className="flex items-start gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
          <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5" />
          <span>
            A Therapy Plan can include at most <b>{MAX_SERIES_SESSIONS}</b> sessions. Your date
            range generates <b>{generatedDateCount}</b> dates — showing the first{" "}
            <b>{MAX_SERIES_SESSIONS}</b>. Narrow the date range or use Custom Dates to choose
            specific sessions.
          </span>
        </div>
      )}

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
            onChange={(e) => handlePatternChange(e.target.value as RecurrencePattern)}
            className="w-full h-8 rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-800"
          >
            <option value="DAILY">Every Day (Mon–Sat)</option>
            <option value="WEEKLY">Weekly (Same Weekday)</option>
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
              const chosen = commonTimeOptions.find(
                (s) => s.timeSlot === e.target.value && s.openDaysCount > 0
              );
              if (chosen) {
                onSelectPreferredTimeSlot({
                  slotStart: chosen.slotStart,
                  slotEnd: chosen.slotEnd,
                  timeSlot: chosen.timeSlot,
                  localDisplay: chosen.localDisplay,
                });
              }
            }}
            className="w-full h-8 rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-800 font-mono"
          >
            <option value="">- Select Slot -</option>
            {commonTimeOptions.map((s) => {
              const isAvailable = s.openDaysCount > 0;
              return (
                <option
                  key={s.timeSlot}
                  value={s.timeSlot}
                  disabled={!isAvailable}
                >
                  {s.localDisplay}
                  {isAvailable
                    ? sessions.length > 1
                      ? ` (${s.openDaysCount}/${sessions.length} days open)`
                      : ""
                    : ` — ${s.unavailableLabel || "Unavailable"}`}
                </option>
              );
            })}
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
            onClick={() => verifySessionsBatch(sessions, selectedTimeSlot, undefined, true)}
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

        <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
          {sessions.map((sess, idx) => {
            const openSlots = sess.alternateSlots ?? [];
            const matrixSlots =
              sess.matrixSlots && sess.matrixSlots.length > 0
                ? sess.matrixSlots
                : openSlots.map((s) => ({
                    ...s,
                    status: "AVAILABLE" as const,
                    unavailableLabel: null,
                  }));
            const availableOptions = matrixSlots.filter(
              (m) => m.status === "AVAILABLE"
            );
            const unavailableOptions = matrixSlots.filter(
              (m) => m.status !== "AVAILABLE"
            );
            const hasValidCurrentSelection = availableOptions.some(
              (a) => a.timeSlot === sess.timeSlot
            );

            return (
              <div key={sess.id}>
                <div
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
                    onChange={(e) => handleDateRowChange(idx, e.target.value)}
                    className="h-7 text-[11px] w-32 border-slate-200 px-1.5"
                  />
                  <span className="text-[11px] font-semibold text-slate-500 w-8">
                    {formatWeekdayShort(sess.appointmentDate)}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <select
                    value={sess.timeSlot}
                    disabled={sess.availabilityStatus === "checking"}
                    onChange={(e) => {
                      const picked = availableOptions.find(
                        (a) => a.timeSlot === e.target.value
                      );
                      const next = [...sessions];
                      next[idx] = {
                        ...sess,
                        timeSlot: e.target.value,
                        slotStart: picked?.slotStart,
                        slotEnd: picked?.slotEnd,
                        availabilityStatus: picked ? "available" : "conflict",
                        conflictReason: picked
                          ? undefined
                          : sess.conflictReason || "Select an available slot",
                      };
                      onChangeSessions(next);
                    }}
                    className={cn(
                      "h-7 rounded border bg-white px-2 text-[11px] font-mono min-w-[140px]",
                      sess.availabilityStatus === "conflict"
                        ? "border-rose-300 text-rose-800"
                        : "border-slate-200 text-slate-800"
                    )}
                  >
                    {sess.availabilityStatus === "checking" && (
                      <option value={sess.timeSlot}>Loading slots...</option>
                    )}

                    {sess.availabilityStatus !== "checking" &&
                      !hasValidCurrentSelection && (
                        <option value={sess.timeSlot}>
                          {sess.timeSlot
                            ? `${formatTime24To12(sess.timeSlot)} (Unavailable)`
                            : availableOptions.length === 0
                            ? "-- No open slots --"
                            : "-- Select time slot --"}
                        </option>
                      )}

                    {availableOptions.length > 0 && (
                      <optgroup label="Available Slots">
                        {availableOptions.map((a) => (
                          <option key={a.slotStart} value={a.timeSlot}>
                            {a.localDisplay}
                          </option>
                        ))}
                      </optgroup>
                    )}

                    {unavailableOptions.length > 0 && (
                      <optgroup label="Unavailable (Unselectable)">
                        {unavailableOptions.map((u) => (
                          <option
                            key={`${u.slotStart}-${u.timeSlot}`}
                            value={u.timeSlot}
                            disabled
                          >
                            {u.localDisplay} — {u.unavailableLabel || u.status}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>

                  {sess.availabilityStatus === "checking" && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500 shrink-0" />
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

                  {sess.sessionNotes?.trim() && (
                    <span
                      title={sess.sessionNotes}
                      className="inline-flex text-indigo-500 shrink-0"
                    >
                      <StickyNote className="h-3.5 w-3.5" />
                    </span>
                  )}

                  {allowPerSessionOverride ? (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedOverrideId((prev) => (prev === sess.id ? null : sess.id))
                      }
                      className={cn(
                        "p-0.5 rounded cursor-pointer",
                        sess.doctorId || sess.appointmentTypeId || sess.sessionNotes
                          ? "text-indigo-600 bg-indigo-50"
                          : "text-slate-400 hover:text-indigo-600"
                      )}
                      title="Customize practitioner / service / note for this session"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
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
                {expandedOverrideId === sess.id && allowPerSessionOverride && (
                  <div className="px-3 pb-2 pt-1 flex flex-wrap items-center gap-2 text-[11px] bg-indigo-50/40 border-t border-indigo-100">
                    {doctors && doctors.length > 0 && (
                      <label className="flex items-center gap-1 text-slate-600">
                        Doctor
                        <select
                          value={sess.doctorId || ""}
                          onChange={(e) =>
                            handleSessionOverrideChange(idx, {
                              doctorId: e.target.value || undefined,
                            })
                          }
                          className="h-7 rounded border border-slate-200 bg-white px-1.5 text-[11px]"
                        >
                          <option value="">Plan default</option>
                          {doctors.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {appointmentTypes && appointmentTypes.length > 0 && (
                      <label className="flex items-center gap-1 text-slate-600">
                        Service
                        <select
                          value={sess.appointmentTypeId || ""}
                          onChange={(e) =>
                            handleSessionOverrideChange(idx, {
                              appointmentTypeId: e.target.value || undefined,
                            })
                          }
                          className="h-7 rounded border border-slate-200 bg-white px-1.5 text-[11px]"
                        >
                          <option value="">Plan default</option>
                          {appointmentTypes.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label className="flex items-center gap-1 text-slate-600 flex-1 min-w-[180px]">
                      Note
                      <Input
                        value={sess.sessionNotes || ""}
                        onChange={(e) => handleSessionNotesChange(idx, e.target.value)}
                        placeholder="Optional note for this session"
                        className="h-7 text-[11px] bg-white border-slate-200 flex-1"
                      />
                    </label>
                    {(sess.doctorId || sess.appointmentTypeId || sess.sessionNotes) && (
                      <button
                        type="button"
                        onClick={() => {
                          const current = sessions[idx];
                          if (!current) return;
                          const updated = [...sessions];
                          updated[idx] = {
                            ...current,
                            doctorId: undefined,
                            appointmentTypeId: undefined,
                            sessionNotes: undefined,
                            availabilityStatus: doctorId ? "checking" : "unchecked",
                          };
                          onChangeSessions(updated);
                          void verifySingleSession(idx, updated[idx]);
                        }}
                        className="text-[10px] font-semibold text-indigo-700 hover:underline cursor-pointer"
                      >
                        Reset to plan default
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
