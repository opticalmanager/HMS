"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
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
  Globe,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface DoctorInfo {
  id: string;
  fullName: string;
  roleTitle: string | null;
  specialty: string;
  primaryBranchId: string | null;
}

interface BranchRow {
  id: string;
  name: string;
  code: string;
  isPrimary: boolean;
}

interface SlotMatrixItem {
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

interface ActiveBlock {
  id: string;
  branchId: string | null;
  startAt: string;
  endAt: string;
  reason: string | null;
  createdVia: string;
}

interface MatrixResponse {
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
  activeBlocks: ActiveBlock[];
  slots: SlotMatrixItem[];
}

interface DryRunConflict {
  appointmentId: string;
  patientName: string;
  timeSlot: string;
  appointmentDate: string;
}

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

export default function DoctorAvailabilityPage() {
  const params = useParams<{ id: string }>();
  const doctorId = params?.id;

  const [doctor, setDoctor] = useState<DoctorInfo | null>(null);
  const [branches, setBranches] = useState<BranchRow[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>(getLocalTodayIso());
  const [selectedBranchId, setSelectedBranchId] = useState<string>("");

  const [matrix, setMatrix] = useState<MatrixResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMatrix, setLoadingMatrix] = useState(false);
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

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

  const quickDays = useMemo(() => buildNextDays(7), []);

  const loadDoctorMeta = useCallback(async () => {
    if (!doctorId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/crm/doctors/${doctorId}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || "Failed to load doctor");
      }
      const data = await res.json();
      setDoctor(data.doctor);
      const branchList: BranchRow[] = data.branches || [];
      setBranches(branchList);
      const defaultBranch =
        data.doctor?.primaryBranchId || branchList[0]?.id || "";
      setSelectedBranchId((prev) => prev || defaultBranch);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load doctor");
    } finally {
      setLoading(false);
    }
  }, [doctorId]);

  const loadMatrix = useCallback(async () => {
    if (!doctorId || !selectedDate) return;
    setLoadingMatrix(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ date: selectedDate });
      if (selectedBranchId) qs.set("branchId", selectedBranchId);
      const res = await fetch(`/api/crm/doctors/${doctorId}/slots?${qs.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to load slot matrix");
      }
      setMatrix(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load slot matrix");
    } finally {
      setLoadingMatrix(false);
    }
  }, [doctorId, selectedDate, selectedBranchId]);

  useEffect(() => {
    loadDoctorMeta();
  }, [loadDoctorMeta]);

  useEffect(() => {
    loadMatrix();
  }, [loadMatrix]);

  const handleMarkSlotUnavailable = async (slot: SlotMatrixItem) => {
    if (!doctorId) return;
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
          notifyAffectedPatients: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not mark slot unavailable");
      }
      setFeedback(
        `Slot ${slot.timeSlot} marked Not Available across all clinic centres.`
      );
      await loadMatrix();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to block slot");
    } finally {
      setMutatingId(null);
    }
  };

  const handleUnblock = async (blockId: string, label?: string) => {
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
      setFeedback(
        `${label || "Time range"} is now Available again across all centres.`
      );
      await loadMatrix();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to unblock slot");
    } finally {
      setMutatingId(null);
    }
  };

  const submitRangeBlock = async (fullDay: boolean) => {
    if (!doctorId) return;
    setError(null);
    setFeedback(null);
    const startLocal = fullDay ? "00:00" : blockStartTime;
    const endLocal = fullDay ? "23:59" : blockEndTime;
    const startIso = new Date(`${selectedDate}T${startLocal}:00+05:30`).toISOString();
    const endIso = new Date(`${selectedDate}T${endLocal}:00+05:30`).toISOString();
    const reasonText =
      blockReason.trim() || (fullDay ? "Full Day Unavailable" : "Marked Busy");

    setMutatingId("range");
    try {
      // Step 1: Dry-run check for overlapping patient bookings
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

      const conflicts: DryRunConflict[] = dryData.affectedAppointments || [];
      if (conflicts.length > 0) {
        setDryRunConflicts(conflicts);
        setPendingRangePayload({
          startAt: startIso,
          endAt: endIso,
          reason: reasonText,
        });
        return;
      }

      // No conflicts -> commit block immediately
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

  const commitRangeBlock = async (payload: {
    startAt: string;
    endAt: string;
    reason: string;
  }) => {
    if (!doctorId) return;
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
      setDryRunConflicts(null);
      setPendingRangePayload(null);
      setFeedback(
        "Unavailability saved and propagated across all clinic centres (Web, Walk-In & WhatsApp)."
      );
      await loadMatrix();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save block");
    } finally {
      setMutatingId(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white" />
        <div className="h-96 animate-pulse rounded-xl border border-slate-200 bg-white" />
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-2xs lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/staff/doctors/${doctorId}`}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Doctor Profile
            </Link>
            <Link
              href="/staff"
              className="text-xs font-medium text-slate-500 hover:text-slate-800"
            >
              All Doctors
            </Link>
          </div>
          <h1 className="text-lg font-bold text-slate-900">
            {doctor?.fullName || "Doctor"} — Time Slots &amp; Availability
          </h1>
          <p className="flex items-center gap-1.5 text-xs text-slate-500">
            <Globe className="h-3.5 w-3.5 text-blue-600" />
            Single Source of Truth: Unavailability marked here blocks Web, Walk-In &amp; WhatsApp appointments across <strong>all centres</strong>.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/appointments"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Calendar className="h-3.5 w-3.5 text-blue-600" />
            Appointments
          </Link>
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

          <div className="flex flex-wrap items-center gap-2.5">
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
          </div>
        </div>

        {/* Summary Strip */}
        {matrix && (
          <div className="grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-3 sm:grid-cols-5">
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase text-slate-500">Total Slots</p>
              <p className="text-base font-bold text-slate-900 tabular-nums">{matrix.summary.total}</p>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase text-emerald-700">Available</p>
              <p className="text-base font-bold text-emerald-700 tabular-nums">{matrix.summary.available}</p>
            </div>
            <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase text-blue-700">Booked</p>
              <p className="text-base font-bold text-blue-700 tabular-nums">{matrix.summary.booked}</p>
            </div>
            <div className="rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase text-rose-700">Not Available</p>
              <p className="text-base font-bold text-rose-700 tabular-nums">{matrix.summary.blocked}</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase text-slate-500">Past / Elapsed</p>
              <p className="text-base font-bold text-slate-600 tabular-nums">{matrix.summary.past}</p>
            </div>
          </div>
        )}
      </div>

      {/* Feedback / Error Banners */}
      {feedback && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Main 2-Column Layout: Slot Matrix + Quick Block Controls */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* LEFT: Full Date-Wise Slot Matrix */}
        <div className="lg:col-span-8 rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Clock className="h-4 w-4 text-blue-600" />
                Date-Wise Slot Matrix ({selectedDate})
              </h2>
              <p className="text-[11px] text-slate-500">
                Click an Available slot to mark it Not Available, or unblock a Blocked slot to reopen it.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold">
              <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-emerald-700 ring-1 ring-emerald-200">
                Available
              </span>
              <span className="inline-flex items-center gap-1 rounded bg-blue-50 px-2 py-0.5 text-blue-700 ring-1 ring-blue-200">
                Booked
              </span>
              <span className="inline-flex items-center gap-1 rounded bg-rose-50 px-2 py-0.5 text-rose-700 ring-1 ring-rose-200">
                Not Available
              </span>
            </div>
          </div>

          <div className="mt-4">
            {loadingMatrix ? (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                  <div key={i} className="h-20 animate-pulse rounded-lg bg-slate-100" />
                ))}
              </div>
            ) : !matrix || matrix.slots.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
                <Calendar className="mx-auto h-8 w-8 text-slate-300" />
                <p className="mt-2 text-sm font-semibold text-slate-800">
                  No scheduled slots on {selectedDate}
                </p>
                {matrix?.unavailableReason && (
                  <p className="mt-1 text-xs text-slate-500">{matrix.unavailableReason}</p>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3">
                {matrix.slots.map((slot) => {
                  const isBusy = mutatingId === slot.timeSlot || mutatingId === slot.block?.id;

                  if (slot.status === "AVAILABLE") {
                    return (
                      <div
                        key={slot.timeSlot}
                        className="flex flex-col justify-between rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 transition hover:border-emerald-300"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-900 tabular-nums">
                            {slot.timeSlot}
                          </span>
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                            Available
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleMarkSlotUnavailable(slot)}
                          className="mt-2.5 inline-flex w-full items-center justify-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-50 disabled:opacity-50"
                        >
                          <Ban className="h-3 w-3" />
                          {isBusy ? "Blocking..." : "Mark Unavailable"}
                        </button>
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
                            {slot.appointment.tokenNumber ? `#${slot.appointment.tokenNumber} · ` : ""}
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
                              {slot.appointment.status.replace("_", " ")}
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
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-900 tabular-nums">
                              {slot.timeSlot}
                            </span>
                            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-800">
                              Not Available
                            </span>
                          </div>
                          <p className="mt-1.5 line-clamp-2 text-[11px] text-rose-800">
                            {slot.block.reason || "Blocked"}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleUnblock(slot.block!.id, slot.timeSlot)}
                          className="mt-2.5 inline-flex w-full items-center justify-center gap-1 rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-50 disabled:opacity-50"
                        >
                          <Unlock className="h-3 w-3" />
                          {isBusy ? "Reopening..." : "Mark Available"}
                        </button>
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
        <div className="space-y-5 lg:col-span-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3.5">
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Ban className="h-4 w-4 text-rose-600" />
              Mark Time Range / Day Unavailable
            </h2>
            <p className="text-[11px] text-slate-500">
              Block a multi-hour window or the entire day on <strong>{selectedDate}</strong> across all clinic centres.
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
                Reason (shown internally &amp; on block)
              </label>
              <input
                type="text"
                value={blockReason}
                onChange={(e) => setBlockReason(e.target.value)}
                placeholder="e.g., OT / Surgery, Outstation Clinic, Leave"
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
              />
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
                      • <strong>{c.patientName}</strong> at {c.timeSlot}
                    </li>
                  ))}
                </ul>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => commitRangeBlock(pendingRangePayload)}
                    className="rounded-lg bg-amber-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-800"
                  >
                    Confirm Block Anyway
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDryRunConflicts(null);
                      setPendingRangePayload(null);
                    }}
                    className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-amber-900"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Active Blocks on Selected Date */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Active Unavailability Blocks ({matrix?.activeBlocks.length || 0})
            </h3>
            {!matrix || matrix.activeBlocks.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                No unavailability blocks on {selectedDate}.
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {matrix.activeBlocks.map((b) => (
                  <div
                    key={b.id}
                    className="flex items-start justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50/50 p-2.5 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-900 tabular-nums">
                        {new Date(b.startAt).toLocaleTimeString("en-IN", {
                          timeStyle: "short",
                        })}{" "}
                        –{" "}
                        {new Date(b.endAt).toLocaleTimeString("en-IN", {
                          timeStyle: "short",
                        })}
                      </p>
                      {b.reason && (
                        <p className="mt-0.5 text-[11px] text-slate-600">{b.reason}</p>
                      )}
                      <span className="mt-1 inline-block rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-500 ring-1 ring-slate-200">
                        Via {b.createdVia} · All Centres
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={mutatingId === b.id}
                      onClick={() => handleUnblock(b.id)}
                      className="shrink-0 rounded-md border border-emerald-200 bg-white px-2 py-1 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-50"
                    >
                      Unblock
                    </button>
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
