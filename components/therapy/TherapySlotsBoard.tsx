"use client";

import * as React from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Settings,
  Clock,
  Users,
  Calendar,
  Loader2,
  Search,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  UserCheck,
  Repeat,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { formatTime12h } from "@/lib/validations/therapy-slots";
import { getLocalDateStr } from "@/utils/appointment-time";
import { cn } from "@/lib/utils";
import type {
  TherapyDayMatrix,
  TherapyMatrixBooking,
} from "@/services/domain/therapy-slot-service";

interface TherapySlotsBoardProps {
  branchId: string | null;
}

interface PatientSearchRow {
  id: string;
  fullName: string;
  phone: string;
  uhid: string;
}

interface DoctorOption {
  id: string;
  fullName: string;
  specialty?: string;
}

function shiftDate(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days));
  return dt.toISOString().slice(0, 10);
}

const STATUS_STYLE: Record<string, { border: string; bg: string; badge: string; label: string }> = {
  scheduled: {
    border: "border-l-blue-500",
    bg: "bg-blue-50/55 hover:bg-blue-50",
    badge: "bg-blue-100 text-blue-700",
    label: "Scheduled",
  },
  pending_approval: {
    border: "border-l-amber-500",
    bg: "bg-amber-50/55 hover:bg-amber-50",
    badge: "bg-amber-100 text-amber-800",
    label: "Pending",
  },
  arrived: {
    border: "border-l-amber-500",
    bg: "bg-amber-50/75 hover:bg-amber-50",
    badge: "bg-amber-100 text-amber-800",
    label: "Arrived",
  },
  in_consultation: {
    border: "border-l-violet-500",
    bg: "bg-violet-50/70 hover:bg-violet-50",
    badge: "bg-violet-100 text-violet-700",
    label: "In Session",
  },
  completed: {
    border: "border-l-emerald-500",
    bg: "bg-emerald-50/60 hover:bg-emerald-50",
    badge: "bg-emerald-100 text-emerald-700",
    label: "Completed",
  },
};

export function TherapySlotsBoard({ branchId }: TherapySlotsBoardProps) {
  const [dateStr, setDateStr] = React.useState<string>(() => getLocalDateStr());
  const [matrix, setMatrix] = React.useState<TherapyDayMatrix | null>(null);
  const [gridFilter, setGridFilter] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [expanding, setExpanding] = React.useState(false);

  // Quick Book Modal state
  const [bookOpen, setBookOpen] = React.useState(false);
  const [bookTimeSlot, setBookTimeSlot] = React.useState("09:40");
  const [bookStation, setBookStation] = React.useState<number | "">("");
  const [bookFollowUp, setBookFollowUp] = React.useState("");
  const [bookRemarks, setBookRemarks] = React.useState("");
  const [bookDoctorId, setBookDoctorId] = React.useState("");
  const [patientQuery, setPatientQuery] = React.useState("");
  const [patientResults, setPatientResults] = React.useState<PatientSearchRow[]>([]);
  const [selectedPatient, setSelectedPatient] = React.useState<PatientSearchRow | null>(null);
  const [doctorsList, setDoctorsList] = React.useState<DoctorOption[]>([]);
  const [submitting, setSubmitting] = React.useState(false);

  // Detail modal state
  const [activeBooking, setActiveBooking] = React.useState<TherapyMatrixBooking | null>(null);
  const [updatingStatus, setUpdatingStatus] = React.useState(false);

  const effectiveBranchId =
    branchId && branchId !== "all" ? branchId : matrix?.config.branchId || null;

  const loadMatrix = React.useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ date: dateStr });
      if (branchId && branchId !== "all") qs.set("branchId", branchId);
      const res = await fetch(`/api/crm/therapy-slots/grid?${qs.toString()}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success && data.matrix) {
        setMatrix(data.matrix);
      } else {
        toast.error(data?.error || "Could not load therapy slots.");
      }
    } catch {
      toast.error("Failed to fetch therapy slots.");
    } finally {
      setLoading(false);
    }
  }, [branchId, dateStr]);

  React.useEffect(() => {
    const t = window.setTimeout(() => {
      void loadMatrix();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadMatrix]);

  React.useEffect(() => {
    const onUpdated = () => void loadMatrix();
    window.addEventListener("hms-appointments-updated", onUpdated);
    return () => window.removeEventListener("hms-appointments-updated", onUpdated);
  }, [loadMatrix]);

  // Load doctors for supervising practitioner dropdown
  React.useEffect(() => {
    let active = true;
    fetch("/api/crm/doctors?activeOnly=true")
      .then((r) => r.json())
      .then((d) => {
        if (!active || !d?.success || !Array.isArray(d.doctors)) return;
        setDoctorsList(d.doctors);
        if (d.doctors[0]?.id) {
          setBookDoctorId((prev) => prev || d.doctors[0].id);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Debounced patient lookup inside quick book modal
  React.useEffect(() => {
    if (!bookOpen) return;
    const q = patientQuery.trim();
    if (q.length < 2) {
      const clearTimer = window.setTimeout(() => setPatientResults([]), 0);
      return () => window.clearTimeout(clearTimer);
    }
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/crm/patients?query=${encodeURIComponent(q)}&limit=8&compact=true`
        );
        const data = await res.json().catch(() => ({}));
        if (data?.success && Array.isArray(data.patients)) {
          setPatientResults(data.patients);
        }
      } catch {
        // ignore lookup errors
      }
    }, 220);
    return () => window.clearTimeout(timer);
  }, [bookOpen, patientQuery]);

  const handleExpandStation = async () => {
    if (expanding) return;
    setExpanding(true);
    try {
      const res = await fetch("/api/crm/therapy-slots/expand", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branchId: branchId && branchId !== "all" ? branchId : null,
          delta: 1,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        toast.error(data?.error || "Could not expand stations.");
        return;
      }
      toast.success(`Added Station S${data.config.stationCount}`);
      await loadMatrix();
    } catch {
      toast.error("Failed to expand stations.");
    } finally {
      setExpanding(false);
    }
  };

  const openQuickBook = (timeSlot?: string, stationNumber?: number) => {
    setBookTimeSlot(timeSlot || matrix?.slots[0]?.startTime || "09:40");
    setBookStation(stationNumber ?? "");
    setSelectedPatient(null);
    setPatientQuery("");
    setPatientResults([]);
    setBookFollowUp("");
    setBookRemarks("");
    setBookOpen(true);
  };

  const handleBookSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatient) {
      toast.error("Please select a patient.");
      return;
    }
    if (!effectiveBranchId) {
      toast.error("Please select a specific clinic branch from the top bar first.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/crm/therapy-slots/book", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branchId: effectiveBranchId,
          patientId: selectedPatient.id,
          doctorId: bookDoctorId || null,
          sessions: [
            {
              appointmentDate: dateStr,
              timeSlot: bookTimeSlot,
              stationNumber: bookStation === "" ? null : Number(bookStation),
            },
          ],
          followUpDate: bookFollowUp || null,
          remarks: bookRemarks || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        toast.error(data?.error || "Could not book therapy slot.");
        return;
      }
      const booked = data.appointments?.[0];
      toast.success(
        `Booked ${selectedPatient.fullName} on S${booked?.therapyStationNumber ?? "?"} at ${formatTime12h(bookTimeSlot)}`
      );
      setBookOpen(false);
      window.dispatchEvent(new Event("hms-appointments-updated"));
      await loadMatrix();
    } catch {
      toast.error("Booking request failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusUpdate = async (
    bookingId: string,
    status: "arrived" | "in_consultation" | "completed" | "cancelled"
  ) => {
    setUpdatingStatus(true);
    try {
      const res = await fetch(`/api/crm/appointments/${encodeURIComponent(bookingId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        toast.error(data?.error || "Failed to update status.");
        return;
      }
      toast.success(`Updated status to ${status.replace("_", " ")}`);
      setActiveBooking(null);
      window.dispatchEvent(new Event("hms-appointments-updated"));
      await loadMatrix();
    } catch {
      toast.error("Status update failed.");
    } finally {
      setUpdatingStatus(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Control Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              onClick={() => setDateStr((d) => shiftDate(d, -1))}
              className="rounded-md p-1.5 text-slate-600 hover:bg-white hover:text-slate-900 cursor-pointer"
              aria-label="Previous day"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <input
              type="date"
              value={dateStr}
              onChange={(e) => setDateStr(e.target.value)}
              className="bg-transparent px-2 text-xs font-semibold text-slate-800 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setDateStr((d) => shiftDate(d, 1))}
              className="rounded-md p-1.5 text-slate-600 hover:bg-white hover:text-slate-900 cursor-pointer"
              aria-label="Next day"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setDateStr(getLocalDateStr())}
            className="h-8 text-xs"
          >
            Today
          </Button>
          {matrix && (
            <div className="hidden md:flex items-center gap-1.5 pl-1">
              <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
                <Clock className="h-3 w-3" />
                {formatTime12h(matrix.config.startTime)} – {formatTime12h(matrix.config.closingTime)} · {matrix.config.slotDurationMinutes}m
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                <Users className="h-3 w-3" />
                {matrix.stats.totalBooked} Booked · {matrix.stats.totalAvailable} Open
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={gridFilter}
              onChange={(e) => setGridFilter(e.target.value)}
              placeholder="Filter patient / token..."
              className="h-8 w-40 sm:w-44 rounded-lg border border-slate-200 bg-slate-50 pl-7 pr-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none"
            />
          </div>
          <Link
            href="/settings/therapy-slots"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Settings className="h-3.5 w-3.5 text-slate-500" />
            Slot Settings
          </Link>
          <Button
            type="button"
            size="sm"
            onClick={() => openQuickBook()}
            className="h-8 gap-1.5 bg-[#2563EB] hover:bg-blue-700 text-xs text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            Book Therapy
          </Button>
        </div>
      </div>

      {/* Live Occupancy Bar */}
      {matrix && matrix.isDayActive && matrix.stats.totalCapacity > 0 && (
        <div className="flex items-center gap-3 rounded-lg border border-slate-200/80 bg-white px-3.5 py-2 text-[11px]">
          <span className="font-semibold text-slate-700 whitespace-nowrap">
            Occupancy: {matrix.stats.totalBooked} / {matrix.stats.totalCapacity} (
            {Math.min(
              100,
              Math.round((matrix.stats.totalBooked / matrix.stats.totalCapacity) * 100)
            )}
            %)
          </span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#2563EB] to-emerald-500 transition-all duration-300"
              style={{
                width: `${Math.min(
                  100,
                  Math.round((matrix.stats.totalBooked / matrix.stats.totalCapacity) * 100)
                )}%`,
              }}
            />
          </div>
          <span className="text-slate-500 whitespace-nowrap">
            {matrix.stats.totalAvailable} open
          </span>
        </div>
      )}

      {/* Warning if "All Centres" is selected */}
      {(!branchId || branchId === "all") && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2 text-xs text-amber-800">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>
            Showing org-wide therapy grid. Select a specific clinic branch from the top bar to book station slots cleanly for that centre.
          </span>
        </div>
      )}

      {/* Time × Station (S1..S6+) Matrix */}
      <div className="overflow-x-auto rounded-xl border border-slate-300/80 bg-white shadow-xs">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" />
            Loading therapy slots...
          </div>
        ) : !matrix || !matrix.isDayActive ? (
          <div className="py-16 text-center text-xs text-slate-500 space-y-2">
            <Calendar className="mx-auto h-8 w-8 text-slate-300" />
            <p className="font-semibold text-slate-700">Therapy centre is closed on this day</p>
            <p>
              Enable this weekday in{" "}
              <Link href="/settings/therapy-slots" className="text-[#2563EB] underline font-medium">
                Therapy Slot Settings
              </Link>{" "}
              to open slots.
            </p>
          </div>
        ) : matrix.slots.length === 0 ? (
          <div className="py-16 text-center text-xs text-slate-500 space-y-2">
            <Calendar className="mx-auto h-8 w-8 text-slate-300" />
            <p className="font-semibold text-slate-700">No therapy slots generated</p>
            <p>Check start time, closing time, and duration in Therapy Slot Settings.</p>
          </div>
        ) : (
          <table className="w-full min-w-[780px] border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100/90 text-slate-700">
                <th className="sticky left-0 z-10 w-[132px] border-b border-r border-slate-300/80 bg-slate-100 px-3 py-2.5 text-left text-[11px] font-bold uppercase tracking-wider">
                  Time
                </th>
                {matrix.stations.map((st) => (
                  <th
                    key={st.stationNumber}
                    className="min-w-[128px] border-b border-r border-slate-300/70 px-2.5 py-2.5 text-center text-[11px] font-bold uppercase tracking-wider"
                  >
                    <div className="inline-flex items-center gap-1">
                      <span>{st.label}</span>
                      {st.stationNumber > matrix.config.stationCount && (
                        <span className="rounded bg-amber-100 px-1 text-[9px] font-semibold text-amber-800">
                          Overflow
                        </span>
                      )}
                    </div>
                  </th>
                ))}
                <th className="w-12 border-b border-slate-300/80 px-1.5 py-2 text-center">
                  <button
                    type="button"
                    disabled={expanding || matrix.config.stationCount >= 24}
                    onClick={() => void handleExpandStation()}
                    title="Add another therapy station column (S+1)"
                    aria-label="Add another therapy station column"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-[#2563EB] hover:bg-blue-100 disabled:opacity-40 cursor-pointer"
                  >
                    {expanding ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" />
                    )}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {matrix.slots.map((slot) => (
                <tr key={slot.startTime} className="group/row">
                  <td className="sticky left-0 z-10 border-b border-r border-slate-300/80 bg-slate-50/95 px-3 py-2 align-middle">
                    <div className="font-mono text-[11px] font-bold text-slate-900">
                      {formatTime12h(slot.startTime)}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      to {formatTime12h(slot.endTime)} · {slot.bookedCount}/{matrix.config.stationCount}
                    </div>
                  </td>
                  {slot.cells.map((cell) => {
                    const b = cell.booking;
                    if (!b) {
                      return (
                        <td
                          key={cell.stationNumber}
                          className="border-b border-r border-slate-200 p-1 align-middle"
                        >
                          <button
                            type="button"
                            onClick={() => openQuickBook(slot.startTime, cell.stationNumber)}
                            className="flex h-[54px] w-full items-center justify-center rounded-lg border border-dashed border-transparent text-[10px] font-semibold text-transparent transition-all hover:border-blue-300 hover:bg-blue-50/60 hover:text-[#2563EB] cursor-pointer"
                          >
                            + Book S{cell.stationNumber}
                          </button>
                        </td>
                      );
                    }
                    const style = STATUS_STYLE[b.status] || STATUS_STYLE.scheduled;
                    const q = gridFilter.trim().toLowerCase();
                    const isMatch =
                      !q ||
                      b.patientName.toLowerCase().includes(q) ||
                      b.patientPhone.includes(q) ||
                      String(b.tokenNumber).includes(q);
                    return (
                      <td
                        key={cell.stationNumber}
                        className="border-b border-r border-slate-200 p-1 align-middle"
                      >
                        <button
                          type="button"
                          onClick={() => setActiveBooking(b)}
                          className={cn(
                            "flex h-[54px] w-full flex-col justify-between rounded-lg border border-slate-200/80 border-l-[3px] px-2 py-1.5 text-left transition-all cursor-pointer",
                            style.border,
                            style.bg,
                            !isMatch && "opacity-25 grayscale"
                          )}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-bold text-slate-900 truncate text-[11px]">
                              {b.patientName}
                            </span>
                            {b.sameDayBookingCount > 1 && (
                              <span
                                title={`${b.sameDayBookingCount} therapy slots today`}
                                className="inline-flex items-center rounded bg-indigo-100 px-1 text-[9px] font-bold text-indigo-700 shrink-0"
                              >
                                <Repeat className="h-2.5 w-2.5 mr-0.5" />
                                {b.sameDayBookingCount}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-mono text-[9.5px] text-slate-500">
                              #{b.tokenNumber}
                            </span>
                            <span
                              className={cn(
                                "rounded px-1 py-0.2 text-[9px] font-semibold",
                                style.badge
                              )}
                            >
                              {style.label}
                            </span>
                          </div>
                        </button>
                      </td>
                    );
                  })}
                  <td className="border-b border-slate-200 bg-slate-50/40" />
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Unaligned / Overflow bookings tray (when config changed after bookings existed) */}
      {matrix && matrix.unalignedBookings.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
            Bookings outside current slot timings ({matrix.unalignedBookings.length})
          </div>
          <div className="flex flex-wrap gap-2">
            {matrix.unalignedBookings.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => setActiveBooking(b)}
                className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 hover:bg-amber-50 cursor-pointer"
              >
                <span className="font-bold">{b.patientName}</span>
                <span className="font-mono text-[10px] text-slate-500">
                  {formatTime12h(b.timeSlot)} · S{b.stationNumber ?? "?"}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Quick Book Therapy Slot Modal */}
      <Dialog open={bookOpen} onOpenChange={setBookOpen}>
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900">
              Book Therapy Station Slot
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleBookSubmit} className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                  Time Slot
                </label>
                <select
                  value={bookTimeSlot}
                  onChange={(e) => setBookTimeSlot(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                >
                  {(matrix?.slots || []).map((s) => (
                    <option key={s.startTime} value={s.startTime}>
                      {formatTime12h(s.startTime)} – {formatTime12h(s.endTime)} ({s.openCount} open)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                  Station (S1–S{matrix?.config.stationCount || 6})
                </label>
                <select
                  value={bookStation}
                  onChange={(e) =>
                    setBookStation(e.target.value === "" ? "" : Number(e.target.value))
                  }
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                >
                  <option value="">Auto-assign first open</option>
                  {(matrix?.stations || []).map((s) => {
                    const activeSlotRow = matrix?.slots.find((sl) => sl.startTime === bookTimeSlot);
                    const cellBooking = activeSlotRow?.cells.find(
                      (c) => c.stationNumber === s.stationNumber
                    )?.booking;
                    return (
                      <option
                        key={s.stationNumber}
                        value={s.stationNumber}
                        disabled={Boolean(cellBooking)}
                      >
                        {cellBooking
                          ? `${s.label} — Booked (${cellBooking.patientName})`
                          : `${s.label} — Open`}
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                Patient *
              </label>
              {selectedPatient ? (
                <div className="flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs">
                  <div>
                    <div className="font-bold text-slate-900">{selectedPatient.fullName}</div>
                    <div className="font-mono text-[10px] text-slate-600">
                      {selectedPatient.phone} · {selectedPatient.uhid}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedPatient(null)}
                    className="text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    Change
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="relative">
                    <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                    <Input
                      value={patientQuery}
                      onChange={(e) => setPatientQuery(e.target.value)}
                      placeholder="Search patient by name, phone, or UHID..."
                      className="h-9 pl-8 text-xs"
                    />
                  </div>
                  {patientResults.length > 0 && (
                    <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 bg-white divide-y divide-slate-100">
                      {patientResults.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setSelectedPatient(p)}
                          className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs hover:bg-blue-50 cursor-pointer"
                        >
                          <span className="font-semibold text-slate-800">{p.fullName}</span>
                          <span className="font-mono text-[10px] text-slate-500">{p.phone}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                  Supervising Doctor
                </label>
                <select
                  value={bookDoctorId}
                  onChange={(e) => setBookDoctorId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                >
                  {doctorsList.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                  Follow-up Date
                </label>
                <Input
                  type="date"
                  value={bookFollowUp}
                  onChange={(e) => setBookFollowUp(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                Remarks
              </label>
              <Input
                value={bookRemarks}
                onChange={(e) => setBookRemarks(e.target.value)}
                placeholder="Therapy protocol, notes, eye preference..."
                className="h-9 text-xs"
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setBookOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={submitting}
                className="bg-[#2563EB] hover:bg-blue-700 text-white"
              >
                {submitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                Confirm Slot
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Booked Slot Detail Modal */}
      <Dialog open={Boolean(activeBooking)} onOpenChange={(o) => !o && setActiveBooking(null)}>
        <DialogContent className="sm:max-w-[420px]">
          {activeBooking && (
            <>
              <DialogHeader>
                <DialogTitle className="text-base font-bold text-slate-900 flex items-center justify-between pr-6">
                  <span>{activeBooking.patientName}</span>
                  <span className="rounded-full bg-blue-50 border border-blue-200 px-2 py-0.5 font-mono text-[11px] font-bold text-blue-700">
                    S{activeBooking.stationNumber ?? "?"} · #{activeBooking.tokenNumber}
                  </span>
                </DialogTitle>
              </DialogHeader>
              <div className="space-y-2.5 text-xs text-slate-700">
                <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <div>
                    <div className="text-[10px] font-semibold uppercase text-slate-400">Time</div>
                    <div className="font-mono font-bold text-slate-900">
                      {formatTime12h(activeBooking.timeSlot)} – {formatTime12h(activeBooking.endTime)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold uppercase text-slate-400">Phone</div>
                    <div className="font-mono font-semibold">{activeBooking.patientPhone || "—"}</div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold uppercase text-slate-400">Doctor</div>
                    <div className="font-semibold">{activeBooking.doctorName}</div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold uppercase text-slate-400">Follow-up</div>
                    <div className="font-mono">{activeBooking.followUpDate || "—"}</div>
                  </div>
                </div>
                {activeBooking.remarks && (
                  <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                    <div className="text-[10px] font-semibold uppercase text-slate-400 mb-0.5">
                      Remarks
                    </div>
                    <p className="text-slate-700">{activeBooking.remarks}</p>
                  </div>
                )}
              </div>
              <DialogFooter className="flex-wrap gap-1.5 sm:justify-between">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={updatingStatus}
                  onClick={() => void handleStatusUpdate(activeBooking.id, "cancelled")}
                  className="text-rose-600 border-rose-200 hover:bg-rose-50 text-xs"
                >
                  <XCircle className="mr-1 h-3.5 w-3.5" />
                  Cancel
                </Button>
                <div className="flex flex-wrap gap-1.5">
                  {activeBooking.status === "scheduled" && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={updatingStatus}
                      onClick={() => void handleStatusUpdate(activeBooking.id, "arrived")}
                      className="bg-amber-600 hover:bg-amber-700 text-white text-xs"
                    >
                      <UserCheck className="mr-1 h-3.5 w-3.5" />
                      Mark Arrived
                    </Button>
                  )}
                  {(activeBooking.status === "scheduled" || activeBooking.status === "arrived") && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={updatingStatus}
                      onClick={() => void handleStatusUpdate(activeBooking.id, "in_consultation")}
                      className="bg-violet-600 hover:bg-violet-700 text-white text-xs"
                    >
                      Start Session
                    </Button>
                  )}
                  {activeBooking.status !== "completed" && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={updatingStatus}
                      onClick={() => void handleStatusUpdate(activeBooking.id, "completed")}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs"
                    >
                      <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                      Complete
                    </Button>
                  )}
                </div>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
