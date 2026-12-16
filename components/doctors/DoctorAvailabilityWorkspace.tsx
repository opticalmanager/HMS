"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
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
  UserCheck,
  Sparkles,
  CheckSquare,
  Square,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { invalidateSwrCache } from "@/lib/client-swr";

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

const PRESET_REASONS = [
  "OT / Surgery",
  "Leave / Out of Office",
  "Outstation Clinic",
  "Lunch / Personal Break",
  "Conference / CME",
];

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function buildNextDays(count: number): Array<{ iso: string; label: string; sub: string }> {
  const result: Array<{ iso: string; label: string; sub: string }> = [];
  const base = new Date();
  for (let i = 0; i < count; i++) {
    const dt = new Date(base);
    dt.setDate(base.getDate() + i);
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, "0");
    const d = String(dt.getDate()).padStart(2, "0");
    const iso = `${y}-${m}-${d}`;
    const label =
      i === 0
        ? "Today"
        : i === 1
        ? "Tomorrow"
        : dt.toLocaleDateString("en-IN", { weekday: "short" });
    const sub = dt.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
    result.push({ iso, label, sub });
  }
  return result;
}

function invalidateAllDoctorCaches() {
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
  onDataMutated?: () => void;
  onMatrixLoaded?: (matrix: SlotMatrixResponse) => void;
}

export function DoctorAvailabilityWorkspace({
  doctorId,
  branches,
  defaultBranchId,
  canManage = true,
  onDataMutated,
  onMatrixLoaded,
}: DoctorAvailabilityWorkspaceProps) {
  const [selectedDate, setSelectedDate] = useState<string>(getLocalTodayIso());
  const [selectedBranchId, setSelectedBranchId] = useState<string>(
    defaultBranchId || branches[0]?.id || ""
  );

  const [matrix, setMatrix] = useState<SlotMatrixResponse | null>(null);
  const [loadingMatrix, setLoadingMatrix] = useState(false);
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Multi-slot selection state
  const [selectedSlots, setSelectedSlots] = useState<string[]>([]);
  const [multiReason, setMultiReason] = useState("Doctor Unavailable / Busy");

  // Range / Full-Day Block Form
  const [blockStartTime, setBlockStartTime] = useState("09:00");
  const [blockEndTime, setBlockEndTime] = useState("13:00");
  const [blockReason, setBlockReason] = useState("Doctor Unavailable / Busy");
  const [notifyPatients, setNotifyPatients] = useState(true);
  const [dryRunConflicts, setDryRunConflicts] = useState<DryRunConflict[] | null>(null);
  const [pendingRangePayload, setPendingRangePayload] = useState<{
    startAt: string;
    endAt: string;
    reason: string;
  } | null>(null);

  // Filter slot status view
  const [statusFilter, setStatusFilter] = useState<"ALL" | "AVAILABLE" | "BOOKED" | "BLOCKED">(
    "ALL"
  );

  useEffect(() => {
    if (!selectedBranchId && (defaultBranchId || branches[0]?.id)) {
      setSelectedBranchId(defaultBranchId || branches[0]?.id || "");
    }
  }, [defaultBranchId, branches, selectedBranchId]);

  const quickDays = useMemo(() => buildNextDays(7), []);

  const loadMatrix = useCallback(async () => {
    if (!doctorId || !selectedDate) return;
    setLoadingMatrix(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ date: selectedDate });
      if (selectedBranchId) qs.set("branchId", selectedBranchId);
      const res = await fetch(`/api/crm/doctors/${doctorId}/slots?${qs.toString()}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to load slot matrix");
      }
      setMatrix(data);
      setSelectedSlots([]);
      onMatrixLoaded?.(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load slot matrix");
    } finally {
      setLoadingMatrix(false);
    }
  }, [doctorId, selectedDate, selectedBranchId, onMatrixLoaded]);

  useEffect(() => {
    loadMatrix();
  }, [loadMatrix]);

  // Auto-refresh on window focus so changes from Appointment Booking or Hermes Agent reflect instantly
  useEffect(() => {
    const handleFocus = () => {
      if (document.visibilityState === "visible") {
        void loadMatrix();
      }
    };
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleFocus);
    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleFocus);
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
          reason: `Marked unavailable (${slot.timeSlot})`,
          dryRun: false,
          notifyAffectedPatients: notifyPatients,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not mark slot unavailable");
      }
      invalidateAllDoctorCaches();
      setFeedback(
        `Slot ${slot.timeSlot} marked Not Available — synced across Booking, CRM & Hermes Agent.`
      );
      await loadMatrix();
      onDataMutated?.();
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

      invalidateAllDoctorCaches();
      setSelectedSlots([]);
      setFeedback(
        `${chosen.length} selected slot(s) marked Not Available across all channels.`
      );
      await loadMatrix();
      onDataMutated?.();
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
      invalidateAllDoctorCaches();
      setFeedback(
        `${label || "Time range"} is now Available again across Booking, CRM & Hermes Agent.`
      );
      await loadMatrix();
      onDataMutated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to unblock slot");
    } finally {
      setMutatingId(null);
    }
  };

  const commitRangeBlock = async (payload: {
    startAt: string;
    endAt: string;
    reason: string;
  }) => {
    if (!doctorId || !canManage) return;
    setMutatingId("range");
    setError(null);
    try {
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
      invalidateAllDoctorCaches();
      setDryRunConflicts(null);
      setPendingRangePayload(null);
      setFeedback(
        "Unavailability saved and propagated instantly across Booking, Walk-In & WhatsApp Agent."
      );
      await loadMatrix();
      onDataMutated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save block");
    } finally {
      setMutatingId(null);
    }
  };

  const submitRangeBlock = async (fullDay: boolean) => {
    if (!doctorId || !canManage) return;
    setError(null);
    setFeedback(null);

    if (!fullDay && blockStartTime >= blockEndTime) {
      setError("From Time must be earlier than To Time.");
      return;
    }

    const startLocal = fullDay ? "00:00" : blockStartTime;
    const endLocal = fullDay ? "23:59" : blockEndTime;
    const startIso = new Date(`${selectedDate}T${startLocal}:00+05:30`).toISOString();
    const endIso = new Date(`${selectedDate}T${endLocal}:00+05:30`).toISOString();
    const reasonText =
      blockReason.trim() || (fullDay ? "Full Day Unavailable" : "Marked Busy");

    setMutatingId("range");
    try {
      const dryRes = await fetch("/api/crm/schedules/blocks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          doctorId,
          branchId: selectedBranchId || null,
          startAt: startIso,
          endAt: endIso,
          reason: reasonText,
          dryRun: true,
          notifyAffectedPatients: notifyPatients,
        }),
      });
      const dryData = await dryRes.json();
      if (!dryRes.ok) {
        throw new Error(dryData.error || "Failed to preview block");
      }

      const conflicts: DryRunConflict[] =
        dryData.conflicts || dryData.affectedAppointments || [];
      if (conflicts.length > 0) {
        setDryRunConflicts(conflicts);
        setPendingRangePayload({
          startAt: startIso,
          endAt: endIso,
          reason: reasonText,
        });
        return;
      }

      await commitRangeBlock({
        startAt: startIso,
        endAt: endIso,
        reason: reasonText,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to block range");
    } finally {
      setMutatingId(null);
    }
  };

  const visibleSlots = useMemo(() => {
    if (!matrix) return [];
    if (statusFilter === "ALL") return matrix.slots;
    return matrix.slots.filter((s) => s.status === statusFilter);
  }, [matrix, statusFilter]);

  return (
    <div className="space-y-4">
      {/* Date & Branch Selector Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3.5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Quick 7-day strip */}
          <div className="flex flex-wrap items-center gap-1.5">
            {quickDays.map((d) => (
              <button
                key={d.iso}
                type="button"
                onClick={() => {
                  setSelectedDate(d.iso);
                  setDryRunConflicts(null);
                }}
                className={cn(
                  "flex flex-col items-center rounded-lg border px-3 py-1.5 text-center transition",
                  selectedDate === d.iso
                    ? "border-blue-600 bg-blue-600 text-white shadow-xs"
                    : "border-slate-200 bg-slate-50/60 text-slate-700 hover:border-slate-300 hover:bg-slate-100"
                )}
              >
                <span className="text-[11px] font-bold">{d.label}</span>
                <span
                  className={cn(
                    "text-[10px] tabular-nums",
                    selectedDate === d.iso ? "text-blue-100" : "text-slate-500"
                  )}
                >
                  {d.sub}
                </span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-end gap-2.5">
            <div>
              <label className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Custom Date
              </label>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  setSelectedDate(e.target.value);
                  setDryRunConflicts(null);
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
              />
            </div>

            {branches.length > 0 && (
              <div>
                <label className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Centre Schedule
                </label>
                <select
                  value={selectedBranchId}
                  onChange={(e) => setSelectedBranchId(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={loadMatrix}
              disabled={loadingMatrix}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loadingMatrix && "animate-spin")} />
              Refresh
            </button>
          </div>
        </div>

        {/* Summary Strip (Interactive Filters) */}
        {matrix && (
          <div className="grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-3 sm:grid-cols-5">
            <button
              type="button"
              onClick={() => setStatusFilter("ALL")}
              className={cn(
                "rounded-lg border px-3 py-2 text-left transition",
                statusFilter === "ALL"
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-200 bg-slate-50 text-slate-900 hover:bg-slate-100"
              )}
            >
              <p
                className={cn(
                  "text-[10px] font-semibold uppercase",
                  statusFilter === "ALL" ? "text-slate-300" : "text-slate-500"
                )}
              >
                Total Slots
              </p>
              <p className="text-base font-bold tabular-nums">{matrix.summary.total}</p>
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("AVAILABLE")}
              className={cn(
                "rounded-lg border px-3 py-2 text-left transition",
                statusFilter === "AVAILABLE"
                  ? "border-emerald-600 bg-emerald-600 text-white"
                  : "border-emerald-200 bg-emerald-50/70 text-emerald-700 hover:bg-emerald-100/70"
              )}
            >
              <p
                className={cn(
                  "text-[10px] font-semibold uppercase",
                  statusFilter === "AVAILABLE" ? "text-emerald-100" : "text-emerald-700"
                )}
              >
                Available
              </p>
              <p className="text-base font-bold tabular-nums">{matrix.summary.available}</p>
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("BOOKED")}
              className={cn(
                "rounded-lg border px-3 py-2 text-left transition",
                statusFilter === "BOOKED"
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-blue-200 bg-blue-50/70 text-blue-700 hover:bg-blue-100/70"
              )}
            >
              <p
                className={cn(
                  "text-[10px] font-semibold uppercase",
                  statusFilter === "BOOKED" ? "text-blue-100" : "text-blue-700"
                )}
              >
                Booked
              </p>
              <p className="text-base font-bold tabular-nums">{matrix.summary.booked}</p>
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("BLOCKED")}
              className={cn(
                "rounded-lg border px-3 py-2 text-left transition",
                statusFilter === "BLOCKED"
                  ? "border-rose-600 bg-rose-600 text-white"
                  : "border-rose-200 bg-rose-50/70 text-rose-700 hover:bg-rose-100/70"
              )}
            >
              <p
                className={cn(
                  "text-[10px] font-semibold uppercase",
                  statusFilter === "BLOCKED" ? "text-rose-100" : "text-rose-700"
                )}
              >
                Not Available
              </p>
              <p className="text-base font-bold tabular-nums">{matrix.summary.blocked}</p>
            </button>
            <div className="rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase text-slate-500">
                Past / Elapsed
              </p>
              <p className="text-base font-bold text-slate-600 tabular-nums">
                {matrix.summary.past}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Feedback / Error Banners */}
      {feedback && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{feedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-emerald-700 hover:text-emerald-900"
          >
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
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-rose-600 hover:text-rose-900"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Multi-Select Bulk Action Bar */}
      {canManage && selectedSlots.length > 0 && (
        <div className="flex flex-col gap-2.5 rounded-xl border border-rose-200 bg-rose-50/80 p-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-rose-600 px-2.5 py-0.5 text-[11px] font-bold text-white tabular-nums">
              {selectedSlots.length} selected
            </span>
            <input
              type="text"
              value={multiReason}
              onChange={(e) => setMultiReason(e.target.value)}
              placeholder="Reason for blocking selected slots..."
              className="w-60 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-xs text-slate-800 focus:border-rose-400 focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedSlots([])}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Clear
            </button>
            <button
              type="button"
              disabled={mutatingId === "multi"}
              onClick={handleBlockSelectedSlots}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              <Ban className="h-3.5 w-3.5" />
              {mutatingId === "multi"
                ? "Blocking..."
                : `Block ${selectedSlots.length} Slot${selectedSlots.length > 1 ? "s" : ""}`}
            </button>
          </div>
        </div>
      )}

      {/* Main 2-Column Layout: Slot Matrix + Range/Full-Day Block Controls */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* LEFT: Full Date-Wise Slot Matrix */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Clock className="h-4 w-4 text-blue-600" />
                Date-Wise Time Slots ({selectedDate})
                {matrix?.effectiveDurationMinutes ? (
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 tabular-nums">
                    {matrix.effectiveDurationMinutes} min / slot
                  </span>
                ) : null}
              </h2>
              <p className="text-[11px] text-slate-500">
                {canManage
                  ? "Select multiple slots or click Mark Unavailable to block, or Mark Available to reopen a blocked slot."
                  : "Live view of available, booked, and blocked consultation slots."}
              </p>
            </div>
          </div>

          <div className="mt-4">
            {loadingMatrix ? (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                  <div key={i} className="h-20 animate-pulse rounded-lg bg-slate-100" />
                ))}
              </div>
            ) : !matrix || visibleSlots.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
                <Calendar className="mx-auto h-8 w-8 text-slate-300" />
                <p className="mt-2 text-sm font-semibold text-slate-800">
                  {statusFilter === "ALL"
                    ? `No scheduled slots on ${selectedDate}`
                    : `No ${statusFilter.toLowerCase()} slots on ${selectedDate}`}
                </p>
                {matrix?.unavailableReason && statusFilter === "ALL" && (
                  <p className="mt-1 text-xs text-slate-500">{matrix.unavailableReason}</p>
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
                          "flex flex-col justify-between rounded-xl border p-3 transition",
                          isChecked
                            ? "border-rose-400 bg-rose-50/40 ring-1 ring-rose-300"
                            : "border-emerald-200 bg-emerald-50/50 hover:border-emerald-300"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            disabled={!canManage}
                            onClick={() => canManage && toggleSlotSelection(slot.timeSlot)}
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 tabular-nums"
                          >
                            {canManage ? (
                              isChecked ? (
                                <CheckSquare className="h-3.5 w-3.5 text-rose-600" />
                              ) : (
                                <Square className="h-3.5 w-3.5 text-emerald-600" />
                              )
                            ) : null}
                            {slot.timeSlot}
                          </button>
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                            Available
                          </span>
                        </div>
                        {canManage && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleMarkSlotUnavailable(slot)}
                            className="mt-2.5 inline-flex w-full items-center justify-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-50 disabled:opacity-50"
                          >
                            <Ban className="h-3 w-3" />
                            {isBusy ? "Blocking..." : "Mark Unavailable"}
                          </button>
                        )}
                      </div>
                    );
                  }

                  if (slot.status === "BOOKED" && slot.appointment) {
                    return (
                      <div
                        key={slot.timeSlot}
                        className="flex flex-col justify-between rounded-xl border border-blue-200 bg-blue-50/60 p-3"
                      >
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-900 tabular-nums">
                              {slot.timeSlot}
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-semibold text-blue-800">
                              <UserCheck className="h-2.5 w-2.5" />
                              Booked
                            </span>
                          </div>
                          <p className="mt-1.5 truncate text-xs font-semibold text-slate-900">
                            {slot.appointment.tokenNumber
                              ? `#${slot.appointment.tokenNumber} · `
                              : ""}
                            {slot.appointment.patientName}
                          </p>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-600">
                            {slot.appointment.branchCode && (
                              <span className="inline-flex items-center gap-0.5 font-semibold text-blue-700">
                                <Building2 className="h-2.5 w-2.5" />
                                {slot.appointment.branchCode}
                              </span>
                            )}
                            <span className="capitalize">
                              {slot.appointment.status.replace(/_/g, " ")}
                            </span>
                          </div>
                        </div>
                        <Link
                          href={`/copilot?patientId=${slot.appointment.patientId}&appointmentId=${slot.appointment.id}`}
                          className="mt-2 inline-flex items-center justify-center gap-1 rounded-lg border border-blue-200 bg-white px-2 py-1 text-[10px] font-semibold text-blue-700 hover:bg-blue-50"
                        >
                          <Sparkles className="h-2.5 w-2.5" />
                          Open in Copilot
                        </Link>
                      </div>
                    );
                  }

                  if (slot.status === "BLOCKED" && slot.block) {
                    return (
                      <div
                        key={slot.timeSlot}
                        className="flex flex-col justify-between rounded-xl border border-rose-200 bg-rose-50/60 p-3"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-bold text-slate-900 tabular-nums">
                              {slot.timeSlot}
                            </span>
                            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-800">
                              {slot.block.createdVia === "WHATSAPP" ? "Hermes" : "Blocked"}
                            </span>
                          </div>
                          <p className="mt-1.5 line-clamp-2 text-[11px] text-rose-800">
                            {slot.block.reason || "Not Available"}
                          </p>
                        </div>
                        {canManage && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleUnblock(slot.block!.id, slot.timeSlot)}
                            className="mt-2.5 inline-flex w-full items-center justify-center gap-1 rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-50 disabled:opacity-50"
                          >
                            <Unlock className="h-3 w-3" />
                            {isBusy ? "Reopening..." : "Mark Available"}
                          </button>
                        )}
                      </div>
                    );
                  }

                  return (
                    <div
                      key={slot.timeSlot}
                      className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50 p-3 opacity-60"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-600 tabular-nums">
                          {slot.timeSlot}
                        </span>
                        <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                          Past
                        </span>
                      </div>
                      <p className="mt-2 text-[10px] text-slate-400">Elapsed time</p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT: Custom Range / Full-Day Block Controls & Active Blocks */}
        <div className="space-y-4 lg:col-span-4">
          {canManage && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3.5">
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Ban className="h-4 w-4 text-rose-600" />
                Block Time Range / Full Day
              </h2>
              <p className="text-[11px] text-slate-500">
                Blocks apply immediately across Appointment Booking, Walk-In &amp; Hermes
                WhatsApp Agent for <strong>{selectedDate}</strong>.
              </p>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    From Time
                  </label>
                  <input
                    type="time"
                    value={blockStartTime}
                    onChange={(e) => setBlockStartTime(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    To Time
                  </label>
                  <input
                    type="time"
                    value={blockEndTime}
                    onChange={(e) => setBlockEndTime(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Reason
                </label>
                <input
                  type="text"
                  value={blockReason}
                  onChange={(e) => setBlockReason(e.target.value)}
                  placeholder="e.g., OT / Surgery, Leave, Outstation"
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
                />
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {PRESET_REASONS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setBlockReason(preset)}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-600 hover:border-slate-300 hover:bg-slate-100"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={notifyPatients}
                  onChange={(e) => setNotifyPatients(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                />
                Notify affected patients via WhatsApp if booked
              </label>

              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  disabled={mutatingId === "range"}
                  onClick={() => submitRangeBlock(false)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-rose-700 disabled:opacity-50"
                >
                  <Ban className="h-3.5 w-3.5" />
                  {mutatingId === "range" ? "Checking..." : "Block Selected Time Range"}
                </button>
                <button
                  type="button"
                  disabled={mutatingId === "range"}
                  onClick={() => submitRangeBlock(true)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                >
                  Block Entire Day ({selectedDate})
                </button>
              </div>

              {/* Dry-Run Conflict Warning */}
              {dryRunConflicts && dryRunConflicts.length > 0 && pendingRangePayload && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                    <ShieldAlert className="h-4 w-4 text-amber-600" />
                    {dryRunConflicts.length} Booked Appointment(s) Overlap
                  </div>
                  <ul className="space-y-1 text-[11px] text-amber-900">
                    {dryRunConflicts.map((c) => (
                      <li key={c.appointmentId}>
                        • <strong>{c.patientName}</strong>
                        {c.timeSlot ? ` at ${c.timeSlot}` : ""}
                      </li>
                    ))}
                  </ul>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={mutatingId === "range"}
                      onClick={() => commitRangeBlock(pendingRangePayload)}
                      className="flex-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                    >
                      Confirm &amp; Block
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDryRunConflicts(null);
                        setPendingRangePayload(null);
                      }}
                      className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Active Blocks on Selected Date */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
            <h3 className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-700">
              <span>Active Blocks ({matrix?.activeBlocks.length ?? 0})</span>
              <span className="text-[10px] font-medium text-slate-400">{selectedDate}</span>
            </h3>
            {!matrix || matrix.activeBlocks.length === 0 ? (
              <p className="mt-2.5 text-xs text-slate-500">
                No unavailability blocks set on {selectedDate}.
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {matrix.activeBlocks.map((b) => (
                  <div
                    key={b.id}
                    className="flex items-start justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50/40 p-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-bold text-slate-900 tabular-nums">
                          {new Date(b.startAt).toLocaleTimeString("en-IN", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}{" "}
                          –{" "}
                          {new Date(b.endAt).toLocaleTimeString("en-IN", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                        <span className="rounded bg-white px-1.5 py-0.5 text-[9px] font-semibold uppercase text-slate-600 ring-1 ring-slate-200">
                          {b.createdVia === "WHATSAPP" ? "Hermes" : "Web"}
                        </span>
                      </div>
                      {b.reason && (
                        <p className="mt-0.5 truncate text-[11px] text-slate-600">
                          {b.reason}
                        </p>
                      )}
                    </div>
                    {canManage && (
                      <button
                        type="button"
                        disabled={mutatingId === b.id}
                        onClick={() => handleUnblock(b.id)}
                        className="shrink-0 rounded-md border border-emerald-200 bg-white px-2 py-1 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
                      >
                        Unblock
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
