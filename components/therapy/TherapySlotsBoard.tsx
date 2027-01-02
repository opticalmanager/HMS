"use client";

import * as React from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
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
  Building2,
  ExternalLink,
  FileSignature,
  GripVertical,
  Pencil,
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
import { invalidateSwrCache } from "@/lib/client-swr";
import { formatTime12h, timeToMinutes } from "@/lib/validations/therapy-slots";
import { getLocalDateStr } from "@/utils/appointment-time";
import { cn } from "@/lib/utils";
import { SendConsentFormModal } from "@/components/forms/SendConsentFormModal";
import { PrescribedTherapyPicker } from "@/components/therapy/PrescribedTherapyPicker";
import type { TherapyOrderView } from "@/lib/opd/therapy-plan";
import type {
  TherapyBranchMatrix,
  TherapyDayMatrix,
  TherapyMatrixBooking,
} from "@/services/domain/therapy-slot-service";

interface TherapySlotsBoardProps {
  branchId: string | null;
  /** Opens the full Therapy Plans progress view focused on the clicked patient's Care Plan */
  onOpenPlanProgress?: (seriesId: string) => void;
}

interface PatientSearchRow {
  id: string;
  fullName: string;
  phone: string;
  uhid: string;
}

interface BranchSummary {
  id: string;
  name: string;
  branchCode: string;
}

function shiftDate(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days));
  return dt.toISOString().slice(0, 10);
}

function formatCompactTime(hhmm: string): string {
  const [rawH, rawM] = hhmm.split(":").map(Number);
  const h = Number.isFinite(rawH) ? rawH : 0;
  const m = Number.isFinite(rawM) ? rawM : 0;
  const suffix = h >= 12 ? "p" : "a";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")}${suffix}`;
}

const STATUS_STYLE: Record<string, { border: string; bg: string; dot: string; label: string }> = {
  scheduled: {
    border: "border-l-blue-500",
    bg: "bg-blue-50/55 hover:bg-blue-100/70",
    dot: "bg-blue-500",
    label: "Scheduled",
  },
  pending_approval: {
    border: "border-l-amber-500",
    bg: "bg-amber-50/55 hover:bg-amber-100/70",
    dot: "bg-amber-500",
    label: "Pending",
  },
  arrived: {
    border: "border-l-amber-500",
    bg: "bg-amber-50/80 hover:bg-amber-100/80",
    dot: "bg-amber-500",
    label: "Arrived",
  },
  in_consultation: {
    border: "border-l-violet-500",
    bg: "bg-violet-50/70 hover:bg-violet-100/70",
    dot: "bg-violet-500",
    label: "In Session",
  },
  completed: {
    border: "border-l-emerald-500",
    bg: "bg-emerald-50/60 hover:bg-emerald-100/70",
    dot: "bg-emerald-500",
    label: "Done",
  },
};

export function TherapySlotsBoard({ branchId, onOpenPlanProgress }: TherapySlotsBoardProps) {
  const [dateStr, setDateStr] = React.useState<string>(() => getLocalDateStr());
  const [localBranchFilter, setLocalBranchFilter] = React.useState<string>(
    branchId && branchId !== "all" ? branchId : "all"
  );
  const [branchList, setBranchList] = React.useState<BranchSummary[]>([]);
  const [branchMatrices, setBranchMatrices] = React.useState<TherapyBranchMatrix[]>([]);
  const [collapsedBranches, setCollapsedBranches] = React.useState<Record<string, boolean>>({});
  const [gridFilter, setGridFilter] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [expandingBranchId, setExpandingBranchId] = React.useState<string | null>(null);

  // Sync local filter when global topbar branch changes
  React.useEffect(() => {
    const next = branchId && branchId !== "all" ? branchId : "all";
    const t = window.setTimeout(() => setLocalBranchFilter(next), 0);
    return () => window.clearTimeout(t);
  }, [branchId]);

  // Quick Book Modal state
  const [bookOpen, setBookOpen] = React.useState(false);
  const [bookBranchId, setBookBranchId] = React.useState<string>("");
  const [bookBranchName, setBookBranchName] = React.useState<string>("");
  const [bookMatrixRef, setBookMatrixRef] = React.useState<TherapyDayMatrix | null>(null);
  const [bookTimeSlot, setBookTimeSlot] = React.useState("09:40");
  const [bookTimeSlots, setBookTimeSlots] = React.useState<string[]>(["09:40"]);
  const [bookStationNumber, setBookStationNumber] = React.useState<number | null>(null);
  const [bookIsWalkIn, setBookIsWalkIn] = React.useState(false);
  const [bookFollowUp, setBookFollowUp] = React.useState("");
  const [bookRemarks, setBookRemarks] = React.useState("");
  const [patientQuery, setPatientQuery] = React.useState("");
  const [patientResults, setPatientResults] = React.useState<PatientSearchRow[]>([]);
  const [selectedPatient, setSelectedPatient] = React.useState<PatientSearchRow | null>(null);
  const [prescribedTherapy, setPrescribedTherapy] = React.useState<TherapyOrderView | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  // Single-day booking detail modal state
  const [activeBooking, setActiveBooking] = React.useState<TherapyMatrixBooking | null>(null);
  const [activeBookingBranchId, setActiveBookingBranchId] = React.useState<string | null>(null);
  const [consentModalOpen, setConsentModalOpen] = React.useState(false);
  const [updatingStatus, setUpdatingStatus] = React.useState(false);

  // Edit / Postpone booking state
  const [editMode, setEditMode] = React.useState(false);
  const [editDate, setEditDate] = React.useState("");
  const [editTimeSlot, setEditTimeSlot] = React.useState("");
  const [editStation, setEditStation] = React.useState<number | null>(null);
  const [editFollowUp, setEditFollowUp] = React.useState("");
  const [editRemarks, setEditRemarks] = React.useState("");
  const [editMatrix, setEditMatrix] = React.useState<TherapyDayMatrix | null>(null);
  const [savingEdit, setSavingEdit] = React.useState(false);

  // Load live slot availability when postponing to a different date
  React.useEffect(() => {
    if (!editMode || !activeBookingBranchId || !editDate || editDate === dateStr) {
      return;
    }
    let active = true;
    fetch(
      `/api/crm/therapy-slots/grid?branchId=${encodeURIComponent(activeBookingBranchId)}&date=${encodeURIComponent(editDate)}`,
      { cache: "no-store" }
    )
      .then((r) => r.json())
      .then((d) => {
        if (active && d?.success && d.matrix) {
          setEditMatrix(d.matrix as TherapyDayMatrix);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [editMode, activeBookingBranchId, editDate, dateStr]);

  // Drag-and-drop state
  const [draggingBooking, setDraggingBooking] = React.useState<{
    booking: TherapyMatrixBooking;
    branchId: string;
  } | null>(null);
  const [dragOverCell, setDragOverCell] = React.useState<{
    branchId: string;
    timeSlot: string;
    stationNumber: number;
  } | null>(null);
  const [movingId, setMovingId] = React.useState<string | null>(null);

  // Load clinic branches for quick centre switcher pills
  React.useEffect(() => {
    fetch("/api/crm/branches")
      .then((r) => r.json())
      .then((d) => {
        if (d?.success && Array.isArray(d.branches)) {
          setBranchList(d.branches);
        }
      })
      .catch(() => {});
  }, []);

  const loadGrids = React.useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ date: dateStr });
      if (localBranchFilter && localBranchFilter !== "all") {
        qs.set("branchId", localBranchFilter);
      }
      const res = await fetch(`/api/crm/therapy-slots/grid?${qs.toString()}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        if (Array.isArray(data.branches)) {
          setBranchMatrices(data.branches);
        } else if (data.matrix) {
          setBranchMatrices([
            {
              branchId: data.matrix.branchId || "default",
              branchName: "Clinic",
              branchCode: "",
              matrix: data.matrix,
            },
          ]);
        }
      } else {
        toast.error(data?.error || "Could not load therapy slots.");
      }
    } catch {
      toast.error("Failed to fetch therapy slots.");
    } finally {
      setLoading(false);
    }
  }, [localBranchFilter, dateStr]);

  React.useEffect(() => {
    const t = window.setTimeout(() => void loadGrids(), 0);
    return () => window.clearTimeout(t);
  }, [loadGrids]);

  React.useEffect(() => {
    const onUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<{ appointmentDate?: string; branchId?: string | null; isTherapy?: boolean }>).detail;
      if (detail?.isTherapy) {
        if (detail.appointmentDate && /^\d{4}-\d{2}-\d{2}$/.test(detail.appointmentDate)) {
          setDateStr(detail.appointmentDate);
        }
        if (detail.branchId && localBranchFilter !== "all" && detail.branchId !== localBranchFilter) {
          setLocalBranchFilter(detail.branchId);
        }
      }
      void loadGrids();
    };
    window.addEventListener("hms-appointments-updated", onUpdated);
    return () => window.removeEventListener("hms-appointments-updated", onUpdated);
  }, [loadGrids, localBranchFilter]);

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

  const handleExpandStation = async (targetBranchId: string) => {
    if (expandingBranchId) return;
    setExpandingBranchId(targetBranchId);
    try {
      const res = await fetch("/api/crm/therapy-slots/expand", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ branchId: targetBranchId, delta: 1 }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        toast.error(data?.error || "Could not expand stations.");
        return;
      }
      toast.success(`Added Station S${data.config.stationCount}`);
      await loadGrids();
    } catch {
      toast.error("Failed to expand stations.");
    } finally {
      setExpandingBranchId(null);
    }
  };

  const openQuickBook = (
    targetBranch: TherapyBranchMatrix,
    timeSlot?: string,
    stationNumber?: number | null,
    prefillPatient?: PatientSearchRow | null
  ) => {
    const defaultSlot =
      timeSlot ||
      targetBranch.matrix.slots.find((s) => s.openCount > 0)?.startTime ||
      targetBranch.matrix.slots[0]?.startTime ||
      "09:40";
    setBookBranchId(targetBranch.branchId);
    setBookBranchName(targetBranch.branchName);
    setBookMatrixRef(targetBranch.matrix);
    setBookTimeSlot(defaultSlot);
    setBookTimeSlots(
      prefillPatient
        ? (targetBranch.matrix.slots
            .filter(
              (s) =>
                s.openCount > 0 &&
                !s.cells.some(
                  (c) =>
                    c.booking &&
                    c.booking.patientId === prefillPatient.id &&
                    c.booking.status !== "cancelled"
                )
            )
            .slice(0, 1)
            .map((s) => s.startTime))
        : [defaultSlot]
    );
    setBookStationNumber(prefillPatient ? null : (stationNumber ?? null));
    setBookIsWalkIn(false);
    setSelectedPatient(prefillPatient ?? null);
    setPatientQuery("");
    setPatientResults([]);
    setBookFollowUp("");
    setBookRemarks("");
    setBookOpen(true);
  };

  const patientBookedSlotsInMatrix = React.useMemo(() => {
    const set = new Set<string>();
    if (!selectedPatient || !bookMatrixRef) return set;
    for (const s of bookMatrixRef.slots) {
      for (const c of s.cells) {
        if (
          c.booking &&
          c.booking.patientId === selectedPatient.id &&
          c.booking.status !== "cancelled"
        ) {
          set.add(s.startTime);
        }
      }
    }
    for (const u of bookMatrixRef.unalignedBookings) {
      if (u.patientId === selectedPatient.id && u.status !== "cancelled") {
        set.add(u.timeSlot);
      }
    }
    return set;
  }, [selectedPatient, bookMatrixRef]);

  const toggleQuickBookSlot = (slotStart: string) => {
    if (patientBookedSlotsInMatrix.has(slotStart)) return;
    setBookTimeSlots((prev) => {
      const exists = prev.includes(slotStart);
      const next = exists
        ? prev.filter((t) => t !== slotStart)
        : [...prev, slotStart].sort();
      if (next.length === 1) {
        setBookTimeSlot(next[0]);
      } else {
        setBookStationNumber(null);
      }
      return next;
    });
  };

  const handleBookingClick = (b: TherapyMatrixBooking, targetBranchId?: string | null) => {
    if (b.seriesId && onOpenPlanProgress) {
      onOpenPlanProgress(b.seriesId);
      return;
    }
    setActiveBooking(b);
    setActiveBookingBranchId(targetBranchId || null);
    setEditMode(false);
    setEditDate(b.appointmentDate);
    setEditTimeSlot(b.timeSlot);
    setEditStation(b.stationNumber);
    setEditFollowUp(b.followUpDate || "");
    setEditRemarks(b.remarks || "");
  };

  const handleMoveBooking = async (params: {
    appointmentId: string;
    patientName: string;
    appointmentDate?: string;
    timeSlot?: string;
    stationNumber?: number | null;
    followUpDate?: string | null;
    remarks?: string | null;
    branchId?: string | null;
    closeModal?: boolean;
  }) => {
    setMovingId(params.appointmentId);
    setSavingEdit(Boolean(params.closeModal));
    try {
      const res = await fetch("/api/crm/therapy-slots/move", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appointmentId: params.appointmentId,
          ...(params.appointmentDate !== undefined ? { appointmentDate: params.appointmentDate } : {}),
          ...(params.timeSlot !== undefined ? { timeSlot: params.timeSlot } : {}),
          ...(params.stationNumber !== undefined ? { stationNumber: params.stationNumber } : {}),
          ...(params.followUpDate !== undefined ? { followUpDate: params.followUpDate || null } : {}),
          ...(params.remarks !== undefined ? { remarks: params.remarks || null } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        toast.error(data?.error || "Could not update therapy slot.");
        return;
      }
      const moved = data.appointment;
      toast.success(
        params.appointmentDate && params.appointmentDate !== dateStr
          ? `Postponed ${params.patientName} to ${params.appointmentDate} at ${formatTime12h(moved?.timeSlot || params.timeSlot || "")}`
          : `Moved ${params.patientName} to ${formatTime12h(moved?.timeSlot || params.timeSlot || "")} · S${moved?.therapyStationNumber ?? params.stationNumber ?? "?"}`
      );
      if (params.closeModal) {
        setActiveBooking(null);
        setEditMode(false);
      }
      invalidateSwrCache("appts:list:");
      invalidateSwrCache("opd:appts:");
      invalidateSwrCache("dashboard:appts:");
      window.dispatchEvent(
        new CustomEvent("hms-appointments-updated", {
          detail: {
            appointmentDate: moved?.appointmentDate || dateStr,
            branchId: params.branchId || moved?.branchId || undefined,
            isTherapy: true,
          },
        })
      );
      await loadGrids();
    } catch {
      toast.error("Failed to update therapy slot.");
    } finally {
      setMovingId(null);
      setSavingEdit(false);
    }
  };

  const handleBookSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatient) {
      toast.error("Please select a patient.");
      return;
    }
    if (!bookBranchId) {
      toast.error("Please choose a branch.");
      return;
    }
    const chosenSlots = bookTimeSlots.filter(
      (t) => !patientBookedSlotsInMatrix.has(t)
    );
    if (chosenSlots.length === 0) {
      toast.error("Please select at least one available time slot.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/crm/therapy-slots/book", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branchId: bookBranchId,
          patientId: selectedPatient.id,
          isWalkIn: bookIsWalkIn,
          visitType: prescribedTherapy?.setting === "tele" ? "TELECOMMUNICATION" : "ON_CENTRE",
          bookingChannel: bookIsWalkIn ? "WALK_IN" : "WEB",
          sessions: chosenSlots.map((slot) => ({
            appointmentDate: dateStr,
            timeSlot: slot,
            stationNumber: chosenSlots.length === 1 ? bookStationNumber : null,
          })),
          followUpDate: bookFollowUp || null,
          remarks: bookRemarks || null,
          carePlanId: prescribedTherapy?.id ?? null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        toast.error(data?.error || "Could not book therapy slot.");
        return;
      }
      const bookedList = Array.isArray(data.appointments) ? data.appointments : [];
      if (bookedList.length > 1) {
        toast.success(
          `Booked ${selectedPatient.fullName} for ${bookedList.length} sessions on ${dateStr} (${chosenSlots.map(formatTime12h).join(", ")})`
        );
      } else {
        const booked = bookedList[0];
        toast.success(
          `Booked ${selectedPatient.fullName} on S${booked?.therapyStationNumber ?? "?"} at ${formatTime12h(chosenSlots[0])}`
        );
      }
      setBookOpen(false);
      invalidateSwrCache("appts:list:");
      invalidateSwrCache("opd:appts:");
      invalidateSwrCache("dashboard:appts:");
      window.dispatchEvent(
        new CustomEvent("hms-appointments-updated", {
          detail: { appointmentDate: dateStr, branchId: bookBranchId, isTherapy: true },
        })
      );
      await loadGrids();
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
      invalidateSwrCache("appts:list:");
      invalidateSwrCache("opd:appts:");
      invalidateSwrCache("dashboard:appts:");
      window.dispatchEvent(new Event("hms-appointments-updated"));
      await loadGrids();
    } catch {
      toast.error("Status update failed.");
    } finally {
      setUpdatingStatus(false);
    }
  };

  const totalBookedAll = branchMatrices.reduce((acc, bm) => acc + bm.matrix.stats.totalBooked, 0);
  const totalCapAll = branchMatrices.reduce((acc, bm) => acc + bm.matrix.stats.totalCapacity, 0);

  return (
    <div className="space-y-1.5">
      {/* Compact Unified Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2">
          {/* Date Stepper */}
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              onClick={() => setDateStr((d) => shiftDate(d, -1))}
              className="rounded p-1 text-slate-600 hover:bg-white hover:text-slate-900 cursor-pointer"
              aria-label="Previous day"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <input
              type="date"
              value={dateStr}
              onChange={(e) => setDateStr(e.target.value)}
              className="bg-transparent px-1.5 text-[11px] font-semibold text-slate-800 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setDateStr((d) => shiftDate(d, 1))}
              className="rounded p-1 text-slate-600 hover:bg-white hover:text-slate-900 cursor-pointer"
              aria-label="Next day"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setDateStr(getLocalDateStr())}
            className="h-7 px-2.5 text-[11px]"
          >
            Today
          </Button>

          {/* Centre-wise vs All Centres Switcher Pills */}
          {branchList.length > 1 && (
            <div className="flex flex-wrap items-center gap-1 border-l border-slate-200 pl-2">
              <button
                type="button"
                onClick={() => setLocalBranchFilter("all")}
                className={cn(
                  "rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold transition-colors cursor-pointer",
                  localBranchFilter === "all"
                    ? "border-[#2563EB] bg-blue-50 text-[#2563EB]"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                )}
              >
                All Centres ({branchList.length})
              </button>
              {branchList.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setLocalBranchFilter(b.id)}
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold transition-colors cursor-pointer",
                    localBranchFilter === b.id
                      ? "border-[#2563EB] bg-blue-50 text-[#2563EB]"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  )}
                >
                  {b.name}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative">
            <Search className="absolute left-2 top-1.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={gridFilter}
              onChange={(e) => setGridFilter(e.target.value)}
              placeholder="Filter patient..."
              className="h-7 w-36 rounded-lg border border-slate-200 bg-slate-50 pl-6.5 pr-2 text-[11px] text-slate-800 placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none"
            />
          </div>
          {totalCapAll > 0 && (
            <span className="hidden sm:inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700">
              <Users className="h-3 w-3" />
              {totalBookedAll}/{totalCapAll}
            </span>
          )}
          <Link
            href="/settings/therapy-slots"
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Settings className="h-3 w-3 text-slate-500" />
            Settings
          </Link>
          {branchMatrices[0] && (
            <Button
              type="button"
              size="sm"
              onClick={() => openQuickBook(branchMatrices[0])}
              className="h-7 gap-1 bg-[#2563EB] px-2.5 hover:bg-blue-700 text-[11px] text-white"
            >
              <Plus className="h-3 w-3" />
              Book
            </Button>
          )}
        </div>
      </div>

      {/* Per-Branch Compact Matrices */}
      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-14 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" />
          Loading therapy grids...
        </div>
      ) : branchMatrices.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white py-12 text-center text-xs text-slate-500">
          No active clinic branches found.
        </div>
      ) : (
        <div className="space-y-2">
          {branchMatrices.map((bm) => {
            const { matrix } = bm;
            const isMulti = branchMatrices.length > 1;
            const isCollapsed = Boolean(collapsedBranches[bm.branchId]);
            const pct =
              matrix.stats.totalCapacity > 0
                ? Math.min(
                    100,
                    Math.round((matrix.stats.totalBooked / matrix.stats.totalCapacity) * 100)
                  )
                : 0;

            return (
              <div
                key={bm.branchId}
                className="overflow-hidden rounded-xl border border-slate-300/80 bg-white shadow-2xs"
              >
                {/* Compact Branch Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-2.5 py-1">
                  <div className="flex items-center gap-2 min-w-0">
                    {isMulti && (
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedBranches((prev) => ({
                            ...prev,
                            [bm.branchId]: !prev[bm.branchId],
                          }))
                        }
                        className="rounded p-0.5 text-slate-500 hover:bg-white hover:text-slate-800 cursor-pointer"
                        aria-label={isCollapsed ? "Expand branch grid" : "Collapse branch grid"}
                      >
                        {isCollapsed ? (
                          <ChevronDown className="h-4 w-4" />
                        ) : (
                          <ChevronUp className="h-4 w-4" />
                        )}
                      </button>
                    )}
                    <Building2 className="h-3.5 w-3.5 text-[#2563EB] shrink-0" />
                    <span className="text-xs font-bold text-slate-900 truncate">
                      {bm.branchName}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-white border border-slate-200 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-600">
                      <Clock className="h-2.5 w-2.5 text-slate-400" />
                      {formatCompactTime(matrix.config.startTime)}–
                      {formatCompactTime(matrix.config.closingTime)} ·{" "}
                      {matrix.config.slotDurationMinutes}m
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="hidden sm:flex items-center gap-1.5">
                      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#2563EB] to-emerald-500 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="font-mono text-[10px] font-semibold text-slate-600">
                        {matrix.stats.totalBooked}/{matrix.stats.totalCapacity} ({pct}%)
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={expandingBranchId === bm.branchId || matrix.config.stationCount >= 24}
                      onClick={() => void handleExpandStation(bm.branchId)}
                      className="h-6 px-2 text-[10px] font-semibold gap-0.5 border-blue-200 bg-blue-50 text-[#2563EB] hover:bg-blue-100"
                    >
                      {expandingBranchId === bm.branchId ? (
                        <Loader2 className="h-2.5 w-2.5 animate-spin" />
                      ) : (
                        <Plus className="h-2.5 w-2.5" />
                      )}
                      Station
                    </Button>
                  </div>
                </div>

                {/* Compact Fit-to-Screen Table (table-fixed, no wide horizontal scroll for S1–S6) */}
                {!isCollapsed && (
                  <>
                    {!matrix.isDayActive ? (
                      <div className="py-8 text-center text-xs text-slate-500 space-y-1">
                        <Calendar className="mx-auto h-6 w-6 text-slate-300" />
                        <p className="font-semibold text-slate-700">Closed on this weekday</p>
                      </div>
                    ) : (
                      <div className={cn(matrix.stations.length > 8 && "overflow-x-auto")}>
                        <table className="w-full table-fixed border-collapse text-[10px]">
                          <thead>
                            <tr className="bg-slate-100/70 text-slate-600">
                              <th className="w-[88px] border-b border-r border-slate-200 px-1.5 py-1 text-left text-[9.5px] font-bold uppercase tracking-wider">
                                Time
                              </th>
                              {matrix.stations.map((st) => (
                                <th
                                  key={st.stationNumber}
                                  className="border-b border-r border-slate-200 px-1 py-1 text-center text-[9.5px] font-bold uppercase tracking-wider truncate"
                                  title={st.label}
                                >
                                  {st.label}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {matrix.slots.map((slot) => (
                              <tr key={slot.startTime}>
                                <td
                                  title={`${formatCompactTime(slot.startTime)} – ${formatCompactTime(slot.endTime)} · ${slot.bookedCount}/${matrix.config.stationCount} booked`}
                                  className="border-b border-r border-slate-200 bg-slate-50/70 px-1.5 py-0.5 align-middle"
                                >
                                  <div className="flex items-center justify-between gap-1 leading-none">
                                    <span className="font-mono text-[10px] font-bold text-slate-900">
                                      {formatCompactTime(slot.startTime)}
                                    </span>
                                    <span className="font-mono text-[8.5px] text-slate-400">
                                      {slot.bookedCount}/{matrix.config.stationCount}
                                    </span>
                                  </div>
                                </td>
                                {slot.cells.map((cell) => {
                                  const b = cell.booking;
                                  if (!b) {
                                    const isDropTarget =
                                      dragOverCell?.branchId === bm.branchId &&
                                      dragOverCell?.timeSlot === slot.startTime &&
                                      dragOverCell?.stationNumber === cell.stationNumber;
                                    const canAcceptDrop =
                                      Boolean(draggingBooking) &&
                                      draggingBooking?.branchId === bm.branchId;
                                    return (
                                      <td
                                        key={cell.stationNumber}
                                        onDragOver={(e) => {
                                          if (!canAcceptDrop) return;
                                          e.preventDefault();
                                          e.dataTransfer.dropEffect = "move";
                                          if (!isDropTarget) {
                                            setDragOverCell({
                                              branchId: bm.branchId,
                                              timeSlot: slot.startTime,
                                              stationNumber: cell.stationNumber,
                                            });
                                          }
                                        }}
                                        onDragLeave={(e) => {
                                          if (
                                            isDropTarget &&
                                            !e.currentTarget.contains(e.relatedTarget as Node | null)
                                          ) {
                                            setDragOverCell(null);
                                          }
                                        }}
                                        onDrop={(e) => {
                                          e.preventDefault();
                                          const dragged = draggingBooking;
                                          setDragOverCell(null);
                                          setDraggingBooking(null);
                                          if (!dragged || dragged.branchId !== bm.branchId) return;
                                          if (
                                            dragged.booking.timeSlot === slot.startTime &&
                                            dragged.booking.stationNumber === cell.stationNumber
                                          ) {
                                            return;
                                          }
                                          void handleMoveBooking({
                                            appointmentId: dragged.booking.id,
                                            patientName: dragged.booking.patientName,
                                            appointmentDate: dateStr,
                                            timeSlot: slot.startTime,
                                            stationNumber: cell.stationNumber,
                                            branchId: bm.branchId,
                                          });
                                        }}
                                        className={cn(
                                          "border-b border-r border-slate-200/80 p-[1.5px] align-middle transition-colors",
                                          isDropTarget && "bg-blue-100/80"
                                        )}
                                      >
                                        <button
                                          type="button"
                                          onClick={() =>
                                            openQuickBook(bm, slot.startTime, cell.stationNumber)
                                          }
                                          className={cn(
                                            "flex h-[22px] w-full items-center justify-center rounded border border-dashed text-[8.5px] font-semibold transition-colors cursor-pointer",
                                            isDropTarget
                                              ? "border-[#2563EB] bg-blue-50 text-[#2563EB]"
                                              : canAcceptDrop
                                                ? "border-blue-200/70 bg-blue-50/20 text-blue-400"
                                                : "border-transparent text-transparent hover:border-blue-300 hover:bg-blue-50/60 hover:text-[#2563EB]"
                                          )}
                                        >
                                          {isDropTarget ? `Drop → S${cell.stationNumber}` : `+ S${cell.stationNumber}`}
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
                                  const isBeingDragged = draggingBooking?.booking.id === b.id;
                                  const isMoving = movingId === b.id;

                                  return (
                                    <td
                                      key={cell.stationNumber}
                                      onDragOver={(e) => {
                                        if (!draggingBooking || isBeingDragged) return;
                                        e.dataTransfer.dropEffect = "none";
                                      }}
                                      className="border-b border-r border-slate-200/80 p-[1.5px] align-middle"
                                    >
                                      <button
                                        type="button"
                                        draggable={
                                          b.status !== "cancelled" &&
                                          b.status !== "completed" &&
                                          !isMoving
                                        }
                                        onDragStart={(e) => {
                                          setDraggingBooking({ booking: b, branchId: bm.branchId });
                                          e.dataTransfer.effectAllowed = "move";
                                          e.dataTransfer.setData("text/plain", b.id);
                                        }}
                                        onDragEnd={() => {
                                          setDraggingBooking(null);
                                          setDragOverCell(null);
                                        }}
                                        onClick={() => handleBookingClick(b, bm.branchId)}
                                        title={
                                          b.seriesId
                                            ? `${b.patientName} (#${b.tokenNumber}, Session ${b.sessionNumber || "?"}/${b.totalSessions || "?"})${b.sameDayBookingCount > 1 ? ` · ${b.sameDayBookingCount} slots today: ${(b.sameDaySlots || []).map(formatTime12h).join(", ")}` : ""} — Drag to move or click to open`
                                            : `${b.patientName} (#${b.tokenNumber}, ${style.label})${b.sameDayBookingCount > 1 ? ` · ${b.sameDayBookingCount} slots today: ${(b.sameDaySlots || []).map(formatTime12h).join(", ")}` : ""} — Drag to move or click to edit`
                                        }
                                        className={cn(
                                          "group flex h-[22px] w-full items-center justify-between gap-1 rounded border border-slate-200/70 border-l-[3px] px-1 py-0 text-left transition-all",
                                          b.status !== "cancelled" && b.status !== "completed"
                                            ? "cursor-grab active:cursor-grabbing"
                                            : "cursor-pointer",
                                          style.border,
                                          style.bg,
                                          !isMatch && "opacity-25 grayscale",
                                          isBeingDragged && "opacity-40 ring-1 ring-[#2563EB]",
                                          isMoving && "opacity-60 pointer-events-none"
                                        )}
                                      >
                                        <span className="flex items-center gap-0.5 min-w-0">
                                          <GripVertical className="h-2.5 w-2.5 shrink-0 text-slate-300 group-hover:text-slate-500" />
                                          <span
                                            className={cn("h-1.5 w-1.5 rounded-full shrink-0", style.dot)}
                                          />
                                          <span className="font-semibold text-slate-900 truncate text-[10px] leading-none">
                                            {b.patientName}
                                          </span>
                                        </span>
                                        <span className="flex items-center gap-0.5 shrink-0 font-mono text-[8.5px] text-slate-500 leading-none">
                                          {b.seriesId && b.sessionNumber && b.totalSessions ? (
                                            <span className="inline-flex items-center gap-0.5 rounded bg-blue-100/80 px-1 font-semibold text-blue-700">
                                              {b.sessionNumber}/{b.totalSessions}
                                            </span>
                                          ) : (
                                            <span>#{b.tokenNumber}</span>
                                          )}
                                          {b.visitType === "TELECOMMUNICATION" && (
                                            <span
                                              className="inline-flex items-center rounded bg-sky-100 px-1 font-sans text-[8px] font-bold text-sky-700"
                                              title="Teleconsultation"
                                            >
                                              Tele
                                            </span>
                                          )}
                                          {b.sameDayBookingCount > 1 && (
                                            <span
                                              className="inline-flex items-center gap-0.5 rounded bg-indigo-100 px-1 font-bold text-indigo-700"
                                              title={`${b.sameDayBookingCount} sessions today`}
                                            >
                                              <Repeat className="h-2 w-2" />
                                              {b.sameDayBookingCount}
                                            </span>
                                          )}
                                        </span>
                                      </button>
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {matrix.unalignedBookings.length > 0 && (
                      <div className="border-t border-amber-200 bg-amber-50/70 px-3 py-2 flex flex-wrap items-center gap-1.5 text-[10.5px]">
                        <span className="inline-flex items-center gap-1 font-bold text-amber-900 mr-1">
                          <AlertTriangle className="h-3 w-3 text-amber-600" />
                          Outside current grid ({matrix.unalignedBookings.length}):
                        </span>
                        {matrix.unalignedBookings.map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => handleBookingClick(b, bm.branchId)}
                            className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-white px-2 py-0.5 text-slate-800 hover:bg-amber-50 cursor-pointer"
                          >
                            <span className="font-semibold">{b.patientName}</span>
                            <span className="font-mono text-[9.5px] text-slate-500">
                              {formatCompactTime(b.timeSlot)}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Quick Book Therapy Slot Modal */}
      <Dialog open={bookOpen} onOpenChange={setBookOpen}>
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900">
              Book Therapy Station Slot
            </DialogTitle>
            <p className="text-[11px] text-slate-500">
              {bookBranchName ? `${bookBranchName} · ` : ""}
              {dateStr}
            </p>
          </DialogHeader>
          <form onSubmit={handleBookSubmit} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                  Booking Type
                </label>
                <div className="inline-flex w-full rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                  <button
                    type="button"
                    onClick={() => setBookIsWalkIn(false)}
                    className={cn(
                      "flex-1 rounded-md py-1 text-[11px] font-semibold cursor-pointer",
                      !bookIsWalkIn ? "bg-white text-slate-900 shadow-2xs" : "text-slate-500"
                    )}
                  >
                    Scheduled
                  </button>
                  <button
                    type="button"
                    onClick={() => setBookIsWalkIn(true)}
                    className={cn(
                      "flex-1 rounded-md py-1 text-[11px] font-semibold cursor-pointer",
                      bookIsWalkIn ? "bg-amber-500 text-white shadow-2xs" : "text-slate-500"
                    )}
                  >
                    Walk-In
                  </button>
                </div>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                  Station {bookTimeSlots.length > 1 ? "(Auto for multi-slot)" : ""}
                </label>
                <select
                  disabled={bookTimeSlots.length > 1}
                  value={bookTimeSlots.length > 1 ? "" : (bookStationNumber ?? "")}
                  onChange={(e) =>
                    setBookStationNumber(e.target.value ? Number(e.target.value) : null)
                  }
                  className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
                >
                  <option value="">Auto-assign next free</option>
                  {(bookMatrixRef?.stations || []).map((st) => {
                    const slotRow = bookMatrixRef?.slots.find((s) => s.startTime === (bookTimeSlots[0] || bookTimeSlot));
                    const cell = slotRow?.cells.find((c) => c.stationNumber === st.stationNumber);
                    const occupied = Boolean(cell?.booking);
                    return (
                      <option
                        key={st.stationNumber}
                        value={st.stationNumber}
                        disabled={occupied}
                      >
                        {st.label} {occupied ? `(Booked: ${cell?.booking?.patientName})` : "(Free)"}
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-semibold text-slate-600">
                  Time Slots — pick 1 or more ({bookMatrixRef?.config.stationCount ?? 6} stations/slot)
                </label>
                {bookTimeSlots.length > 0 && (
                  <span className="text-[10.5px] font-bold text-[#2563EB]">
                    {bookTimeSlots.length} selected
                  </span>
                )}
              </div>
              {patientBookedSlotsInMatrix.size > 0 && (
                <div className="mb-1.5 rounded-md border border-indigo-200 bg-indigo-50/70 px-2.5 py-1 text-[10.5px] text-indigo-800">
                  Already booked today:{" "}
                  <span className="font-bold">
                    {Array.from(patientBookedSlotsInMatrix)
                      .sort()
                      .map((t) => formatTime12h(t))
                      .join(", ")}
                  </span>
                  . Pick any other open slot(s).
                </div>
              )}
              <div className="grid grid-cols-3 gap-1.5 max-h-40 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50/60 p-1.5">
                {(bookMatrixRef?.slots || []).map((s) => {
                  const isAlreadyBooked = patientBookedSlotsInMatrix.has(s.startTime);
                  const isSelected = bookTimeSlots.includes(s.startTime) && !isAlreadyBooked;
                  const isFull = s.openCount <= 0;
                  const isToday = dateStr === getLocalDateStr();
                  const now = new Date();
                  const nowMin = now.getHours() * 60 + now.getMinutes();
                  const isPast = isToday && timeToMinutes(s.endTime) <= nowMin;
                  const isOngoing =
                    isToday &&
                    timeToMinutes(s.startTime) <= nowMin &&
                    timeToMinutes(s.endTime) > nowMin;
                  const disabled = isAlreadyBooked || isFull;
                  return (
                    <button
                      key={s.startTime}
                      type="button"
                      disabled={disabled}
                      onClick={() => toggleQuickBookSlot(s.startTime)}
                      className={cn(
                        "flex flex-col items-start rounded-md border px-2 py-1 text-left transition-all",
                        isAlreadyBooked
                          ? "border-indigo-200 bg-indigo-50 text-indigo-400 cursor-not-allowed"
                          : isFull
                            ? "border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed"
                            : isSelected
                              ? "border-[#2563EB] bg-blue-50 ring-1 ring-[#2563EB]/30 text-blue-900 cursor-pointer"
                              : "border-slate-200 bg-white text-slate-800 hover:border-blue-300 cursor-pointer"
                      )}
                    >
                      <span className="font-mono text-[10.5px] font-bold flex items-center justify-between w-full gap-1">
                        <span>{formatTime12h(s.startTime)}</span>
                        {isAlreadyBooked && (
                          <span className="rounded bg-indigo-100 px-1 text-[8px] font-sans text-indigo-700">
                            Booked
                          </span>
                        )}
                      </span>
                      <span className="text-[9px] font-medium text-slate-500">
                        {isAlreadyBooked
                          ? "Same patient"
                          : isFull
                            ? "Full"
                            : `${s.openCount} free${isOngoing ? " · now" : isPast ? " · past" : ""}`}
                      </span>
                    </button>
                  );
                })}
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
                      placeholder="Search patient by name, phone, or MRD..."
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

            {selectedPatient && (
              <PrescribedTherapyPicker
                key={selectedPatient.id}
                patientId={selectedPatient.id}
                value={prescribedTherapy}
                onChange={setPrescribedTherapy}
              />
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                  Follow-up Date (Optional)
                </label>
                <Input
                  type="date"
                  value={bookFollowUp}
                  onChange={(e) => setBookFollowUp(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                  Remarks (Optional)
                </label>
                <Input
                  value={bookRemarks}
                  onChange={(e) => setBookRemarks(e.target.value)}
                  placeholder="Protocol, eye preference..."
                  className="h-9 text-xs"
                />
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => setBookOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={submitting}
                className="bg-[#2563EB] hover:bg-blue-700 text-white"
              >
                {submitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                Confirm {bookTimeSlots.filter((t) => !patientBookedSlotsInMatrix.has(t)).length > 1 ? `${bookTimeSlots.filter((t) => !patientBookedSlotsInMatrix.has(t)).length} Slots` : "Slot"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Single-Day Session Detail Modal */}
      <Dialog open={Boolean(activeBooking)} onOpenChange={(o) => !o && setActiveBooking(null)}>
        <DialogContent className="sm:max-w-[430px]">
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
                      {formatTime12h(activeBooking.timeSlot)} –{" "}
                      {formatTime12h(activeBooking.endTime)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold uppercase text-slate-400">Phone</div>
                    <div className="font-mono font-semibold">
                      {activeBooking.patientPhone || "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold uppercase text-slate-400">Station</div>
                    <div className="font-mono font-bold text-slate-900">
                      S{activeBooking.stationNumber ?? "?"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold uppercase text-slate-400">
                      Follow-up
                    </div>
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
                {activeBooking.sameDayBookingCount > 1 && (
                  <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 p-2.5 space-y-1">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-indigo-700 flex items-center gap-1">
                      <Repeat className="h-3 w-3" />
                      All Sessions Today ({activeBooking.sameDayBookingCount})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(activeBooking.sameDaySlots || [activeBooking.timeSlot]).map((slotTime, i) => (
                        <span
                          key={`${slotTime}-${i}`}
                          className={cn(
                            "rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-semibold",
                            slotTime === activeBooking.timeSlot
                              ? "border-indigo-400 bg-indigo-100 text-indigo-900"
                              : "border-indigo-200 bg-white text-indigo-700"
                          )}
                        >
                          {formatTime12h(slotTime)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditMode((v) => !v);
                      setEditDate(activeBooking.appointmentDate);
                      setEditTimeSlot(activeBooking.timeSlot);
                      setEditStation(activeBooking.stationNumber);
                      setEditFollowUp(activeBooking.followUpDate || "");
                      setEditRemarks(activeBooking.remarks || "");
                    }}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold cursor-pointer",
                      editMode
                        ? "border-blue-300 bg-blue-50 text-[#2563EB]"
                        : "border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:text-[#2563EB]"
                    )}
                  >
                    <Pencil className="h-3 w-3" />
                    {editMode ? "Close Edit" : "Edit / Postpone"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const targetBm = branchMatrices.find(
                        (bm) => bm.branchId === activeBookingBranchId
                      ) || branchMatrices[0];
                      const pat: PatientSearchRow = {
                        id: activeBooking.patientId,
                        fullName: activeBooking.patientName,
                        phone: activeBooking.patientPhone,
                        uhid: activeBooking.patientUhid,
                      };
                      setActiveBooking(null);
                      if (targetBm) openQuickBook(targetBm, undefined, null, pat);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:underline cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                    Book Another Slot
                  </button>
                  <button
                    type="button"
                    onClick={() => setConsentModalOpen(true)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer"
                  >
                    <FileSignature className="h-3.5 w-3.5" />
                    Consent
                  </button>
                  <Link
                    href={`/patients/${activeBooking.patientId}`}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563EB] hover:underline"
                  >
                    Profile
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                </div>

                {editMode && (() => {
                  const targetBm = branchMatrices.find(
                    (bm) => bm.branchId === activeBookingBranchId
                  ) || branchMatrices[0];
                  const activeEditMatrix =
                    editDate && editDate !== dateStr && editMatrix?.date === editDate
                      ? editMatrix
                      : targetBm?.matrix;
                  const slotOpts = activeEditMatrix?.slots || [];
                  const stationOpts = activeEditMatrix?.stations || [];
                  const selectedSlotRow = slotOpts.find((s) => s.startTime === editTimeSlot);
                  return (
                    <div className="rounded-lg border border-blue-200 bg-blue-50/40 p-2.5 space-y-2">
                      <div className="text-[11px] font-bold text-slate-900">
                        Reschedule / Postpone or Edit Slot
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">
                            Date (Postpone)
                          </label>
                          <Input
                            type="date"
                            value={editDate}
                            onChange={(e) => {
                              setEditDate(e.target.value);
                              if (e.target.value !== dateStr) setEditStation(null);
                            }}
                            className="h-8 bg-white text-xs"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">
                            Time Slot
                          </label>
                          <select
                            value={editTimeSlot}
                            onChange={(e) => setEditTimeSlot(e.target.value)}
                            className="h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-900"
                          >
                            {slotOpts.length > 0 ? (
                              slotOpts.map((s) => (
                                <option key={s.startTime} value={s.startTime}>
                                  {formatTime12h(s.startTime)} ({s.openCount} free)
                                </option>
                              ))
                            ) : (
                              <option value={editTimeSlot}>{formatTime12h(editTimeSlot)}</option>
                            )}
                          </select>
                        </div>
                        <div>
                          <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">
                            Station
                          </label>
                          <select
                            value={editStation ?? ""}
                            onChange={(e) =>
                              setEditStation(e.target.value ? Number(e.target.value) : null)
                            }
                            className="h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-900"
                          >
                            <option value="">Auto-assign free</option>
                            {stationOpts.map((st) => {
                              const occ = selectedSlotRow?.cells.find(
                                (c) => c.stationNumber === st.stationNumber
                              )?.booking;
                              const isSelf = occ?.id === activeBooking.id;
                              const blocked = Boolean(occ && !isSelf);
                              return (
                                <option
                                  key={st.stationNumber}
                                  value={st.stationNumber}
                                  disabled={blocked}
                                >
                                  {st.label}{" "}
                                  {isSelf
                                    ? "(Current)"
                                    : blocked
                                      ? `(Booked: ${occ?.patientName})`
                                      : "(Free)"}
                                </option>
                              );
                            })}
                          </select>
                        </div>
                        <div>
                          <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">
                            Follow-up Date
                          </label>
                          <Input
                            type="date"
                            value={editFollowUp}
                            onChange={(e) => setEditFollowUp(e.target.value)}
                            className="h-8 bg-white text-xs"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">
                          Remarks / Postpone Reason
                        </label>
                        <Input
                          value={editRemarks}
                          onChange={(e) => setEditRemarks(e.target.value)}
                          placeholder="e.g. Patient requested evening slot / postponed by 1 day"
                          className="h-8 bg-white text-xs"
                        />
                      </div>
                      <div className="flex justify-end gap-1.5 pt-0.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setEditMode(false)}
                          className="h-7 text-[11px]"
                        >
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={savingEdit}
                          onClick={() =>
                            void handleMoveBooking({
                              appointmentId: activeBooking.id,
                              patientName: activeBooking.patientName,
                              appointmentDate: editDate,
                              timeSlot: editTimeSlot,
                              stationNumber: editStation,
                              followUpDate: editFollowUp,
                              remarks: editRemarks,
                              branchId: activeBookingBranchId,
                              closeModal: true,
                            })
                          }
                          className="h-7 bg-[#2563EB] hover:bg-blue-700 text-white text-[11px]"
                        >
                          {savingEdit && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
                          Save Changes
                        </Button>
                      </div>
                    </div>
                  );
                })()}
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
                      Arrived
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
                      Start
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
      {activeBooking && (
        <SendConsentFormModal
          open={consentModalOpen}
          onOpenChange={setConsentModalOpen}
          patientId={activeBooking.patientId}
          patientName={activeBooking.patientName}
          patientPhone={activeBooking.patientPhone}
          appointmentId={activeBooking.id}
          branchId={activeBookingBranchId}
          appointmentTypeCode={activeBooking.appointmentTypeName || "THERAPY"}
          initialCategory="CONSENT"
        />
      )}
    </div>
  );
}
