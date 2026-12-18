"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Calendar,
  Clock,
  Building2,
  Ban,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  ShieldAlert,
  Unlock,
  Check,
  X,
  ArrowUpRight,
  CalendarRange,
  CalendarClock,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { invalidateSwrCache, readSwrCache, writeSwrCache } from "@/lib/client-swr";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { DateInputDDMMYYYY, formatIsoToDDMMYYYY } from "@/components/ui/date-input-ddmmyyyy";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export interface AvailabilityBranch {
  id: string;
  name: string;
  code: string;
  isPrimary?: boolean;
}

export interface SlotMatrixItem {
  timeSlot: string;
  slotStart: string;
  slotEnd: string;
  status: "AVAILABLE" | "BOOKED" | "BLOCKED" | "PAST";
  block: {
    id: string;
    branchId: string | null;
    reason: string | null;
    createdVia: string;
    startAt: string;
    endAt: string;
  } | null;
  appointment: {
    id: string;
    patientId: string;
    patientName: string;
    patientUhid: string | null;
    tokenNumber: number | null;
    status: string;
    branchId: string | null;
    branchName: string | null;
    branchCode: string | null;
    chiefComplaints: string | null;
  } | null;
}

export interface ActiveBlockItem {
  id: string;
  branchId: string | null;
  startAt: string;
  endAt: string;
  reason: string | null;
  createdVia: string;
}

export interface SlotMatrixResponse {
  date: string;
  branchId: string | null;
  timeZone: string;
  effectiveDurationMinutes: number;
  unavailableCode: string | null;
  unavailableReason: string | null;
  summary: {
    total: number;
    available: number;
    booked: number;
    blocked: number;
    past: number;
  };
  activeBlocks: ActiveBlockItem[];
  slots: SlotMatrixItem[];
}

interface DryRunConflict {
  appointmentId: string;
  patientName: string;
  timeSlot?: string;
  appointmentDate?: string;
}

interface BlockIntervalPayload {
  startAt: string;
  endAt: string;
  reason: string;
}

type BlockMode = "SINGLE" | "RANGE";
type SingleTimingMode = "WINDOW" | "FULL_DAY";
type RangeTimingMode = "FULL_DAYS" | "CONTINUOUS" | "DAILY_WINDOW";

const PRESET_REASONS = [
  "OT / Surgery",
  "Leave",
  "Outstation Clinic",
  "Personal Break",
  "Conference / CME",
] as const;

const TIME_PRESETS = [
  { label: "Morning", start: "09:00", end: "13:00" },
  { label: "Afternoon", start: "14:00", end: "18:00" },
  { label: "Evening", start: "17:00", end: "20:00" },
] as const;

// In-memory + sessionStorage SWR cache for instant date switching with silent background revalidation
const slotMatrixCache = new Map<string, SlotMatrixResponse>();
const SLOT_SWR_TTL_MS = 3 * 60 * 1000;

function makeMatrixCacheKey(doctorId: string, date: string, branchId: string): string {
  return `slots:${doctorId}:${date}:${branchId || "all"}`;
}

function getCachedMatrix(key: string): SlotMatrixResponse | null {
  const mem = slotMatrixCache.get(key);
  if (mem) return mem;
  const swr = readSwrCache<SlotMatrixResponse>(key, SLOT_SWR_TTL_MS);
  if (swr) {
    slotMatrixCache.set(key, swr);
    return swr;
  }
  return null;
}

function setCachedMatrix(key: string, data: SlotMatrixResponse): void {
  slotMatrixCache.set(key, data);
  writeSwrCache(key, data);
}

function invalidateDoctorMatrixCache(doctorId: string) {
  const prefix = `slots:${doctorId}:`;
  for (const key of slotMatrixCache.keys()) {
    if (key.startsWith(prefix)) {
      slotMatrixCache.delete(key);
    }
  }
  invalidateSwrCache(prefix);
}

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(
    dt.getDate()
  ).padStart(2, "0")}`;
}

function enumerateDatesInclusive(fromIso: string, toIso: string, maxDays = 31): string[] {
  if (!fromIso || !toIso || fromIso > toIso) return [];
  const dates: string[] = [];
  let current = fromIso;
  while (current <= toIso && dates.length < maxDays) {
    dates.push(current);
    current = addDaysIso(current, 1);
  }
  return dates;
}

function countDaysInclusive(fromIso: string, toIso: string): number {
  if (!fromIso || !toIso || fromIso > toIso) return 0;
  const [fy, fm, fd] = fromIso.split("-").map(Number);
  const [ty, tm, td] = toIso.split("-").map(Number);
  const diffMs = Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd);
  return Math.floor(diffMs / 86_400_000) + 1;
}

function buildNextDays(count: number): Array<{ iso: string; dayLabel: string; dateNum: string; month: string }> {
  const result: Array<{ iso: string; dayLabel: string; dateNum: string; month: string }> = [];
  const base = new Date();
  for (let i = 0; i < count; i++) {
    const dt = new Date(base);
    dt.setDate(base.getDate() + i);
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, "0");
    const d = String(dt.getDate()).padStart(2, "0");
    const iso = `${y}-${m}-${d}`;
    const dayLabel =
      i === 0
        ? "Today"
        : i === 1
        ? "Tmrw"
        : dt.toLocaleDateString("en-IN", { weekday: "short" });
    const dateNum = String(dt.getDate()).padStart(2, "0");
    const month = dt.toLocaleDateString("en-IN", { month: "short" });
    result.push({ iso, dayLabel, dateNum, month });
  }
  return result;
}

function formatBlockWindow(startIso: string, endIso: string): string {
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) return "Scheduled block";

  const sameDay =
    start.getFullYear() === end.getFullYear() &&
    start.getMonth() === end.getMonth() &&
    start.getDate() === end.getDate();

  const fmtDate = (d: Date) =>
    d.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
  const fmtTime = (d: Date) =>
    d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });

  const isFullDayStart = start.getHours() === 0 && start.getMinutes() === 0;
  const isFullDayEnd = end.getHours() === 23 && end.getMinutes() >= 58;

  if (sameDay) {
    if (isFullDayStart && isFullDayEnd) {
      return `${fmtDate(start)} · Full day`;
    }
    return `${fmtDate(start)} · ${fmtTime(start)} – ${fmtTime(end)}`;
  }

  if (isFullDayStart && isFullDayEnd) {
    return `${fmtDate(start)} – ${fmtDate(end)} · Full days`;
  }
  return `${fmtDate(start)}, ${fmtTime(start)} – ${fmtDate(end)}, ${fmtTime(end)}`;
}

function invalidateAllDoctorCaches(doctorId: string) {
  invalidateDoctorMatrixCache(doctorId);
  invalidateSwrCache("appts:");
  invalidateSwrCache("doctors:");
  invalidateSwrCache("staff:");
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("hms-doctor-schedule-updated"));
  }
}

interface DoctorAvailabilityWorkspaceProps {
  doctorId: string;
  branches: AvailabilityBranch[];
  defaultBranchId?: string;
  canManage?: boolean;
  initialMatrix?: SlotMatrixResponse | null;
  onDataMutated?: () => void;
  onMatrixLoaded?: (matrix: SlotMatrixResponse) => void;
}

export function DoctorAvailabilityWorkspace({
  doctorId,
  branches,
  defaultBranchId,
  canManage = true,
  initialMatrix = null,
  onDataMutated,
  onMatrixLoaded,
}: DoctorAvailabilityWorkspaceProps) {
  const todayIso = useMemo(() => getLocalTodayIso(), []);
  const quickDays = useMemo(() => buildNextDays(7), []);

  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [selectedBranchId, setSelectedBranchId] = useState<string>(
    defaultBranchId || branches[0]?.id || ""
  );

  // Seed cache with initialMatrix if provided for today
  const [matrix, setMatrix] = useState<SlotMatrixResponse | null>(() => {
    const branchKey = defaultBranchId || branches[0]?.id || "";
    const key = makeMatrixCacheKey(doctorId, todayIso, branchKey);
    const cached = getCachedMatrix(key);
    if (cached) return cached;
    if (initialMatrix && initialMatrix.date === todayIso) {
      setCachedMatrix(key, initialMatrix);
      return initialMatrix;
    }
    return null;
  });

  const [loadingMatrix, setLoadingMatrix] = useState<boolean>(() => !matrix);
  const [revalidating, setRevalidating] = useState<boolean>(false);
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Upcoming blocks list (for "All Upcoming" tab in right column)
  const [blocksTab, setBlocksTab] = useState<"selected" | "upcoming">("selected");
  const [upcomingBlocks, setUpcomingBlocks] = useState<ActiveBlockItem[]>([]);
  const [loadingUpcoming, setLoadingUpcoming] = useState<boolean>(false);

  // Multi-slot selection state
  const [selectedSlots, setSelectedSlots] = useState<string[]>([]);
  const [multiReason, setMultiReason] = useState("Doctor Unavailable");

  // Flexible Block Form state: Single Date vs Date Range
  const [blockMode, setBlockMode] = useState<BlockMode>("SINGLE");
  const [singleDate, setSingleDate] = useState<string>(todayIso);
  const [singleTiming, setSingleTiming] = useState<SingleTimingMode>("WINDOW");

  const [rangeFromDate, setRangeFromDate] = useState<string>(todayIso);
  const [rangeToDate, setRangeToDate] = useState<string>(() => addDaysIso(todayIso, 2));
  const [rangeTiming, setRangeTiming] = useState<RangeTimingMode>("FULL_DAYS");

  const [blockStartTime, setBlockStartTime] = useState("09:00");
  const [blockEndTime, setBlockEndTime] = useState("13:00");
  const [blockReason, setBlockReason] = useState("Doctor Unavailable");
  const [notifyPatients, setNotifyPatients] = useState(true);

  const [dryRunConflicts, setDryRunConflicts] = useState<DryRunConflict[] | null>(null);
  const [pendingIntervals, setPendingIntervals] = useState<BlockIntervalPayload[] | null>(null);

  // Slot filter
  const [statusFilter, setStatusFilter] = useState<"ALL" | "AVAILABLE" | "BOOKED" | "BLOCKED">(
    "ALL"
  );

  // Store callback props in refs so parent inline arrows NEVER trigger infinite fetch loops
  const onMatrixLoadedRef = useRef(onMatrixLoaded);
  const onDataMutatedRef = useRef(onDataMutated);
  useEffect(() => {
    onMatrixLoadedRef.current = onMatrixLoaded;
  }, [onMatrixLoaded]);
  useEffect(() => {
    onDataMutatedRef.current = onDataMutated;
  }, [onDataMutated]);

  // AbortController ref to prevent race conditions when rapidly switching dates
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!selectedBranchId && (defaultBranchId || branches[0]?.id)) {
      setSelectedBranchId(defaultBranchId || branches[0]?.id || "");
    }
  }, [defaultBranchId, branches, selectedBranchId]);

  // Keep singleDate synced when user changes selectedDate from top calendar bar
  const handleSelectDate = useCallback((iso: string) => {
    if (!iso) return;
    setSelectedDate(iso);
    setSingleDate(iso);
    setDryRunConflicts(null);
    setPendingIntervals(null);
  }, []);

  const loadUpcomingBlocks = useCallback(async () => {
    if (!doctorId) return;
    setLoadingUpcoming(true);
    try {
      const fromIso = new Date(`${todayIso}T00:00:00+05:30`).toISOString();
      const qs = new URLSearchParams({ doctorId, fromDate: fromIso });
      if (selectedBranchId) qs.set("branchId", selectedBranchId);
      const res = await fetch(`/api/crm/schedules/blocks?${qs.toString()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        const rows: ActiveBlockItem[] = (data.blocks || []).sort(
          (a: ActiveBlockItem, b: ActiveBlockItem) =>
            new Date(a.startAt).getTime() - new Date(b.startAt).getTime()
        );
        setUpcomingBlocks(rows);
      }
    } catch {
      // Non-blocking secondary list
    } finally {
      setLoadingUpcoming(false);
    }
  }, [doctorId, selectedBranchId, todayIso]);

  const loadMatrix = useCallback(
    async (options?: { forceNetwork?: boolean }) => {
      if (!doctorId || !selectedDate) return;

      const cacheKey = makeMatrixCacheKey(doctorId, selectedDate, selectedBranchId);
      const cached = !options?.forceNetwork ? getCachedMatrix(cacheKey) : null;

      if (cached) {
        setMatrix(cached);
        setLoadingMatrix(false);
        setRevalidating(true);
      } else {
        setLoadingMatrix(true);
        setRevalidating(false);
      }
      setError(null);

      // Cancel any prior in-flight request
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const qs = new URLSearchParams({ date: selectedDate });
        if (selectedBranchId) qs.set("branchId", selectedBranchId);
        const res = await fetch(`/api/crm/doctors/${doctorId}/slots?${qs.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to load time slots");
        }
        if (controller.signal.aborted) return;

        setCachedMatrix(cacheKey, data);
        setMatrix(data);
        setSelectedSlots([]);
        onMatrixLoadedRef.current?.(data);

        // Silently prefetch tomorrow's slots once today loads so switching dates is instant
        if (selectedDate === todayIso) {
          const tomorrowIso = addDaysIso(todayIso, 1);
          const tomorrowKey = makeMatrixCacheKey(doctorId, tomorrowIso, selectedBranchId);
          if (!getCachedMatrix(tomorrowKey)) {
            const pqs = new URLSearchParams({ date: tomorrowIso });
            if (selectedBranchId) pqs.set("branchId", selectedBranchId);
            fetch(`/api/crm/doctors/${doctorId}/slots?${pqs.toString()}`, {
              cache: "no-store",
            })
              .then((r) => (r.ok ? r.json() : null))
              .then((d) => {
                if (d?.success) setCachedMatrix(tomorrowKey, d);
              })
              .catch(() => {});
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setError(err instanceof Error ? err.message : "Failed to load time slots");
      } finally {
        if (!controller.signal.aborted) {
          setLoadingMatrix(false);
          setRevalidating(false);
        }
      }
    },
    [doctorId, selectedDate, selectedBranchId]
  );

  useEffect(() => {
    void loadMatrix();
    const handleScheduleUpdated = () => {
      invalidateDoctorMatrixCache(doctorId);
      void loadMatrix({ forceNetwork: true });
    };
    window.addEventListener("hms-doctor-schedule-updated", handleScheduleUpdated);
    return () => {
      window.removeEventListener("hms-doctor-schedule-updated", handleScheduleUpdated);
      abortControllerRef.current?.abort();
    };
  }, [loadMatrix, doctorId]);

  // Only fetch upcoming blocks when the Upcoming tab is opened (or after a mutation)
  const upcomingLoadedRef = useRef(false);
  useEffect(() => {
    upcomingLoadedRef.current = false;
  }, [doctorId, selectedBranchId]);

  useEffect(() => {
    if (blocksTab === "upcoming" && !upcomingLoadedRef.current) {
      upcomingLoadedRef.current = true;
      void loadUpcomingBlocks();
    }
  }, [blocksTab, loadUpcomingBlocks]);

  // Silent refresh when returning to the browser tab
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void loadMatrix();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [loadMatrix]);

  const toggleSlotSelection = (timeSlot: string) => {
    setSelectedSlots((prev) =>
      prev.includes(timeSlot) ? prev.filter((s) => s !== timeSlot) : [...prev, timeSlot]
    );
  };

  const handleMarkSlotUnavailable = async (slot: SlotMatrixItem) => {
    if (!doctorId || !canManage) return;
    setMutatingId(slot.timeSlot);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/crm/schedules/blocks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          doctorId,
          branchId: selectedBranchId || null,
          startAt: slot.slotStart,
          endAt: slot.slotEnd,
          reason: `Blocked slot (${slot.timeSlot})`,
          dryRun: false,
          notifyAffectedPatients: notifyPatients,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not block slot");
      }
      invalidateAllDoctorCaches(doctorId);
      setFeedback(`Slot ${slot.timeSlot} marked unavailable.`);
      await Promise.all([loadMatrix({ forceNetwork: true }), loadUpcomingBlocks()]);
      onDataMutatedRef.current?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to block slot");
    } finally {
      setMutatingId(null);
    }
  };

  const handleBlockSelectedSlots = async () => {
    if (!doctorId || !canManage || selectedSlots.length === 0 || !matrix) return;
    setMutatingId("multi");
    setError(null);
    setFeedback(null);
    try {
      const slotMap = new Map(matrix.slots.map((s) => [s.timeSlot, s]));
      const chosen = selectedSlots
        .map((ts) => slotMap.get(ts))
        .filter((s): s is SlotMatrixItem => Boolean(s && s.status === "AVAILABLE"))
        .sort((a, b) => new Date(a.slotStart).getTime() - new Date(b.slotStart).getTime());

      if (chosen.length === 0) return;

      // Merge contiguous selected slots into minimal block intervals
      const merged: Array<{ startAt: string; endAt: string }> = [];
      for (const s of chosen) {
        const last = merged[merged.length - 1];
        if (last && new Date(last.endAt).getTime() === new Date(s.slotStart).getTime()) {
          last.endAt = s.slotEnd;
        } else {
          merged.push({ startAt: s.slotStart, endAt: s.slotEnd });
        }
      }

      const reason = multiReason.trim() || "Marked Unavailable";
      for (const interval of merged) {
        const res = await fetch("/api/crm/schedules/blocks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            doctorId,
            branchId: selectedBranchId || null,
            startAt: interval.startAt,
            endAt: interval.endAt,
            reason,
            dryRun: false,
            notifyAffectedPatients: notifyPatients,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to block selected slots");
        }
      }

      invalidateAllDoctorCaches(doctorId);
      setSelectedSlots([]);
      setFeedback(`${chosen.length} slot${chosen.length > 1 ? "s" : ""} marked unavailable.`);
      await Promise.all([loadMatrix({ forceNetwork: true }), loadUpcomingBlocks()]);
      onDataMutatedRef.current?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to block selected slots");
    } finally {
      setMutatingId(null);
    }
  };

  const handleUnblock = async (blockId: string, label?: string) => {
    if (!canManage) return;
    setMutatingId(blockId);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/crm/schedules/blocks?id=${blockId}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not remove block");
      }
      invalidateAllDoctorCaches(doctorId);
      setFeedback(`${label || "Block"} removed — slots are available again.`);
      await Promise.all([loadMatrix({ forceNetwork: true }), loadUpcomingBlocks()]);
      onDataMutatedRef.current?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove block");
    } finally {
      setMutatingId(null);
    }
  };

  const buildBlockIntervals = (): { intervals: BlockIntervalPayload[]; error?: string } => {
    const reasonText =
      blockReason.trim() ||
      (blockMode === "RANGE" ? "Out of Office / Leave" : "Doctor Unavailable");

    if (blockMode === "SINGLE") {
      if (!singleDate) {
        return { intervals: [], error: "Please select a date to block." };
      }
      if (singleTiming === "WINDOW" && blockStartTime >= blockEndTime) {
        return { intervals: [], error: "From Time must be earlier than To Time." };
      }
      const startLocal = singleTiming === "FULL_DAY" ? "00:00" : blockStartTime;
      const endLocal = singleTiming === "FULL_DAY" ? "23:59" : blockEndTime;
      return {
        intervals: [
          {
            startAt: new Date(`${singleDate}T${startLocal}:00+05:30`).toISOString(),
            endAt: new Date(`${singleDate}T${endLocal}:00+05:30`).toISOString(),
            reason: reasonText,
          },
        ],
      };
    }

    // RANGE mode
    if (!rangeFromDate || !rangeToDate) {
      return { intervals: [], error: "Please select both From Date and To Date." };
    }
    if (rangeFromDate > rangeToDate) {
      return { intervals: [], error: "From Date cannot be after To Date." };
    }

    const totalDays = countDaysInclusive(rangeFromDate, rangeToDate);
    if (totalDays > 60) {
      return { intervals: [], error: "Date range cannot exceed 60 days at once." };
    }

    if (rangeTiming === "FULL_DAYS") {
      return {
        intervals: [
          {
            startAt: new Date(`${rangeFromDate}T00:00:00+05:30`).toISOString(),
            endAt: new Date(`${rangeToDate}T23:59:00+05:30`).toISOString(),
            reason: reasonText,
          },
        ],
      };
    }

    if (rangeTiming === "CONTINUOUS") {
      const startDt = new Date(`${rangeFromDate}T${blockStartTime}:00+05:30`);
      const endDt = new Date(`${rangeToDate}T${blockEndTime}:00+05:30`);
      if (startDt >= endDt) {
        return {
          intervals: [],
          error: "End date & time must be strictly after start date & time.",
        };
      }
      return {
        intervals: [
          {
            startAt: startDt.toISOString(),
            endAt: endDt.toISOString(),
            reason: reasonText,
          },
        ],
      };
    }

    // DAILY_WINDOW: same time window on each day in [rangeFromDate, rangeToDate]
    if (blockStartTime >= blockEndTime) {
      return { intervals: [], error: "From Time must be earlier than To Time." };
    }
    if (totalDays > 31) {
      return {
        intervals: [],
        error: "Daily time-window blocks support up to 31 days at once.",
      };
    }
    const dates = enumerateDatesInclusive(rangeFromDate, rangeToDate, 31);
    return {
      intervals: dates.map((d) => ({
        startAt: new Date(`${d}T${blockStartTime}:00+05:30`).toISOString(),
        endAt: new Date(`${d}T${blockEndTime}:00+05:30`).toISOString(),
        reason: reasonText,
      })),
    };
  };

  const commitIntervals = async (intervals: BlockIntervalPayload[]) => {
    if (!doctorId || !canManage || intervals.length === 0) return;
    setMutatingId("range");
    setError(null);
    try {
      for (const payload of intervals) {
        const res = await fetch("/api/crm/schedules/blocks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            doctorId,
            branchId: selectedBranchId || null,
            startAt: payload.startAt,
            endAt: payload.endAt,
            reason: payload.reason,
            dryRun: false,
            notifyAffectedPatients: notifyPatients,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to save unavailability block");
        }
      }
      invalidateAllDoctorCaches(doctorId);
      setDryRunConflicts(null);
      setPendingIntervals(null);
      setFeedback(
        intervals.length > 1
          ? `${intervals.length} daily blocks saved and synced.`
          : "Unavailability block saved and synced across booking channels."
      );
      if (blockMode === "RANGE") {
        setBlocksTab("upcoming");
      }
      await Promise.all([loadMatrix({ forceNetwork: true }), loadUpcomingBlocks()]);
      onDataMutatedRef.current?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save block");
    } finally {
      setMutatingId(null);
    }
  };

  const handleSubmitBlockForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doctorId || !canManage) return;
    setError(null);
    setFeedback(null);

    const { intervals, error: validationError } = buildBlockIntervals();
    if (validationError || intervals.length === 0) {
      setError(validationError || "Please enter a valid date and time range.");
      return;
    }

    setMutatingId("range");
    try {
      // Dry-run conflict check across all intervals
      const allConflicts: DryRunConflict[] = [];
      const seenAppointmentIds = new Set<string>();

      for (const interval of intervals) {
        const dryRes = await fetch("/api/crm/schedules/blocks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            doctorId,
            branchId: selectedBranchId || null,
            startAt: interval.startAt,
            endAt: interval.endAt,
            reason: interval.reason,
            dryRun: true,
            notifyAffectedPatients: notifyPatients,
          }),
        });
        const dryData = await dryRes.json();
        if (!dryRes.ok) {
          throw new Error(dryData.error || "Failed to check appointment conflicts");
        }
        const found: DryRunConflict[] =
          dryData.conflicts || dryData.affectedAppointments || [];
        for (const c of found) {
          if (!seenAppointmentIds.has(c.appointmentId)) {
            seenAppointmentIds.add(c.appointmentId);
            allConflicts.push(c);
          }
        }
      }

      if (allConflicts.length > 0) {
        setDryRunConflicts(allConflicts);
        setPendingIntervals(intervals);
        return;
      }

      await commitIntervals(intervals);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to block availability");
    } finally {
      setMutatingId(null);
    }
  };

  const blockPreviewSummary = useMemo(() => {
    if (blockMode === "SINGLE") {
      const dateDisp = formatIsoToDDMMYYYY(singleDate);
      if (singleTiming === "FULL_DAY") {
        return `${dateDisp} · Full day (00:00 – 23:59)`;
      }
      return `${dateDisp} · ${blockStartTime} – ${blockEndTime}`;
    }
    const days = countDaysInclusive(rangeFromDate, rangeToDate);
    if (days <= 0) return "Select a valid date range";
    const fromDisp = formatIsoToDDMMYYYY(rangeFromDate);
    const toDisp = formatIsoToDDMMYYYY(rangeToDate);
    if (rangeTiming === "FULL_DAYS") {
      return `${days} day${days > 1 ? "s" : ""} · ${fromDisp} to ${toDisp} (All day)`;
    }
    if (rangeTiming === "CONTINUOUS") {
      return `${fromDisp} ${blockStartTime} → ${toDisp} ${blockEndTime}`;
    }
    return `${days} day${days > 1 ? "s" : ""} · ${blockStartTime} – ${blockEndTime} each day`;
  }, [
    blockMode,
    singleDate,
    singleTiming,
    rangeFromDate,
    rangeToDate,
    rangeTiming,
    blockStartTime,
    blockEndTime,
  ]);

  const visibleSlots = useMemo(() => {
    if (!matrix) return [];
    if (statusFilter === "ALL") return matrix.slots;
    return matrix.slots.filter((s) => s.status === statusFilter);
  }, [matrix, statusFilter]);

  const displayedBlocks =
    blocksTab === "selected" ? matrix?.activeBlocks ?? [] : upcomingBlocks;

  return (
    <div className="space-y-4">
      {/* Top Toolbar: 7-Day Date Strip, Custom Date, Branch & Refresh */}
      <Card className="border-slate-200/90 shadow-none">
        <CardContent className="p-4 space-y-3.5">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            {/* 7-day quick strip */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {quickDays.map((d) => {
                const isSelected = selectedDate === d.iso;
                return (
                  <button
                    key={d.iso}
                    type="button"
                    onClick={() => handleSelectDate(d.iso)}
                    className={cn(
                      "flex min-w-[60px] flex-col items-center rounded-lg border px-2.5 py-1.5 text-center transition-colors cursor-pointer",
                      isSelected
                        ? "border-blue-600 bg-blue-600 text-white"
                        : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                    )}
                  >
                    <span
                      className={cn(
                        "text-[10px] font-semibold uppercase tracking-wide",
                        isSelected ? "text-blue-100" : "text-slate-500"
                      )}
                    >
                      {d.dayLabel}
                    </span>
                    <span className="text-xs font-bold tabular-nums leading-tight mt-0.5">
                      {d.dateNum} {d.month}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Date Picker, Centre Select & Refresh */}
            <div className="flex flex-wrap items-end gap-2">
              <div className="w-[144px]">
                <Label className="mb-1 block text-[11px] font-medium text-slate-500">
                  Jump to Date
                </Label>
                <DateInputDDMMYYYY
                  value={selectedDate}
                  onChange={handleSelectDate}
                  className="h-8 text-xs"
                />
              </div>

              {branches.length > 0 && (
                <div className="min-w-[180px]">
                  <Label className="mb-1 block text-[11px] font-medium text-slate-500">
                    Centre
                  </Label>
                  <Select value={selectedBranchId} onValueChange={setSelectedBranchId}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="Select centre" />
                    </SelectTrigger>
                    <SelectContent>
                      {branches.map((b) => (
                        <SelectItem key={b.id} value={b.id}>
                          {b.code} — {b.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadMatrix({ forceNetwork: true })}
                disabled={loadingMatrix}
                className="h-8"
              >
                <RefreshCw
                  className={cn(
                    "h-3.5 w-3.5",
                    (loadingMatrix || revalidating) && "animate-spin"
                  )}
                />
                Refresh
              </Button>
            </div>
          </div>

          {/* Compact Filter Pills Bar */}
          {matrix && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { key: "ALL", label: "All Slots", count: matrix.summary.total, dot: "bg-slate-400" },
                    { key: "AVAILABLE", label: "Available", count: matrix.summary.available, dot: "bg-emerald-500" },
                    { key: "BOOKED", label: "Booked", count: matrix.summary.booked, dot: "bg-blue-600" },
                    { key: "BLOCKED", label: "Blocked", count: matrix.summary.blocked, dot: "bg-rose-500" },
                  ] as const
                ).map((item) => {
                  const active = statusFilter === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setStatusFilter(item.key)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer",
                        active
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      )}
                    >
                      <span
                        className={cn(
                          "h-1.5 w-1.5 rounded-full",
                          active ? "bg-white" : item.dot
                        )}
                      />
                      <span>{item.label}</span>
                      <span
                        className={cn(
                          "tabular-nums font-semibold",
                          active ? "text-slate-200" : "text-slate-500"
                        )}
                      >
                        {item.count}
                      </span>
                    </button>
                  );
                })}
                {matrix.summary.past > 0 && (
                  <span className="ml-1 text-xs text-slate-400 tabular-nums">
                    · {matrix.summary.past} past
                  </span>
                )}
              </div>

              {matrix.effectiveDurationMinutes > 0 && (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-slate-600 tabular-nums">
                    {matrix.effectiveDurationMinutes} min / slot
                  </span>
                  <Link
                    href={`/staff/doctors/${doctorId}?tab=schedule`}
                    className="text-[11px] font-semibold text-blue-600 hover:text-blue-700 hover:underline"
                  >
                    Edit Slot Setup
                  </Link>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Inline Feedback / Error Alerts */}
      {feedback && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/80 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{feedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="rounded p-0.5 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
            aria-label="Dismiss message"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {error && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50/80 px-3.5 py-2.5 text-xs font-medium text-rose-700">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => void loadMatrix({ forceNetwork: true })}
              className="border-rose-200 text-rose-700 hover:bg-rose-100"
            >
              Retry
            </Button>
            <button
              type="button"
              onClick={() => setError(null)}
              className="rounded p-0.5 text-rose-600 hover:bg-rose-100 cursor-pointer"
              aria-label="Dismiss error"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Multi-Select Action Bar */}
      {canManage && selectedSlots.length > 0 && (
        <div className="flex flex-col gap-2.5 rounded-xl border border-slate-300 bg-slate-900 px-4 py-3 text-white sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <Badge className="bg-blue-600 text-white border-transparent tabular-nums">
              {selectedSlots.length} selected
            </Badge>
            <Input
              type="text"
              value={multiReason}
              onChange={(e) => setMultiReason(e.target.value)}
              placeholder="Reason for blocking..."
              className="h-8 w-60 border-slate-700 bg-slate-800 text-xs text-white placeholder:text-slate-400 focus-visible:ring-blue-500"
            />
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setSelectedSlots([])}
              className="text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              Clear
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={mutatingId === "multi"}
              onClick={handleBlockSelectedSlots}
            >
              <Ban className="h-3.5 w-3.5" />
              {mutatingId === "multi"
                ? "Blocking..."
                : `Block ${selectedSlots.length} Slot${selectedSlots.length > 1 ? "s" : ""}`}
            </Button>
          </div>
        </div>
      )}

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
        {/* LEFT (8 cols): Clean Slot Matrix */}
        <Card className="border-slate-200/90 shadow-none lg:col-span-8">
          <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
            <div>
              <CardTitle className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Clock className="h-4 w-4 text-slate-500" />
                <span>Time Slots</span>
                <span className="font-normal text-slate-400">·</span>
                <span className="font-medium text-slate-600 tabular-nums">
                  {formatIsoToDDMMYYYY(selectedDate)}
                </span>
              </CardTitle>
              <CardDescription className="mt-0.5 text-xs">
                {canManage
                  ? "Click available slots to select in bulk, or block/reopen individual slots."
                  : "Live schedule of available, booked, and blocked slots."}
              </CardDescription>
            </div>
            {revalidating && (
              <span className="text-[11px] font-medium text-slate-400">Updating…</span>
            )}
          </CardHeader>

          <CardContent className="pt-4">
            {loadingMatrix ? (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {Array.from({ length: 12 }).map((_, i) => (
                  <Skeleton key={i} className="h-[88px] rounded-xl" />
                ))}
              </div>
            ) : !matrix || visibleSlots.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-6 py-12 text-center">
                <Calendar className="h-7 w-7 text-slate-300" />
                <p className="mt-2.5 text-sm font-semibold text-slate-800">
                  {statusFilter === "ALL"
                    ? `No slots scheduled on ${formatIsoToDDMMYYYY(selectedDate)}`
                    : `No ${statusFilter.toLowerCase()} slots on ${formatIsoToDDMMYYYY(selectedDate)}`}
                </p>
                {matrix?.unavailableReason && statusFilter === "ALL" ? (
                  <p className="mt-1 max-w-sm text-xs text-slate-500">
                    {matrix.unavailableReason}
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-slate-500">
                    Choose another date or adjust the weekly schedule template.
                  </p>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3">
                {visibleSlots.map((slot) => {
                  const isBusy =
                    mutatingId === slot.timeSlot || mutatingId === slot.block?.id;
                  const isChecked = selectedSlots.includes(slot.timeSlot);

                  if (slot.status === "AVAILABLE") {
                    return (
                      <div
                        key={slot.timeSlot}
                        className={cn(
                          "group flex flex-col justify-between rounded-xl border bg-white p-3 transition-colors",
                          isChecked
                            ? "border-blue-600 bg-blue-50/40 ring-1 ring-blue-600/20"
                            : "border-slate-200 hover:border-slate-300"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            disabled={!canManage}
                            onClick={() => canManage && toggleSlotSelection(slot.timeSlot)}
                            className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900 tabular-nums cursor-pointer disabled:cursor-default"
                          >
                            {canManage && (
                              <span
                                className={cn(
                                  "flex h-4 w-4 items-center justify-center rounded border transition-colors",
                                  isChecked
                                    ? "border-blue-600 bg-blue-600 text-white"
                                    : "border-slate-300 bg-white group-hover:border-slate-400"
                                )}
                              >
                                {isChecked && <Check className="h-3 w-3 stroke-[3]" />}
                              </span>
                            )}
                            <span>{slot.timeSlot}</span>
                          </button>
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            Open
                          </span>
                        </div>

                        {canManage && (
                          <div className="mt-3 pt-2 border-t border-slate-100">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleMarkSlotUnavailable(slot)}
                              className="inline-flex w-full items-center justify-center gap-1 rounded-md py-1 text-[11px] font-medium text-slate-600 transition-colors hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50 cursor-pointer"
                            >
                              <Ban className="h-3 w-3" />
                              {isBusy ? "Blocking…" : "Block slot"}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  }

                  if (slot.status === "BOOKED" && slot.appointment) {
                    return (
                      <div
                        key={slot.timeSlot}
                        className="flex flex-col justify-between rounded-xl border border-blue-200/80 bg-blue-50/30 p-3"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-xs font-semibold text-slate-900 tabular-nums">
                              {slot.timeSlot}
                            </span>
                            <Badge variant="info" className="px-2 py-0 text-[10px]">
                              Booked
                            </Badge>
                          </div>
                          <p className="mt-1.5 truncate text-xs font-semibold text-slate-900">
                            {slot.appointment.tokenNumber
                              ? `#${slot.appointment.tokenNumber} · `
                              : ""}
                            {slot.appointment.patientName}
                          </p>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500">
                            {slot.appointment.branchCode && (
                              <span className="inline-flex items-center gap-0.5 font-medium text-slate-600">
                                <Building2 className="h-2.5 w-2.5" />
                                {slot.appointment.branchCode}
                              </span>
                            )}
                            <span className="capitalize">
                              {slot.appointment.status.replace(/_/g, " ")}
                            </span>
                          </div>
                        </div>

                        <div className="mt-2.5 pt-2 border-t border-blue-100/80">
                          <Link
                            href={`/copilot?patientId=${slot.appointment.patientId}&appointmentId=${slot.appointment.id}`}
                            className="inline-flex w-full items-center justify-center gap-1 rounded-md py-1 text-[11px] font-medium text-blue-700 transition-colors hover:bg-blue-100/60"
                          >
                            <span>Open consultation</span>
                            <ArrowUpRight className="h-3 w-3" />
                          </Link>
                        </div>
                      </div>
                    );
                  }

                  if (slot.status === "BLOCKED" && slot.block) {
                    return (
                      <div
                        key={slot.timeSlot}
                        className="flex flex-col justify-between rounded-xl border border-rose-200/80 bg-rose-50/30 p-3"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-xs font-semibold text-slate-900 tabular-nums">
                              {slot.timeSlot}
                            </span>
                            <Badge variant="destructive" className="px-2 py-0 text-[10px]">
                              {slot.block.createdVia === "WHATSAPP" ? "WhatsApp" : "Blocked"}
                            </Badge>
                          </div>
                          <p className="mt-1.5 line-clamp-2 text-[11px] text-slate-600">
                            {slot.block.reason || "Unavailable"}
                          </p>
                        </div>

                        {canManage && (
                          <div className="mt-2.5 pt-2 border-t border-rose-100/80">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleUnblock(slot.block!.id, slot.timeSlot)}
                              className="inline-flex w-full items-center justify-center gap-1 rounded-md py-1 text-[11px] font-medium text-emerald-700 transition-colors hover:bg-emerald-50 disabled:opacity-50 cursor-pointer"
                            >
                              <Unlock className="h-3 w-3" />
                              {isBusy ? "Reopening…" : "Reopen slot"}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  }

                  return (
                    <div
                      key={slot.timeSlot}
                      className="flex flex-col justify-between rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-slate-400"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium tabular-nums">
                          {slot.timeSlot}
                        </span>
                        <span className="text-[10px] font-medium">Past</span>
                      </div>
                      <p className="mt-3 text-[11px]">Elapsed</p>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* RIGHT (4 cols): Flexible Date/Time Blocker + Active & Upcoming Blocks */}
        <div className="space-y-4 lg:col-span-4">
          {canManage && (
            <Card className="border-slate-200/90 shadow-none">
              <CardHeader className="border-b border-slate-100 pb-3">
                <CardTitle className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <CalendarRange className="h-4 w-4 text-slate-500" />
                  Block Availability
                </CardTitle>
                <CardDescription className="text-xs">
                  Block a specific time window on one date or across a date range.
                </CardDescription>
              </CardHeader>

              <CardContent className="pt-4">
                <form onSubmit={handleSubmitBlockForm} className="space-y-3.5">
                  {/* Segmented Mode Toggle: Single Date vs Date Range */}
                  <div className="grid grid-cols-2 rounded-lg bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setBlockMode("SINGLE");
                        setDryRunConflicts(null);
                        setPendingIntervals(null);
                      }}
                      className={cn(
                        "flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition-all cursor-pointer",
                        blockMode === "SINGLE"
                          ? "bg-white text-slate-900 shadow-2xs"
                          : "text-slate-600 hover:text-slate-900"
                      )}
                    >
                      <CalendarClock className="h-3.5 w-3.5" />
                      Single Date
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBlockMode("RANGE");
                        setDryRunConflicts(null);
                        setPendingIntervals(null);
                      }}
                      className={cn(
                        "flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition-all cursor-pointer",
                        blockMode === "RANGE"
                          ? "bg-white text-slate-900 shadow-2xs"
                          : "text-slate-600 hover:text-slate-900"
                      )}
                    >
                      <CalendarRange className="h-3.5 w-3.5" />
                      Date Range
                    </button>
                  </div>

                  {/* SINGLE DATE INPUTS */}
                  {blockMode === "SINGLE" ? (
                    <div className="space-y-3">
                      <div>
                        <Label className="mb-1 block text-xs text-slate-600">Date</Label>
                        <DateInputDDMMYYYY
                          value={singleDate}
                          onChange={(iso) => {
                            setSingleDate(iso);
                            setDryRunConflicts(null);
                          }}
                          className="h-9 text-xs"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSingleTiming("WINDOW")}
                          className={cn(
                            "rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                            singleTiming === "WINDOW"
                              ? "border-blue-600 bg-blue-50 text-blue-700"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                          )}
                        >
                          Specific Time
                        </button>
                        <button
                          type="button"
                          onClick={() => setSingleTiming("FULL_DAY")}
                          className={cn(
                            "rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                            singleTiming === "FULL_DAY"
                              ? "border-blue-600 bg-blue-50 text-blue-700"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                          )}
                        >
                          Full Day
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* DATE RANGE INPUTS */
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <Label className="mb-1 block text-xs text-slate-600">
                            From Date
                          </Label>
                          <DateInputDDMMYYYY
                            value={rangeFromDate}
                            onChange={(iso) => {
                              setRangeFromDate(iso);
                              if (iso > rangeToDate) {
                                setRangeToDate(iso);
                              }
                              setDryRunConflicts(null);
                            }}
                            className="h-9 text-xs"
                          />
                        </div>
                        <div>
                          <Label className="mb-1 block text-xs text-slate-600">
                            To Date
                          </Label>
                          <DateInputDDMMYYYY
                            value={rangeToDate}
                            min={rangeFromDate}
                            onChange={(iso) => {
                              setRangeToDate(iso);
                              setDryRunConflicts(null);
                            }}
                            className="h-9 text-xs"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            { id: "FULL_DAYS", label: "All Day" },
                            { id: "CONTINUOUS", label: "Start → End" },
                            { id: "DAILY_WINDOW", label: "Daily Hours" },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setRangeTiming(opt.id)}
                            className={cn(
                              "rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer",
                              rangeTiming === opt.id
                                ? "border-blue-600 bg-blue-50 text-blue-700"
                                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                            )}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* TIME INPUTS (shown whenever not full-day) */}
                  {((blockMode === "SINGLE" && singleTiming === "WINDOW") ||
                    (blockMode === "RANGE" && rangeTiming !== "FULL_DAYS")) && (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <Label className="mb-1 block text-xs text-slate-600">
                            {blockMode === "RANGE" && rangeTiming === "CONTINUOUS"
                              ? "Start Date Time"
                              : "From Time"}
                          </Label>
                          <Input
                            type="time"
                            value={blockStartTime}
                            onChange={(e) => setBlockStartTime(e.target.value)}
                            className="h-9 text-xs tabular-nums"
                          />
                        </div>
                        <div>
                          <Label className="mb-1 block text-xs text-slate-600">
                            {blockMode === "RANGE" && rangeTiming === "CONTINUOUS"
                              ? "End Date Time"
                              : "To Time"}
                          </Label>
                          <Input
                            type="time"
                            value={blockEndTime}
                            onChange={(e) => setBlockEndTime(e.target.value)}
                            className="h-9 text-xs tabular-nums"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1">
                        {TIME_PRESETS.map((p) => (
                          <button
                            key={p.label}
                            type="button"
                            onClick={() => {
                              setBlockStartTime(p.start);
                              setBlockEndTime(p.end);
                            }}
                            className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
                          >
                            {p.label} ({p.start}–{p.end})
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Reason */}
                  <div>
                    <Label className="mb-1 block text-xs text-slate-600">Reason</Label>
                    <Input
                      type="text"
                      value={blockReason}
                      onChange={(e) => setBlockReason(e.target.value)}
                      placeholder="e.g., OT / Surgery, Leave, Conference"
                      className="h-9 text-xs"
                    />
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {PRESET_REASONS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setBlockReason(preset)}
                          className={cn(
                            "rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer",
                            blockReason === preset
                              ? "border-slate-800 bg-slate-800 text-white"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                          )}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Summary Preview */}
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                    <span className="font-medium text-slate-500">Blocking: </span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {blockPreviewSummary}
                    </span>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notifyPatients}
                      onChange={(e) => setNotifyPatients(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    Notify affected patients via WhatsApp if booked
                  </label>

                  <Button
                    type="submit"
                    variant="destructive"
                    className="w-full"
                    disabled={mutatingId === "range"}
                  >
                    <Ban className="h-3.5 w-3.5" />
                    {mutatingId === "range"
                      ? "Checking conflicts…"
                      : blockMode === "RANGE"
                      ? "Block Date Range"
                      : singleTiming === "FULL_DAY"
                      ? "Block Full Day"
                      : "Block Time Window"}
                  </Button>

                  {/* Dry-Run Conflict Confirmation */}
                  {dryRunConflicts &&
                    dryRunConflicts.length > 0 &&
                    pendingIntervals && (
                      <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                          <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0" />
                          <span>
                            {dryRunConflicts.length} Booked Appointment
                            {dryRunConflicts.length > 1 ? "s" : ""} Overlap
                          </span>
                        </div>
                        <ul className="max-h-28 overflow-y-auto space-y-1 text-xs text-amber-900">
                          {dryRunConflicts.map((c) => (
                            <li key={c.appointmentId} className="truncate">
                              • <strong>{c.patientName}</strong>
                              {c.appointmentDate
                                ? ` · ${formatIsoToDDMMYYYY(c.appointmentDate)}`
                                : ""}
                              {c.timeSlot ? ` at ${c.timeSlot}` : ""}
                            </li>
                          ))}
                        </ul>
                        <div className="flex items-center gap-2 pt-1">
                          <Button
                            type="button"
                            size="sm"
                            disabled={mutatingId === "range"}
                            onClick={() => void commitIntervals(pendingIntervals)}
                            className="flex-1 bg-amber-600 hover:bg-amber-700 text-white"
                          >
                            Confirm &amp; Block
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setDryRunConflicts(null);
                              setPendingIntervals(null);
                            }}
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    )}
                </form>
              </CardContent>
            </Card>
          )}

          {/* Active & Upcoming Blocks Card */}
          <Card className="border-slate-200/90 shadow-none">
            <CardHeader className="border-b border-slate-100 pb-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-sm font-semibold text-slate-900">
                  Scheduled Blocks
                </CardTitle>
                <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-medium">
                  <button
                    type="button"
                    onClick={() => setBlocksTab("selected")}
                    className={cn(
                      "rounded-md px-2 py-1 transition-colors cursor-pointer",
                      blocksTab === "selected"
                        ? "bg-white text-slate-900 shadow-2xs"
                        : "text-slate-500 hover:text-slate-800"
                    )}
                  >
                    Day ({matrix?.activeBlocks.length ?? 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => setBlocksTab("upcoming")}
                    className={cn(
                      "rounded-md px-2 py-1 transition-colors cursor-pointer",
                      blocksTab === "upcoming"
                        ? "bg-white text-slate-900 shadow-2xs"
                        : "text-slate-500 hover:text-slate-800"
                    )}
                  >
                    Upcoming ({upcomingBlocks.length})
                  </button>
                </div>
              </div>
            </CardHeader>

            <CardContent className="pt-3.5">
              {blocksTab === "upcoming" && loadingUpcoming ? (
                <div className="space-y-2">
                  <Skeleton className="h-14 rounded-lg" />
                  <Skeleton className="h-14 rounded-lg" />
                </div>
              ) : displayedBlocks.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-500">
                  {blocksTab === "selected"
                    ? `No blocks on ${formatIsoToDDMMYYYY(selectedDate)}.`
                    : "No upcoming unavailability blocks."}
                </p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
                  {displayedBlocks.map((b) => (
                    <div
                      key={b.id}
                      className="flex items-start justify-between gap-2.5 rounded-lg border border-slate-200 bg-slate-50/50 p-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 tabular-nums">
                          {formatBlockWindow(b.startAt, b.endAt)}
                        </p>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          {b.reason && (
                            <p className="truncate text-[11px] text-slate-600">
                              {b.reason}
                            </p>
                          )}
                          {b.createdVia === "WHATSAPP" && (
                            <Badge variant="secondary" className="px-1.5 py-0 text-[9px]">
                              WhatsApp
                            </Badge>
                          )}
                        </div>
                      </div>
                      {canManage && (
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={mutatingId === b.id}
                          onClick={() => void handleUnblock(b.id)}
                          className="shrink-0 text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700"
                        >
                          {mutatingId === b.id ? "…" : "Unblock"}
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
