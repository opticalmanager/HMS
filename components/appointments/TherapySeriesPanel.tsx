"use client";

import * as React from "react";
import Link from "next/link";
import {
  Ban,
  CalendarClock,
  CalendarPlus,
  CalendarRange,
  ExternalLink,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  FileSignature,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  TherapyPlanBilling,
  billingBadge,
  type PlanBillingInfo,
  type PlanInvoice,
} from "@/components/appointments/TherapyPlanBilling";
import { toast } from "sonner";
import { readPageState, usePageState, writePageState } from "@/hooks/usePageState";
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

function formatDay(ymd: string): string {
  const date = new Date(`${ymd}T00:00:00Z`);
  return Number.isNaN(date.getTime())
    ? ymd
    : date.toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      });
}

function segmentClass(status: Appointment["status"]): string {
  if (status === "completed") return "bg-emerald-500";
  if (status === "no_show") return "bg-rose-400";
  if (status === "cancelled") return "bg-slate-200";
  if (status === "arrived" || status === "in_consultation") return "bg-amber-400";
  return "bg-blue-200";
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
  const [search, setSearch] = usePageState("therapy:search", "", { memoryOnly: true });
  const [statusFilter, setStatusFilter] = usePageState<
    "ALL" | "ACTIVE" | "COMPLETED" | "CANCELLED"
  >("therapy:status", "ALL");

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
  const [billingByPlan, setBillingByPlan] = React.useState<Record<string, PlanBillingInfo>>({});
  const [billingFilter, setBillingFilter] = usePageState<"ALL" | "NOT_BILLED" | "DUE" | "PAID">(
    "therapy:payment",
    "ALL"
  );
  const [editOpen, setEditOpen] = React.useState(false);
  const [editPlanName, setEditPlanName] = React.useState("");
  const [editDiagnosis, setEditDiagnosis] = React.useState("");
  const [editNotes, setEditNotes] = React.useState("");
  const [editPackagePrice, setEditPackagePrice] = React.useState("");
  const [savingEdit, setSavingEdit] = React.useState(false);
  const [consentModalOpen, setConsentModalOpen] = React.useState(false);

  const loadSeries = React.useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoading(true);
    try {
      const params = new URLSearchParams({ limit: "100" });
      if (activeBranchId) params.set("branchId", activeBranchId);
      const res = await fetch(`/api/crm/appointments/series?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && Array.isArray(data.series)) {
        setSeriesList(data.series);
      } else if (!opts?.silent) {
        toast.error(data.error || "Failed to load therapy plans");
      }
    } catch {
      if (!opts?.silent) toast.error("Network error while loading therapy plans");
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, [activeBranchId]);

  const loadBilling = React.useCallback(async () => {
    const params = new URLSearchParams({ limit: "200" });
    if (activeBranchId) params.set("branchId", activeBranchId);
    try {
      const res = await fetch(`/api/crm/care-plans?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && Array.isArray(data.carePlans)) {
        setBillingByPlan(
          Object.fromEntries(
            (data.carePlans as Array<PlanBillingInfo & { id: string }>).map((p) => [p.id, p])
          )
        );
      }
    } catch {
      // Cards then show no billing chip; the plan popup still loads its own.
    }
  }, [activeBranchId]);

  const loadCarePlan = React.useCallback(async (carePlanId: string, opts?: { silent?: boolean }) => {
    if (!opts?.silent) setCarePlanLoading(true);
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
      } else if (!opts?.silent) {
        setCarePlanDetail(null);
      }
    } catch {
      if (!opts?.silent) setCarePlanDetail(null);
    } finally {
      if (!opts?.silent) setCarePlanLoading(false);
    }
  }, []);

  const loadDetail = React.useCallback(
    async (seriesId: string, opts?: { silent?: boolean }) => {
      if (!opts?.silent) {
        setDetailLoading(true);
        setCarePlanDetail((current) => (current?.carePlan.id === seriesId ? current : null));
      }
      // Fetch session detail and billing/care-plan detail in parallel (saves 1 full RTT)
      const seriesTask = (async () => {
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
          } else if (!opts?.silent) {
            toast.error(data.error || "Failed to load therapy plan");
          }
        } catch {
          if (!opts?.silent) toast.error("Network error while loading therapy plan");
        } finally {
          if (!opts?.silent) setDetailLoading(false);
        }
      })();
      await Promise.all([seriesTask, loadCarePlan(seriesId, opts)]);
    },
    [loadCarePlan]
  );

  React.useEffect(() => {
    void loadSeries();
    void loadBilling();
  }, [loadSeries, loadBilling]);

  React.useEffect(() => {
    if (!focusSeriesId) return;
    setSelectedSeriesId(focusSeriesId);
    setDetailOpen(true);
    void loadDetail(focusSeriesId);
    onFocusHandled?.();
  }, [focusSeriesId, loadDetail, onFocusHandled]);

  // Reopen the plan that was open when this page was left
  React.useEffect(() => {
    const last = readPageState("therapy:openPlan", "");
    if (!last || focusSeriesId) return;
    void Promise.resolve().then(() => {
      setSelectedSeriesId(last);
      setDetailOpen(true);
      void loadDetail(last);
    });
  }, [focusSeriesId, loadDetail]);

  React.useEffect(() => {
    if (detailOpen && selectedSeriesId) writePageState("therapy:openPlan", selectedSeriesId);
  }, [detailOpen, selectedSeriesId]);

  const filteredSeries = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return seriesList.filter((s) => {
      if (statusFilter !== "ALL" && s.status !== statusFilter) return false;
      if (billingFilter !== "ALL") {
        const state = billingByPlan[s.seriesId]?.billingStatus;
        const matches =
          billingFilter === "DUE"
            ? state === "INVOICED" || state === "PARTIALLY_PAID"
            : state === billingFilter;
        if (!matches) return false;
      }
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
  }, [seriesList, search, statusFilter, billingFilter, billingByPlan]);

  const openSeries = (seriesId: string) => {
    setSelectedSeriesId(seriesId);
    setDetailOpen(true);
    void loadDetail(seriesId);
  };

  const refreshAll = React.useCallback(() => {
    void loadSeries({ silent: true });
    void loadBilling();
    if (selectedSeriesId) void loadDetail(selectedSeriesId, { silent: true });
    onAppointmentsChanged?.();
  }, [loadBilling, loadSeries, loadDetail, selectedSeriesId, onAppointmentsChanged]);

  const handleBillingChanged = React.useCallback(
    (updatedInvoice?: PlanInvoice | null) => {
      if (updatedInvoice && selectedSeriesId) {
        const paidNum = Number(updatedInvoice.amountPaid || 0);
        const balNum = Number(updatedInvoice.balanceDue || 0);
        const nextBillingStatus =
          updatedInvoice.status === "VOID"
            ? "VOID"
            : updatedInvoice.status === "DRAFT"
            ? "DRAFT"
            : balNum <= 0.01
            ? "PAID"
            : paidNum > 0
            ? "PARTIALLY_PAID"
            : "INVOICED";

        // Instant UI update using the authoritative invoice returned by the server
        setCarePlanDetail((prev) => {
          if (!prev || prev.carePlan.id !== selectedSeriesId) return prev;
          return {
            ...prev,
            carePlan: {
              ...prev.carePlan,
              invoiceId: updatedInvoice.id,
              amountPaid: String(updatedInvoice.amountPaid ?? prev.carePlan.amountPaid),
              billingStatus: nextBillingStatus,
            },
            invoice: {
              id: updatedInvoice.id,
              invoiceNumber: updatedInvoice.invoiceNumber,
              status: updatedInvoice.status,
              grandTotal: String(updatedInvoice.grandTotal),
              amountPaid: String(updatedInvoice.amountPaid),
              balanceDue: String(updatedInvoice.balanceDue),
              paymentStatus: nextBillingStatus,
            },
          };
        });

        setBillingByPlan((prev) => {
          const existing = prev[selectedSeriesId];
          return {
            ...prev,
            [selectedSeriesId]: {
              packagePrice: existing?.packagePrice ?? String(updatedInvoice.grandTotal),
              invoiceId: updatedInvoice.id,
              billingStatus: nextBillingStatus,
              invoiceBalanceDue: String(updatedInvoice.balanceDue),
            },
          };
        });
      }

      // Quietly reconcile billing list & parent views in the background
      void loadBilling();
      if (selectedSeriesId) void loadCarePlan(selectedSeriesId, { silent: true });
      onAppointmentsChanged?.();
    },
    [selectedSeriesId, loadBilling, loadCarePlan, onAppointmentsChanged]
  );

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
      // Reflect edited plan fields immediately instead of waiting on full reload
      const nextName = editPlanName.trim();
      const nextDiagnosis = editDiagnosis.trim() || null;
      const nextNotes = editNotes.trim() || null;
      const nextPrice = editPackagePrice.trim() || "0";
      setCarePlanDetail((prev) =>
        prev && prev.carePlan.id === selectedSeriesId
          ? {
              ...prev,
              carePlan: {
                ...prev.carePlan,
                planName: nextName,
                diagnosis: nextDiagnosis,
                notes: nextNotes,
                packagePrice: nextPrice,
              },
            }
          : prev
      );
      setBillingByPlan((prev) => {
        const existing = prev[selectedSeriesId];
        if (!existing) return prev;
        return {
          ...prev,
          [selectedSeriesId]: { ...existing, packagePrice: nextPrice },
        };
      });
      refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update therapy plan");
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <CalendarRange className="h-4 w-4 text-[#2563EB]" />
            Therapy Plans
          </h2>
          <div className="flex items-center gap-2">
            {showOpenFullPage && (
              <Link
                href="/therapy-plans"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline"
              >
                Full page
                <ExternalLink className="h-3 w-3" />
              </Link>
            )}
            <Button
              type="button"
              size="sm"
              onClick={onOpenBooking}
              className="h-8 text-xs gap-1 bg-[#2563EB] hover:bg-blue-700 text-white"
            >
              <CalendarPlus className="h-3.5 w-3.5" />
              New Therapy Plan
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search patient, MRD, phone, doctor or service..."
              className="pl-8 h-9 text-[13px] bg-slate-50 border-slate-200"
            />
          </div>
          <select
            aria-label="Therapy status"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as "ALL" | "ACTIVE" | "COMPLETED" | "CANCELLED")
            }
            className="h-9 rounded-md border border-slate-200 bg-white px-2 text-[13px] text-slate-700"
          >
            <option value="ALL">All therapy</option>
            <option value="ACTIVE">Active</option>
            <option value="COMPLETED">Completed</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
          <select
            aria-label="Payment status"
            value={billingFilter}
            onChange={(e) =>
              setBillingFilter(e.target.value as "ALL" | "NOT_BILLED" | "DUE" | "PAID")
            }
            className="h-9 rounded-md border border-slate-200 bg-white px-2 text-[13px] text-slate-700"
          >
            <option value="ALL">All payments</option>
            <option value="NOT_BILLED">Not billed</option>
            <option value="DUE">Payment due</option>
            <option value="PAID">Paid in full</option>
          </select>
        </div>
      </div>

      {/* Loading / Empty / Grid */}
      {loading && seriesList.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" />
          Loading therapy plans...
        </div>
      ) : filteredSeries.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-1">
          <div className="text-sm font-bold text-slate-800">No therapy plans found</div>
          <p className="text-xs text-slate-500">
            {seriesList.length === 0
              ? "Book a multi-day therapy plan to track its sessions and payment here."
              : "Try a different search or filter."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
          {filteredSeries.map((s) => {
            const progressPct =
              s.totalSessions > 0
                ? Math.round((s.completedSessions / s.totalSessions) * 100)
                : 0;
            const billing = billingByPlan[s.seriesId];
            const badge = billing ? billingBadge(billing) : null;
            return (
              <button
                key={s.seriesId}
                type="button"
                onClick={() => openSeries(s.seriesId)}
                className="text-left bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs hover:border-blue-300 hover:shadow-sm transition-all cursor-pointer space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 truncate">
                      {s.patientName || "Unknown Patient"}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {s.appointmentTypeName || s.department} · {s.doctorName || "Assigned Doctor"}
                    </div>
                  </div>
                  {badge && (
                    <span
                      className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] text-slate-600 mb-1">
                    <span className="font-semibold">
                      {s.completedSessions} of {s.totalSessions} sessions done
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

                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span className="font-mono truncate">{s.patientUhid || "MRD-GEN"}</span>
                  <span className="shrink-0">
                    {s.status === "CANCELLED"
                      ? "Cancelled"
                      : s.nextSessionDate
                      ? `Next: ${formatDay(s.nextSessionDate)}`
                      : `Last: ${formatDay(s.lastSessionDate)}`}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Series Detail Dialog */}
      <Dialog
        open={detailOpen}
        onOpenChange={(open) => {
          setDetailOpen(open);
          if (!open) writePageState("therapy:openPlan", "");
        }}
      >
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto p-4 sm:p-5">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex flex-wrap items-center gap-2 pr-8">
              {(detail?.summary.seriesId === selectedSeriesId && detail?.summary.patientName) ||
                "Therapy Plan"}
              {detail?.summary.seriesId === selectedSeriesId && detail && (
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(detail.summary.status)}`}
                >
                  {detail.summary.status}
                </span>
              )}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              {detail && detail.summary.seriesId === selectedSeriesId
                ? [
                    carePlanDetail?.carePlan.planName ||
                      detail.summary.appointmentTypeName ||
                      detail.summary.department,
                    detail.summary.doctorName || "Assigned Doctor",
                    detail.summary.patientUhid || "MRD-GEN",
                    detail.summary.branchName,
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : "Loading session details..."}
            </DialogDescription>
          </DialogHeader>

          {!detail || detail.summary.seriesId !== selectedSeriesId ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
              {detailLoading && <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" />}
              {detailLoading ? "Loading sessions..." : "This therapy plan could not be loaded."}
            </div>
          ) : (
            <div className="space-y-3.5">
              {/* Progress: one segment for each session */}
              <section className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-xs font-bold text-slate-900">Therapy progress</h3>
                  <span className="text-xs font-semibold text-slate-700">
                    {detail.summary.completedSessions} of {detail.summary.totalSessions} sessions done
                  </span>
                </div>
                <div className="flex gap-1">
                  {detail.appointments.map((apt) => (
                    <div
                      key={apt.id}
                      title={`${formatDay(apt.appointmentDate)}: ${apt.status.replace(/_/g, " ")}`}
                      className={`h-2 flex-1 rounded-full ${segmentClass(apt.status)}`}
                    />
                  ))}
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
                  <span>{detail.summary.upcomingSessions} left</span>
                  <span>{detail.appointments.filter((a) => a.status === "no_show").length} missed</span>
                  <span>{detail.summary.cancelledSessions} cancelled</span>
                  {detail.summary.nextSessionDate && (
                    <span className="ml-auto">
                      Next: {formatDay(detail.summary.nextSessionDate)}
                    </span>
                  )}
                </div>
              </section>

              {carePlanDetail?.carePlan.id === selectedSeriesId ? (
                <TherapyPlanBilling
                  key={carePlanDetail.carePlan.id}
                  carePlanId={carePlanDetail.carePlan.id}
                  plan={carePlanDetail.carePlan}
                  invoice={carePlanDetail.invoice}
                  onChanged={handleBillingChanged}
                />
              ) : (
                <div className="rounded-xl border border-slate-200 p-3.5 text-[11px] text-slate-500">
                  {carePlanLoading
                    ? "Loading payment details..."
                    : "No payment details are available for this therapy."}
                </div>
              )}

              {(carePlanDetail?.carePlan.diagnosis || carePlanDetail?.carePlan.notes) && (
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

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={openEditDialog}
                  disabled={!carePlanDetail}
                  className="h-9 sm:h-8 gap-1.5 text-xs text-slate-700"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit Plan
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={openExtendDialog}
                  className="h-9 sm:h-8 gap-1.5 text-xs text-slate-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Sessions
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setShiftOpen(true)}
                  disabled={detail.summary.upcomingSessions === 0}
                  className="h-9 sm:h-8 gap-1.5 text-xs text-slate-700"
                >
                  <CalendarClock className="h-3.5 w-3.5" />
                  Move Sessions
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setConsentModalOpen(true)}
                  className="h-9 sm:h-8 gap-1.5 text-xs text-slate-700"
                >
                  <FileSignature className="h-3.5 w-3.5" />
                  Consent Form
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void loadDetail(detail.summary.seriesId)}
                  className="h-9 sm:h-8 gap-1.5 text-xs text-slate-700"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Refresh
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setCancelOpen(true)}
                  disabled={detail.summary.upcomingSessions === 0}
                  className="h-9 sm:h-8 gap-1.5 text-xs sm:ml-auto border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-700"
                >
                  <Ban className="h-3.5 w-3.5" />
                  Cancel Remaining
                </Button>
              </div>

              <section className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="flex items-center justify-between gap-2 px-3.5 py-2 bg-slate-50 border-b border-slate-200">
                  <h3 className="text-xs font-bold text-slate-900">Sessions</h3>
                </div>
                <div className="divide-y divide-slate-100 max-h-[32vh] overflow-y-auto">
                  {detail.appointments.map((apt) => (
                    <button
                      key={apt.id}
                      type="button"
                      onClick={() => {
                        setSelectedAppointment(apt);
                        setDetailsPopoverOpen(true);
                      }}
                      className="w-full min-h-11 text-left px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-slate-50 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2">
                          <span className="font-mono text-[11px] text-slate-400">
                            {formatSessionLabel(apt) || `#${apt.sessionNumber ?? "?"}`}
                          </span>
                          <span className="font-semibold text-slate-900">
                            {formatDay(apt.appointmentDate)} · {formatSlot12h(apt.timeSlot)}
                          </span>
                          {apt.doctorName !== detail.summary.doctorName && (
                            <span className="text-[11px] text-slate-500">{apt.doctorName}</span>
                          )}
                        </div>
                        {apt.sessionNotes && (
                          <div className="text-[11px] text-slate-500 truncate" title={apt.sessionNotes}>
                            {apt.sessionNotes}
                          </div>
                        )}
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${
                          apt.status === "completed"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : apt.status === "no_show"
                            ? "bg-rose-50 text-rose-700 border-rose-200"
                            : apt.status === "cancelled"
                            ? "bg-slate-100 text-slate-500 border-slate-200"
                            : apt.status === "arrived" || apt.status === "in_consultation"
                            ? "bg-amber-50 text-amber-800 border-amber-200"
                            : "bg-blue-50 text-blue-700 border-blue-200"
                        }`}
                      >
                        {apt.status.replace(/_/g, " ")}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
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
