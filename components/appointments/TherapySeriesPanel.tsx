"use client";

import * as React from "react";
import Link from "next/link";
import {
  Ban,
  CalendarClock,
  CalendarPlus,
  CalendarRange,
  ChevronRight,
  Clock,
  ExternalLink,
  FileText,
  IndianRupee,
  Loader2,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Stethoscope,
  Trash2,
  Users,
  FileSignature,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  formatSessionLabel,
  formatSlot12h,
  getLocalDateStr,
  mapDbAppointmentToUi,
} from "@/utils/appointment-time";
import type { Appointment } from "@/types/hms";
import { AppointmentDetailsPopover } from "@/components/appointments/AppointmentDetailsPopover";
import { SendConsentFormModal } from "@/components/forms/SendConsentFormModal";

export interface TherapySeriesSummary {
  seriesId: string;
  patientId: string;
  patientName?: string | null;
  patientPhone?: string | null;
  patientUhid?: string | null;
  doctorId: string;
  doctorName?: string | null;
  branchId?: string | null;
  branchName?: string | null;
  department: string;
  appointmentTypeId?: string | null;
  appointmentTypeName?: string | null;
  totalSessions: number;
  completedSessions: number;
  cancelledSessions: number;
  upcomingSessions: number;
  firstSessionDate: string;
  lastSessionDate: string;
  nextSessionDate?: string | null;
  status: "ACTIVE" | "COMPLETED" | "CANCELLED";
  createdAt: string;
}

interface TherapySeriesPanelProps {
  activeBranchId?: string | null;
  focusSeriesId?: string | null;
  onFocusHandled?: () => void;
  onOpenBooking: () => void;
  onAppointmentsChanged?: () => void;
  /** Show a link to the dedicated /therapy-plans page (hidden when already on it). */
  showOpenFullPage?: boolean;
}

interface CarePlanDetailResponse {
  carePlan: {
    id: string;
    planName: string;
    diagnosis: string | null;
    notes: string | null;
    status: string;
    totalSessions: number;
    packagePrice: string;
    amountPaid: string;
    billingStatus: string;
    invoiceId: string | null;
    source: string;
    therapiesJson: Array<{
      therapyName: string;
      frequency?: string;
      duration?: string;
      instructions?: string;
    }>;
  };
  progress: {
    totalSessions: number;
    completedSessions: number;
    cancelledSessions: number;
    upcomingSessions: number;
    nextSessionDate: string | null;
    lastSessionDate: string | null;
    status: string;
  };
  appointments: Appointment[];
  invoice: {
    id: string;
    invoiceNumber: string;
    status: string;
    grandTotal: string;
    amountPaid: string;
    balanceDue: string;
    paymentStatus: string;
  } | null;
}

interface ExtendRow {
  appointmentDate: string;
  timeSlot: string;
  slotOptions: Array<{ timeSlot: string; localDisplay: string }>;
  loadingSlots: boolean;
}

function addDaysYmd(ymd: string, daysToAdd: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + daysToAdd);
  return dt.toISOString().slice(0, 10);
}

function statusBadgeClass(status: TherapySeriesSummary["status"]): string {
  if (status === "ACTIVE") return "bg-blue-50 text-blue-700 border-blue-200";
  if (status === "COMPLETED") return "bg-emerald-50 text-emerald-700 border-emerald-200";
  return "bg-slate-100 text-slate-600 border-slate-200";
}

export function TherapySeriesPanel({
  activeBranchId,
  focusSeriesId,
  onFocusHandled,
  onOpenBooking,
  onAppointmentsChanged,
  showOpenFullPage = true,
}: TherapySeriesPanelProps) {
  const [seriesList, setSeriesList] = React.useState<TherapySeriesSummary[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<
    "ALL" | "ACTIVE" | "COMPLETED" | "CANCELLED"
  >("ALL");

  const [selectedSeriesId, setSelectedSeriesId] = React.useState<string | null>(null);
  const [detailOpen, setDetailOpen] = React.useState(false);
  const [detailLoading, setDetailLoading] = React.useState(false);
  const [detail, setDetail] = React.useState<{
    summary: TherapySeriesSummary;
    appointments: Appointment[];
  } | null>(null);

  const [selectedAppointment, setSelectedAppointment] = React.useState<Appointment | null>(null);
  const [detailsPopoverOpen, setDetailsPopoverOpen] = React.useState(false);

  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [cancelReason, setCancelReason] = React.useState("");
  const [cancelFromDate, setCancelFromDate] = React.useState("");
  const [cancelling, setCancelling] = React.useState(false);

  const [extendOpen, setExtendOpen] = React.useState(false);
  const [extendRows, setExtendRows] = React.useState<ExtendRow[]>([]);
  const [extending, setExtending] = React.useState(false);

  const [shiftOpen, setShiftOpen] = React.useState(false);
  const [shiftDays, setShiftDays] = React.useState("1");
  const [shiftTimeSlot, setShiftTimeSlot] = React.useState("");
  const [shiftReason, setShiftReason] = React.useState("");
  const [shifting, setShifting] = React.useState(false);

  const [carePlanDetail, setCarePlanDetail] = React.useState<CarePlanDetailResponse | null>(null);
  const [carePlanLoading, setCarePlanLoading] = React.useState(false);
  const [invoicing, setInvoicing] = React.useState(false);
  const [editOpen, setEditOpen] = React.useState(false);
  const [editPlanName, setEditPlanName] = React.useState("");
  const [editDiagnosis, setEditDiagnosis] = React.useState("");
  const [editNotes, setEditNotes] = React.useState("");
  const [editPackagePrice, setEditPackagePrice] = React.useState("");
  const [savingEdit, setSavingEdit] = React.useState(false);
  const [consentModalOpen, setConsentModalOpen] = React.useState(false);

  const loadSeries = React.useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: "100" });
      if (activeBranchId) params.set("branchId", activeBranchId);
      const res = await fetch(`/api/crm/appointments/series?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && Array.isArray(data.series)) {
        setSeriesList(data.series);
      } else {
        toast.error(data.error || "Failed to load therapy plans");
      }
    } catch {
      toast.error("Network error while loading therapy plans");
    } finally {
      setLoading(false);
    }
  }, [activeBranchId]);

  const loadCarePlan = React.useCallback(async (carePlanId: string) => {
    setCarePlanLoading(true);
    try {
      const res = await fetch(`/api/crm/care-plans/${encodeURIComponent(carePlanId)}`);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setCarePlanDetail({
          carePlan: data.carePlan,
          progress: data.progress,
          appointments: data.appointments || [],
          invoice: data.invoice ?? null,
        });
      } else {
        setCarePlanDetail(null);
      }
    } catch {
      setCarePlanDetail(null);
    } finally {
      setCarePlanLoading(false);
    }
  }, []);

  const loadDetail = React.useCallback(
    async (seriesId: string) => {
      setDetailLoading(true);
      setCarePlanDetail(null);
      try {
        const res = await fetch(`/api/crm/appointments/series/${encodeURIComponent(seriesId)}`);
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success) {
          setDetail({
            summary: data.summary,
            appointments: (data.appointments || []).map((a: Record<string, unknown>) =>
              mapDbAppointmentToUi(a)
            ),
          });
        } else {
          toast.error(data.error || "Failed to load therapy plan");
        }
      } catch {
        toast.error("Network error while loading therapy plan");
      } finally {
        setDetailLoading(false);
      }
      void loadCarePlan(seriesId);
    },
    [loadCarePlan]
  );

  React.useEffect(() => {
    void loadSeries();
  }, [loadSeries]);

  React.useEffect(() => {
    if (!focusSeriesId) return;
    setSelectedSeriesId(focusSeriesId);
    setDetailOpen(true);
    void loadDetail(focusSeriesId);
    onFocusHandled?.();
  }, [focusSeriesId, loadDetail, onFocusHandled]);

  const filteredSeries = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return seriesList.filter((s) => {
      if (statusFilter !== "ALL" && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        (s.patientName || "").toLowerCase().includes(q) ||
        (s.patientUhid || "").toLowerCase().includes(q) ||
        (s.patientPhone || "").includes(q) ||
        (s.doctorName || "").toLowerCase().includes(q) ||
        (s.appointmentTypeName || "").toLowerCase().includes(q) ||
        s.seriesId.toLowerCase().includes(q)
      );
    });
  }, [seriesList, search, statusFilter]);

  const openSeries = (seriesId: string) => {
    setSelectedSeriesId(seriesId);
    setDetailOpen(true);
    void loadDetail(seriesId);
  };

  const refreshAll = React.useCallback(() => {
    void loadSeries();
    if (selectedSeriesId) void loadDetail(selectedSeriesId);
    onAppointmentsChanged?.();
  }, [loadSeries, loadDetail, selectedSeriesId, onAppointmentsChanged]);

  const handleCancelSeries = async () => {
    if (!selectedSeriesId) return;
    setCancelling(true);
    try {
      const res = await fetch(
        `/api/crm/appointments/series/${encodeURIComponent(selectedSeriesId)}/cancel`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            reason: cancelReason.trim() || undefined,
            fromDate: cancelFromDate || undefined,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to cancel therapy plan");
      }
      toast.success(
        `Cancelled ${data.cancelledCount} session${data.cancelledCount === 1 ? "" : "s"}${
          data.skippedCount ? ` (${data.skippedCount} preserved)` : ""
        }.`
      );
      setCancelOpen(false);
      setCancelReason("");
      setCancelFromDate("");
      refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to cancel therapy plan");
    } finally {
      setCancelling(false);
    }
  };

  const fetchSlotOptionsForRow = React.useCallback(
    async (idx: number, date: string) => {
      const summary = detail?.summary;
      if (!summary || !date) return;
      setExtendRows((prev) =>
        prev.map((row, i) => (i === idx ? { ...row, loadingSlots: true } : row))
      );
      try {
        const params = new URLSearchParams({
          doctorId: summary.doctorId,
          date,
        });
        if (summary.branchId) params.set("branchId", summary.branchId);
        if (summary.appointmentTypeId) params.set("appointmentTypeId", summary.appointmentTypeId);
        const res = await fetch(`/api/crm/appointments/slots?${params.toString()}`);
        const data = await res.json().catch(() => ({}));
        const options = Array.isArray(data.slots)
          ? data.slots.map((s: { timeSlot: string; localDisplay?: string }) => ({
              timeSlot: s.timeSlot,
              localDisplay: s.localDisplay || formatSlot12h(s.timeSlot),
            }))
          : [];
        setExtendRows((prev) =>
          prev.map((row, i) =>
            i === idx
              ? {
                  ...row,
                  loadingSlots: false,
                  slotOptions: options,
                  timeSlot: options.some((o: { timeSlot: string }) => o.timeSlot === row.timeSlot)
                    ? row.timeSlot
                    : options[0]?.timeSlot || "",
                }
              : row
          )
        );
      } catch {
        setExtendRows((prev) =>
          prev.map((row, i) => (i === idx ? { ...row, loadingSlots: false } : row))
        );
      }
    },
    [detail?.summary]
  );

  const openExtendDialog = () => {
    if (!detail) return;
    const last = detail.appointments[detail.appointments.length - 1];
    const baseDate = last?.appointmentDate || getLocalDateStr();
    const defaultDate = addDaysYmd(baseDate, 7);
    const defaultTime = last?.timeSlot || "";
    setExtendRows([
      {
        appointmentDate: defaultDate,
        timeSlot: defaultTime,
        slotOptions: [],
        loadingSlots: false,
      },
    ]);
    setExtendOpen(true);
    void fetchSlotOptionsForRow(0, defaultDate);
  };

  const addExtendRow = () => {
    const last = extendRows[extendRows.length - 1];
    const nextDate = last?.appointmentDate
      ? addDaysYmd(last.appointmentDate, 7)
      : addDaysYmd(getLocalDateStr(), 7);
    const nextIdx = extendRows.length;
    setExtendRows((prev) => [
      ...prev,
      {
        appointmentDate: nextDate,
        timeSlot: last?.timeSlot || "",
        slotOptions: [],
        loadingSlots: false,
      },
    ]);
    void fetchSlotOptionsForRow(nextIdx, nextDate);
  };

  const handleExtendRowDateChange = (idx: number, date: string) => {
    setExtendRows((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, appointmentDate: date, timeSlot: "" } : row))
    );
    void fetchSlotOptionsForRow(idx, date);
  };

  const handleExtendSeries = async () => {
    if (!selectedSeriesId) return;
    if (extendRows.length === 0) {
      toast.error("Add at least one session to extend the therapy plan.");
      return;
    }
    const invalid = extendRows.find((r) => !r.appointmentDate || !r.timeSlot);
    if (invalid) {
      toast.error("Please choose a date and an available time slot for every new session.");
      return;
    }
    setExtending(true);
    try {
      const res = await fetch(
        `/api/crm/appointments/series/${encodeURIComponent(selectedSeriesId)}/extend`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessions: extendRows.map((r) => ({
              appointmentDate: r.appointmentDate,
              timeSlot: r.timeSlot,
            })),
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to extend therapy plan");
      }
      toast.success(
        `Added ${data.addedCount} session${data.addedCount === 1 ? "" : "s"} — plan now has ${data.totalSessions} sessions.`
      );
      setExtendOpen(false);
      setExtendRows([]);
      refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to extend therapy plan");
    } finally {
      setExtending(false);
    }
  };

  const handleShiftSeries = async () => {
    if (!selectedSeriesId || !detail) return;
    const days = Number(shiftDays);
    if (!Number.isFinite(days) || days === 0) {
      toast.error("Enter a non-zero number of days to shift upcoming sessions.");
      return;
    }
    const upcoming = detail.appointments.filter((a) =>
      ["pending_approval", "scheduled", "arrived", "in_consultation"].includes(a.status)
    );
    if (upcoming.length === 0) {
      toast.error("This therapy plan has no upcoming sessions to reschedule.");
      return;
    }
    setShifting(true);
    try {
      const res = await fetch(
        `/api/crm/appointments/series/${encodeURIComponent(selectedSeriesId)}/reschedule`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessions: upcoming.map((a) => ({
              appointmentId: a.id,
              appointmentDate: addDaysYmd(a.appointmentDate, days),
              timeSlot: shiftTimeSlot || a.timeSlot,
            })),
            reason: shiftReason.trim() || `Therapy plan shifted by ${days} day(s)`,
            requestApprovalIfNeeded: true,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to reschedule therapy plan");
      }
      toast.success(
        `Rescheduled ${data.rescheduledCount} session${data.rescheduledCount === 1 ? "" : "s"}.`
      );
      setShiftOpen(false);
      setShiftDays("1");
      setShiftTimeSlot("");
      setShiftReason("");
      refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to reschedule therapy plan");
    } finally {
      setShifting(false);
    }
  };

  const openEditDialog = () => {
    if (!carePlanDetail) return;
    setEditPlanName(carePlanDetail.carePlan.planName || "");
    setEditDiagnosis(carePlanDetail.carePlan.diagnosis || "");
    setEditNotes(carePlanDetail.carePlan.notes || "");
    setEditPackagePrice(carePlanDetail.carePlan.packagePrice || "0");
    setEditOpen(true);
  };

  const handleSavePlan = async () => {
    if (!selectedSeriesId) return;
    if (!editPlanName.trim()) {
      toast.error("Plan name cannot be empty.");
      return;
    }
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/crm/care-plans/${encodeURIComponent(selectedSeriesId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planName: editPlanName.trim(),
          diagnosis: editDiagnosis.trim() || null,
          notes: editNotes.trim() || null,
          packagePrice: editPackagePrice.trim() || "0",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update care plan");
      }
      toast.success("Therapy plan updated.");
      setEditOpen(false);
      refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update therapy plan");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCreatePackageInvoice = async () => {
    if (!selectedSeriesId || !carePlanDetail) return;
    setInvoicing(true);
    try {
      const res = await fetch(
        `/api/crm/care-plans/${encodeURIComponent(selectedSeriesId)}/invoice`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ packagePrice: carePlanDetail.carePlan.packagePrice }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to create package invoice");
      }
      toast.success(
        data.alreadyInvoiced
          ? `Package invoice ${data.invoice?.invoiceNumber || ""} already exists.`
          : `Package invoice ${data.invoice?.invoiceNumber || ""} issued.`
      );
      refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create package invoice");
    } finally {
      setInvoicing(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <CalendarRange className="h-4 w-4 text-[#2563EB]" />
              Therapy Plans
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Multi-day therapy, rehabilitation &amp; follow-up plans with session progress,
              extend, reschedule and cancel controls.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {showOpenFullPage && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                asChild
                className="h-8 text-xs gap-1"
              >
                <Link href="/therapy-plans">
                  <ExternalLink className="h-3.5 w-3.5" />
                  Full Page
                </Link>
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void loadSeries()}
              disabled={loading}
              className="h-8 text-xs gap-1"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={onOpenBooking}
              className="h-8 text-xs gap-1 bg-[#2563EB] hover:bg-blue-700 text-white"
            >
              <CalendarPlus className="h-3.5 w-3.5" />
              Book New Therapy Plan
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by patient, MRD, phone, doctor or service..."
              className="pl-8 h-8 text-xs bg-slate-50 border-slate-200"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as "ALL" | "ACTIVE" | "COMPLETED" | "CANCELLED")
            }
            className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700"
          >
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="COMPLETED">Completed</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
        </div>
      </div>

      {/* Loading / Empty / Grid */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" />
          Loading therapy plans...
        </div>
      ) : filteredSeries.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <div className="w-12 h-12 rounded-full bg-blue-50 border border-blue-200 flex items-center justify-center mx-auto text-[#2563EB]">
            <CalendarRange className="h-5 w-5" />
          </div>
          <div className="text-sm font-bold text-slate-800">No therapy plans found</div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Book a multi-day therapy or follow-up plan from the booking modal to track session
            progress here.
          </p>
          <Button
            type="button"
            size="sm"
            onClick={onOpenBooking}
            className="mt-1 h-8 text-xs gap-1 bg-[#2563EB] hover:bg-blue-700 text-white"
          >
            <CalendarPlus className="h-3.5 w-3.5" />
            Book New Therapy Plan
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          {filteredSeries.map((s) => {
            const progressPct =
              s.totalSessions > 0
                ? Math.round((s.completedSessions / s.totalSessions) * 100)
                : 0;
            return (
              <button
                key={s.seriesId}
                type="button"
                onClick={() => openSeries(s.seriesId)}
                className="text-left bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs hover:border-blue-300 hover:shadow-sm transition-all cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-sm font-bold text-slate-900 truncate">
                        {s.patientName || "Unknown Patient"}
                      </span>
                      <Badge
                        variant="outline"
                        className={`text-[10px] ${statusBadgeClass(s.status)}`}
                      >
                        {s.status}
                      </Badge>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                      {s.patientUhid || "MRD-GEN"}
                      {s.patientPhone ? ` • ${s.patientPhone}` : ""}
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
                </div>

                <div className="mt-2.5 grid grid-cols-2 gap-2 text-[11px]">
                  <div className="flex items-center gap-1 text-slate-600 min-w-0">
                    <Stethoscope className="h-3 w-3 text-slate-400 shrink-0" />
                    <span className="truncate">{s.doctorName || "Assigned Doctor"}</span>
                  </div>
                  <div className="flex items-center gap-1 text-slate-600 min-w-0">
                    <Users className="h-3 w-3 text-slate-400 shrink-0" />
                    <span className="truncate">{s.appointmentTypeName || s.department}</span>
                  </div>
                  <div className="flex items-center gap-1 text-slate-600 min-w-0">
                    <CalendarClock className="h-3 w-3 text-slate-400 shrink-0" />
                    <span className="truncate">
                      {s.nextSessionDate
                        ? `Next: ${s.nextSessionDate}`
                        : `Ended: ${s.lastSessionDate}`}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 text-slate-600 min-w-0">
                    <Clock className="h-3 w-3 text-slate-400 shrink-0" />
                    <span className="truncate">
                      {s.firstSessionDate} → {s.lastSessionDate}
                    </span>
                  </div>
                </div>

                <div className="mt-2.5">
                  <div className="flex items-center justify-between text-[10px] font-semibold text-slate-600 mb-1">
                    <span>
                      {s.completedSessions}/{s.totalSessions} completed
                      {s.cancelledSessions > 0 ? ` • ${s.cancelledSessions} cancelled` : ""}
                    </span>
                    <span>{progressPct}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Series Detail Dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <CalendarRange className="h-4 w-4 text-[#2563EB]" />
              Therapy Plan — {detail?.summary.patientName || "Loading..."}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              {detail
                ? `${detail.summary.patientUhid || "MRD-GEN"} • ${
                    detail.summary.doctorName || "Assigned Doctor"
                  } • ${detail.summary.appointmentTypeName || detail.summary.department}`
                : "Loading session details..."}
            </DialogDescription>
          </DialogHeader>

          {detailLoading || !detail ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" />
              Loading sessions...
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                  <div className="text-[10px] font-semibold uppercase text-slate-500">Status</div>
                  <div className="mt-0.5">
                    <Badge
                      variant="outline"
                      className={`text-[10px] ${statusBadgeClass(detail.summary.status)}`}
                    >
                      {detail.summary.status}
                    </Badge>
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                  <div className="text-[10px] font-semibold uppercase text-slate-500">Progress</div>
                  <div className="mt-0.5 font-bold text-slate-900">
                    {detail.summary.completedSessions}/{detail.summary.totalSessions} completed
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                  <div className="text-[10px] font-semibold uppercase text-slate-500">Upcoming</div>
                  <div className="mt-0.5 font-bold text-slate-900">
                    {detail.summary.upcomingSessions} session
                    {detail.summary.upcomingSessions === 1 ? "" : "s"}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                  <div className="text-[10px] font-semibold uppercase text-slate-500">Branch</div>
                  <div className="mt-0.5 font-bold text-slate-900 truncate">
                    {detail.summary.branchName || "—"}
                  </div>
                </div>
              </div>

              {/* Therapy Plan & Package Billing */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
                    <FileText className="h-3.5 w-3.5 text-[#2563EB]" />
                    Therapy Plan &amp; Package Billing
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={openEditDialog}
                      disabled={!carePlanDetail}
                      className="h-7 text-[11px] gap-1"
                    >
                      <Pencil className="h-3 w-3" />
                      Edit Plan
                    </Button>
                    {carePlanDetail && !carePlanDetail.invoice && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void handleCreatePackageInvoice()}
                        disabled={invoicing}
                        className="h-7 text-[11px] gap-1 border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                      >
                        {invoicing ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Receipt className="h-3 w-3" />
                        )}
                        Create Package Invoice
                      </Button>
                    )}
                  </div>
                </div>
                {carePlanLoading ? (
                  <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Loading therapy plan...
                  </div>
                ) : carePlanDetail ? (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                      <div className="min-w-0">
                        <div className="text-[10px] uppercase text-slate-500 font-semibold">
                          Plan
                        </div>
                        <div className="font-semibold text-slate-900 truncate">
                          {carePlanDetail.carePlan.planName}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-slate-500 font-semibold">
                          Package Price
                        </div>
                        <div className="font-semibold text-slate-900 flex items-center gap-0.5">
                          <IndianRupee className="h-3 w-3" />
                          {Number(carePlanDetail.carePlan.packagePrice || 0).toFixed(2)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-slate-500 font-semibold">
                          Paid
                        </div>
                        <div className="font-semibold text-slate-900 flex items-center gap-0.5">
                          <IndianRupee className="h-3 w-3" />
                          {Number(carePlanDetail.carePlan.amountPaid || 0).toFixed(2)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-slate-500 font-semibold">
                          Billing
                        </div>
                        <Badge variant="outline" className="text-[10px] mt-0.5">
                          {carePlanDetail.carePlan.billingStatus.replace(/_/g, " ")}
                        </Badge>
                      </div>
                    </div>
                    {carePlanDetail.invoice && (
                      <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-slate-800">
                          {carePlanDetail.invoice.invoiceNumber}
                        </span>
                        <span>
                          Total ₹{Number(carePlanDetail.invoice.grandTotal || 0).toFixed(2)}
                        </span>
                        <span>
                          Balance ₹{Number(carePlanDetail.invoice.balanceDue || 0).toFixed(2)}
                        </span>
                        <Link
                          href={`/billing?invoiceId=${encodeURIComponent(carePlanDetail.invoice.id)}`}
                          className="text-[#2563EB] hover:underline inline-flex items-center gap-0.5"
                        >
                          Open Invoice
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      </div>
                    )}
                    {(carePlanDetail.carePlan.diagnosis || carePlanDetail.carePlan.notes) && (
                      <div className="text-[11px] text-slate-600 space-y-0.5">
                        {carePlanDetail.carePlan.diagnosis && (
                          <div>
                            <span className="font-semibold text-slate-700">Diagnosis:</span>{" "}
                            {carePlanDetail.carePlan.diagnosis}
                          </div>
                        )}
                        {carePlanDetail.carePlan.notes && (
                          <div>
                            <span className="font-semibold text-slate-700">Notes:</span>{" "}
                            {carePlanDetail.carePlan.notes}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="text-[11px] text-slate-500">
                    No therapy plan metadata available for this series.
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setConsentModalOpen(true)}
                  className="h-8 text-xs gap-1 border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                >
                  <FileSignature className="h-3.5 w-3.5" />
                  Send Consent Form
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={openExtendDialog}
                  className="h-8 text-xs gap-1 border-indigo-200 text-indigo-700 hover:bg-indigo-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Extend Plan
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setShiftOpen(true)}
                  disabled={detail.summary.upcomingSessions === 0}
                  className="h-8 text-xs gap-1 border-blue-200 text-blue-700 hover:bg-blue-50"
                >
                  <CalendarClock className="h-3.5 w-3.5" />
                  Shift Upcoming
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setCancelOpen(true)}
                  disabled={detail.summary.upcomingSessions === 0}
                  className="h-8 text-xs gap-1 border-rose-200 text-rose-700 hover:bg-rose-50"
                >
                  <Ban className="h-3.5 w-3.5" />
                  Cancel Remaining
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => void loadDetail(detail.summary.seriesId)}
                  className="h-8 text-xs gap-1 ml-auto"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Refresh
                </Button>
              </div>

              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-700">
                  Sessions ({detail.appointments.length})
                </div>
                <div className="divide-y divide-slate-100 max-h-[45vh] overflow-y-auto">
                  {detail.appointments.map((apt) => {
                    const sessionLabel = formatSessionLabel(apt);
                    return (
                      <button
                        key={apt.id}
                        type="button"
                        onClick={() => {
                          setSelectedAppointment(apt);
                          setDetailsPopoverOpen(true);
                        }}
                        className="w-full text-left px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-slate-50 cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[10px] font-mono font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded shrink-0">
                            {sessionLabel || `#${apt.sessionNumber ?? "?"}`}
                          </span>
                          <span className="font-semibold text-slate-900">
                            {apt.appointmentDate} • {formatSlot12h(apt.timeSlot)}
                          </span>
                          <span className="text-[11px] text-slate-500 truncate">
                            {apt.doctorName} • {apt.appointmentTypeName || apt.department}
                          </span>
                          {apt.sessionNotes && (
                            <span
                              className="text-[10px] text-indigo-700 bg-indigo-50/70 border border-indigo-100 rounded px-1.5 py-0.5 truncate max-w-[220px]"
                              title={apt.sessionNotes}
                            >
                              {apt.sessionNotes}
                            </span>
                          )}
                        </div>
                        <Badge
                          variant="outline"
                          className={`text-[10px] capitalize shrink-0 ${
                            apt.status === "completed"
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : apt.status === "cancelled" || apt.status === "no_show"
                              ? "bg-slate-100 text-slate-500 border-slate-200"
                              : apt.status === "arrived" || apt.status === "in_consultation"
                              ? "bg-amber-50 text-amber-800 border-amber-200"
                              : "bg-blue-50 text-blue-700 border-blue-200"
                          }`}
                        >
                          {apt.status.replace(/_/g, " ")}
                        </Badge>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Cancel Remaining Sessions Dialog */}
      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent className="max-w-md p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Ban className="h-4 w-4 text-rose-600" />
              Cancel Remaining Sessions
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Completed sessions are preserved. Session numbers stay stable (gaps are allowed).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div>
              <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                Reason
              </label>
              <Input
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="e.g. Patient discontinued therapy"
                className="h-8 text-xs"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                Cancel from date (optional)
              </label>
              <Input
                type="date"
                value={cancelFromDate}
                onChange={(e) => setCancelFromDate(e.target.value)}
                className="h-8 text-xs"
              />
              <p className="text-[10px] text-slate-500 mt-1">
                Leave blank to cancel all upcoming sessions.
              </p>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCancelOpen(false)}
              disabled={cancelling}
              className="h-8 text-xs"
            >
              Keep Plan
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleCancelSeries()}
              disabled={cancelling}
              className="h-8 text-xs gap-1 bg-rose-600 hover:bg-rose-700 text-white"
            >
              {cancelling ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Ban className="h-3.5 w-3.5" />
              )}
              Cancel Sessions
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Extend Plan Dialog */}
      <Dialog open={extendOpen} onOpenChange={setExtendOpen}>
        <DialogContent className="max-w-lg p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Plus className="h-4 w-4 text-indigo-600" />
              Extend Therapy Plan
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Add new sessions to the end of this plan. Session numbering continues from the last
              session and totalSessions is updated for every session.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 max-h-[50vh] overflow-y-auto">
            {extendRows.map((row, idx) => (
              <div
                key={idx}
                className="flex flex-wrap items-end gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2"
              >
                <div>
                  <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">
                    Date
                  </label>
                  <Input
                    type="date"
                    min={getLocalDateStr()}
                    value={row.appointmentDate}
                    onChange={(e) => handleExtendRowDateChange(idx, e.target.value)}
                    className="h-8 text-xs w-36 bg-white"
                  />
                </div>
                <div className="flex-1 min-w-[150px]">
                  <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">
                    Time Slot
                  </label>
                  <select
                    value={row.timeSlot}
                    onChange={(e) =>
                      setExtendRows((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, timeSlot: e.target.value } : r
                        )
                      )
                    }
                    disabled={row.loadingSlots}
                    className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs font-mono"
                  >
                    {row.loadingSlots ? (
                      <option value="">Loading slots...</option>
                    ) : row.slotOptions.length === 0 ? (
                      <option value="">No open slots</option>
                    ) : (
                      row.slotOptions.map((opt) => (
                        <option key={opt.timeSlot} value={opt.timeSlot}>
                          {opt.localDisplay}
                        </option>
                      ))
                    )}
                  </select>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setExtendRows((prev) => prev.filter((_, i) => i !== idx))}
                  disabled={extendRows.length <= 1}
                  className="h-8 w-8 p-0 text-slate-400 hover:text-rose-600"
                  title="Remove session"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addExtendRow}
              className="h-8 text-xs gap-1 border-indigo-200 text-indigo-700 hover:bg-indigo-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Another Session
            </Button>
          </div>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setExtendOpen(false)}
              disabled={extending}
              className="h-8 text-xs"
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleExtendSeries()}
              disabled={extending}
              className="h-8 text-xs gap-1 bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              {extending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              Add Sessions
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Shift Upcoming Sessions Dialog */}
      <Dialog open={shiftOpen} onOpenChange={setShiftOpen}>
        <DialogContent className="max-w-md p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-blue-600" />
              Shift Upcoming Sessions
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Move every upcoming session by a number of days, optionally changing the time slot.
              Therapy / Rehabilitation continuity approval rules still apply.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div>
              <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                Shift by days
              </label>
              <Input
                type="number"
                min={-30}
                max={30}
                value={shiftDays}
                onChange={(e) => setShiftDays(e.target.value)}
                className="h-8 text-xs"
              />
              <p className="text-[10px] text-slate-500 mt-1">
                Use a positive number to move later, negative to move earlier.
              </p>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                New time slot (optional)
              </label>
              <Input
                value={shiftTimeSlot}
                onChange={(e) => setShiftTimeSlot(e.target.value)}
                placeholder="e.g. 10:00 (leave blank to keep each session's time)"
                className="h-8 text-xs font-mono"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                Reason
              </label>
              <Input
                value={shiftReason}
                onChange={(e) => setShiftReason(e.target.value)}
                placeholder="e.g. Practitioner leave"
                className="h-8 text-xs"
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShiftOpen(false)}
              disabled={shifting}
              className="h-8 text-xs"
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleShiftSeries()}
              disabled={shifting}
              className="h-8 text-xs gap-1 bg-blue-600 hover:bg-blue-700 text-white"
            >
              {shifting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CalendarClock className="h-3.5 w-3.5" />
              )}
              Reschedule Sessions
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Therapy Plan Dialog */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-w-md p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Pencil className="h-4 w-4 text-[#2563EB]" />
              Edit Therapy Plan
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Update plan details and the package price used for package invoicing.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div>
              <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                Plan name
              </label>
              <Input
                value={editPlanName}
                onChange={(e) => setEditPlanName(e.target.value)}
                placeholder="e.g. Vision Therapy Plan"
                className="h-8 text-xs"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                Diagnosis
              </label>
              <Input
                value={editDiagnosis}
                onChange={(e) => setEditDiagnosis(e.target.value)}
                placeholder="Optional clinical diagnosis"
                className="h-8 text-xs"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                Notes
              </label>
              <Input
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                placeholder="Optional instructions or notes"
                className="h-8 text-xs"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                Package price (₹)
              </label>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={editPackagePrice}
                onChange={(e) => setEditPackagePrice(e.target.value)}
                className="h-8 text-xs"
              />
              <p className="text-[10px] text-slate-500 mt-1">
                Locked once the package invoice is issued.
              </p>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setEditOpen(false)}
              disabled={savingEdit}
              className="h-8 text-xs"
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleSavePlan()}
              disabled={savingEdit}
              className="h-8 text-xs gap-1 bg-[#2563EB] hover:bg-blue-700 text-white"
            >
              {savingEdit ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Pencil className="h-3.5 w-3.5" />
              )}
              Save Plan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {detail && (
        <SendConsentFormModal
          open={consentModalOpen}
          onOpenChange={setConsentModalOpen}
          patientId={detail.summary.patientId}
          patientName={detail.summary.patientName || "Patient"}
          patientPhone={detail.summary.patientPhone}
          appointmentId={detail.appointments[0]?.id ?? null}
          branchId={detail.summary.branchId ?? null}
          appointmentTypeCode={
            detail.summary.appointmentTypeName || detail.summary.department || "THERAPY"
          }
          initialCategory="CONSENT"
        />
      )}

      {/* Session Details Popover (reuses single-appointment actions) */}
      <AppointmentDetailsPopover
        appointment={selectedAppointment}
        open={detailsPopoverOpen}
        onOpenChange={setDetailsPopoverOpen}
        onReschedule={() => {
          refreshAll();
          if (selectedSeriesId) void loadDetail(selectedSeriesId);
        }}
        onApprovalChanged={() => {
          refreshAll();
          if (selectedSeriesId) void loadDetail(selectedSeriesId);
        }}
      />
    </div>
  );
}
