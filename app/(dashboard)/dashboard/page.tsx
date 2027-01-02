"use client";

import * as React from "react";
import Link from "next/link";
import {
  CalendarDays,
  Stethoscope,
  Wallet,
  FileText,
  Sparkles,
  Filter,
  ChevronRight,
  ChevronLeft,
  Users,
  Check,
  Clock,
  Hourglass,
  Search,
  TrendingUp,
  ArrowRight,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCurrencyINR } from "@/utils/formatting";
import {
  mapDbAppointmentToUi,
  formatSlot12h,
  getLocalDateStr,
  parseSlotMinutes,
} from "@/utils/appointment-time";
import { useActiveBranch } from "@/hooks/useActiveBranch";
import { usePageState } from "@/hooks/usePageState";
import { useStaffAccess } from "@/hooks/useStaffAccess";
import { useKeepFresh } from "@/hooks/useKeepFresh";
import { readSwrCache, fetchWithSwr, invalidateSwrCache } from "@/lib/client-swr";
import type { Appointment, AppointmentStatus } from "@/types/hms";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";

interface DbInvoiceRow {
  id: string;
  invoiceNumber: string;
  patientId?: string | null;
  patientName?: string | null;
  grandTotal: string | number;
  status: string;
  invoiceType?: string | null;
  createdAt?: string | null;
}

type KpiFilter = "all" | "appointments" | "opd" | "billing" | "invoices";
type StatusFilter =
  | "all"
  | "in_consultation"
  | "waiting"
  | "checked_in"
  | "scheduled"
  | "completed"
  | "cancelled";

const PAGE_SIZE = 5;

function addDays(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
    return getLocalDateStr();
  }
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + delta);
  return getLocalDateStr(dt);
}

function formatReadableDate(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
    return dateStr;
  }
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function getInvoiceLocalDate(createdAt?: string | null): string {
  if (!createdAt) return "";
  const parsed = new Date(createdAt);
  if (Number.isNaN(parsed.getTime())) {
    return createdAt.slice(0, 10);
  }
  return getLocalDateStr(parsed);
}

function getAppointmentTypeLabel(apt: Appointment): string {
  if (apt.appointmentTypeName?.trim()) return apt.appointmentTypeName.trim();
  if (apt.appointmentType === "follow_up") return "Follow-up";
  return apt.department || "Consultation";
}

function getStatusPillMeta(status: AppointmentStatus): {
  label: string;
  className: string;
  dotColor: string;
} {
  switch (status) {
    case "in_consultation":
      return {
        label: "In Consultation",
        className: "bg-sky-50 text-sky-700 border-sky-200/80",
        dotColor: "text-sky-500",
      };
    case "pending_approval":
      return {
        label: "Waiting",
        className: "bg-amber-50 text-amber-700 border-amber-200/80",
        dotColor: "text-amber-500",
      };
    case "arrived":
      return {
        label: "Checked In",
        className: "bg-emerald-50 text-emerald-700 border-emerald-200/80",
        dotColor: "text-emerald-500",
      };
    case "scheduled":
      return {
        label: "Scheduled",
        className: "bg-violet-50 text-violet-700 border-violet-200/80",
        dotColor: "text-violet-500",
      };
    case "completed":
      return {
        label: "Completed",
        className: "bg-green-50 text-green-700 border-green-200/80",
        dotColor: "text-green-600",
      };
    case "cancelled":
    case "no_show":
      return {
        label: status === "no_show" ? "No Show" : "Cancelled",
        className: "bg-rose-50 text-rose-700 border-rose-200/80",
        dotColor: "text-rose-500",
      };
    default:
      return {
        label: String(status),
        className: "bg-slate-50 text-slate-700 border-slate-200",
        dotColor: "text-slate-400",
      };
  }
}

export default function DashboardPage() {
  const { activeBranchId, activeBranch, isAllBranches } = useActiveBranch();
  const { role } = useStaffAccess();
  const isOwner = role === "owner";

  const [selectedDate, setSelectedDate] = usePageState<string>("dashboard:date", () => getLocalDateStr(), { daily: true });
  const [selectedKpi, setSelectedKpi] = usePageState<KpiFilter>("dashboard:kpi", "all");
  const [searchQuery, setSearchQuery] = usePageState("dashboard:search", "", { memoryOnly: true });
  const [typeFilter, setTypeFilter] = usePageState("dashboard:type", "all");
  const [statusFilter, setStatusFilter] = usePageState<StatusFilter>("dashboard:status", "all");
  const [currentPage, setCurrentPage] = usePageState("dashboard:page", 1);

  const [dbAppointments, setDbAppointments] = React.useState<Appointment[]>([]);
  const [dbInvoices, setDbInvoices] = React.useState<DbInvoiceRow[]>([]);
  const [isInitialLoading, setIsInitialLoading] = React.useState<boolean>(true);
  const dateInputRef = React.useRef<HTMLInputElement>(null);

  const loadDashboardData = React.useCallback(
    async (skipCache = false) => {
      const branchKey = activeBranchId || "all";
      const branchQs = activeBranchId ? `&branchId=${encodeURIComponent(activeBranchId)}` : "";

      const apptKey = `dashboard:appts:${branchKey}`;
      const invKey = `dashboard:invoices:${branchKey}`;

      let hadCached = false;
      if (!skipCache) {
        const cAppts = readSwrCache<Appointment[]>(apptKey);
        if (cAppts) {
          setDbAppointments(cAppts);
          hadCached = true;
        }
        if (isOwner) {
          const cInvs = readSwrCache<DbInvoiceRow[]>(invKey);
          if (cInvs) setDbInvoices(cInvs);
        }
        if (hadCached) setIsInitialLoading(false);
      } else {
        invalidateSwrCache("dashboard:appts:");
        if (isOwner) {
          invalidateSwrCache("dashboard:invoices:");
        }
      }

      const [rows, invs] = await Promise.all([
        fetchWithSwr<Appointment[]>(apptKey, async () => {
          const r = await fetch(`/api/crm/appointments?limit=250&sort=recent${branchQs}`);
          const d = await r.json().catch(() => ({}));
          if (d?.success && Array.isArray(d.appointments)) {
            return d.appointments.map((a: Record<string, unknown>) => mapDbAppointmentToUi(a));
          }
          return null;
        }),
        isOwner
          ? fetchWithSwr<DbInvoiceRow[]>(invKey, async () => {
              const r = await fetch(`/api/crm/invoices?limit=200${branchQs}`);
              const d = await r.json().catch(() => ({}));
              return d?.success && Array.isArray(d.invoices) ? (d.invoices as DbInvoiceRow[]) : null;
            })
          : Promise.resolve(null),
      ]);

      if (rows) setDbAppointments(rows);
      if (isOwner) {
        if (invs) setDbInvoices(invs);
      } else {
        setDbInvoices([]);
      }
      setIsInitialLoading(false);
    },
    [activeBranchId, isOwner]
  );

  React.useEffect(() => {
    void Promise.resolve().then(() => loadDashboardData(false));
  }, [loadDashboardData]);

  useKeepFresh(() => loadDashboardData(true), {
    everyMs: 60_000,
    events: ["hms-appointments-updated"],
  });

  const yesterdayStr = React.useMemo(() => addDays(selectedDate, -1), [selectedDate]);
  const isTodaySelected = selectedDate === getLocalDateStr();

  const dateAppointments = React.useMemo(() => {
    return dbAppointments
      .filter((a) => (a.appointmentDate || a.createdAt?.slice(0, 10)) === selectedDate)
      .sort((a, b) => {
        const am = parseSlotMinutes(a.timeSlot) ?? 9999;
        const bm = parseSlotMinutes(b.timeSlot) ?? 9999;
        return am - bm || a.tokenNumber - b.tokenNumber;
      });
  }, [dbAppointments, selectedDate]);

  const yesterdayAppointmentsCount = React.useMemo(() => {
    return dbAppointments.filter(
      (a) => (a.appointmentDate || a.createdAt?.slice(0, 10)) === yesterdayStr
    ).length;
  }, [dbAppointments, yesterdayStr]);

  const dateInvoices = React.useMemo(() => {
    return dbInvoices.filter(
      (inv) => inv.status !== "VOID" && inv.status !== "DRAFT" && getInvoiceLocalDate(inv.createdAt) === selectedDate
    );
  }, [dbInvoices, selectedDate]);

  const yesterdayInvoices = React.useMemo(() => {
    return dbInvoices.filter(
      (inv) => inv.status !== "VOID" && inv.status !== "DRAFT" && getInvoiceLocalDate(inv.createdAt) === yesterdayStr
    );
  }, [dbInvoices, yesterdayStr]);

  const dailyBillingVolume = React.useMemo(
    () => dateInvoices.reduce((sum, inv) => sum + (Number(inv.grandTotal) || 0), 0),
    [dateInvoices]
  );

  const yesterdayBillingVolume = React.useMemo(
    () => yesterdayInvoices.reduce((sum, inv) => sum + (Number(inv.grandTotal) || 0), 0),
    [yesterdayInvoices]
  );

  const activeConsultsCount = React.useMemo(
    () => dateAppointments.filter((a) => a.status === "in_consultation").length,
    [dateAppointments]
  );

  const checkedInCount = React.useMemo(
    () =>
      dateAppointments.filter(
        (a) => a.status === "arrived" || a.status === "completed" || a.status === "in_consultation"
      ).length,
    [dateAppointments]
  );

  const waitingCount = React.useMemo(
    () =>
      dateAppointments.filter(
        (a) => a.status === "scheduled" || a.status === "pending_approval"
      ).length,
    [dateAppointments]
  );

  const inConsultationCount = activeConsultsCount;

  const appointmentDelta = dateAppointments.length - yesterdayAppointmentsCount;
  const billingPctDelta = React.useMemo(() => {
    if (yesterdayBillingVolume <= 0) return null;
    return Math.round(
      ((dailyBillingVolume - yesterdayBillingVolume) / yesterdayBillingVolume) * 100
    );
  }, [dailyBillingVolume, yesterdayBillingVolume]);

  const availableTypes = React.useMemo(() => {
    const set = new Set<string>();
    for (const apt of dateAppointments) {
      set.add(getAppointmentTypeLabel(apt));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [dateAppointments]);

  const effectiveKpi: KpiFilter =
    !isOwner && (selectedKpi === "billing" || selectedKpi === "invoices")
      ? "all"
      : selectedKpi;

  const filteredAppointments = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dateAppointments.filter((apt) => {
      if (effectiveKpi === "opd" && apt.status !== "in_consultation") {
        return false;
      }

      if (statusFilter === "in_consultation" && apt.status !== "in_consultation") return false;
      if (
        statusFilter === "waiting" &&
        apt.status !== "scheduled" &&
        apt.status !== "pending_approval"
      ) {
        return false;
      }
      if (statusFilter === "checked_in" && apt.status !== "arrived") return false;
      if (statusFilter === "scheduled" && apt.status !== "scheduled") return false;
      if (statusFilter === "completed" && apt.status !== "completed") return false;
      if (
        statusFilter === "cancelled" &&
        apt.status !== "cancelled" &&
        apt.status !== "no_show"
      ) {
        return false;
      }

      if (typeFilter !== "all" && getAppointmentTypeLabel(apt) !== typeFilter) {
        return false;
      }

      if (q) {
        const hay = [
          apt.patientName ?? "",
          apt.patientUhid ?? "",
          apt.patientPhone ?? "",
          apt.doctorName ?? "",
          getAppointmentTypeLabel(apt),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [dateAppointments, effectiveKpi, statusFilter, typeFilter, searchQuery]);

  const showInvoicesView =
    isOwner && (effectiveKpi === "billing" || effectiveKpi === "invoices");

  const filteredInvoices = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dateInvoices.filter((inv) => {
      if (!q) return true;
      const hay = `${inv.invoiceNumber} ${inv.patientName ?? ""} ${inv.status}`.toLowerCase();
      return hay.includes(q);
    });
  }, [dateInvoices, searchQuery]);

  const totalRows = showInvoicesView ? filteredInvoices.length : filteredAppointments.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);

  const pagedAppointments = React.useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredAppointments.slice(start, start + PAGE_SIZE);
  }, [filteredAppointments, safePage]);

  const pagedInvoices = React.useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredInvoices.slice(start, start + PAGE_SIZE);
  }, [filteredInvoices, safePage]);

  // Weekly Appointment Trend (Mon -> Sun for the week containing selectedDate)
  const weeklyTrendData = React.useMemo(() => {
    const [y, m, d] = selectedDate.split("-").map(Number);
    const anchor =
      Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(d)
        ? new Date(y, m - 1, d)
        : new Date();
    const jsDay = anchor.getDay(); // 0 Sun .. 6 Sat
    const mondayOffset = jsDay === 0 ? -6 : 1 - jsDay;
    const monday = new Date(anchor);
    monday.setDate(anchor.getDate() + mondayOffset);

    const labels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    return labels.map((label, idx) => {
      const dt = new Date(monday);
      dt.setDate(monday.getDate() + idx);
      const dateStr = getLocalDateStr(dt);
      const count = dbAppointments.filter(
        (a) =>
          (a.appointmentDate || a.createdAt?.slice(0, 10)) === dateStr &&
          a.status !== "cancelled"
      ).length;
      return {
        day: label,
        dateStr,
        appointments: count,
      };
    });
  }, [dbAppointments, selectedDate]);

  // Next upcoming appointment for selected date
  const nextAppointment = React.useMemo(() => {
    const upcoming = dateAppointments.filter(
      (a) =>
        a.status === "scheduled" ||
        a.status === "arrived" ||
        a.status === "pending_approval"
    );
    if (upcoming.length === 0) return null;
    if (!isTodaySelected) return upcoming[0];

    const now = new Date();
    const nowMins = now.getHours() * 60 + now.getMinutes();
    const futureMatch = upcoming.find(
      (a) => (parseSlotMinutes(a.timeSlot) ?? -1) >= nowMins - 15
    );
    return futureMatch ?? upcoming[0];
  }, [dateAppointments, isTodaySelected]);

  const hasAnyFilter =
    effectiveKpi !== "all" ||
    searchQuery.trim() !== "" ||
    typeFilter !== "all" ||
    statusFilter !== "all";

  const clearAllFilters = () => {
    setSelectedKpi("all");
    setSearchQuery("");
    setTypeFilter("all");
    setStatusFilter("all");
    setCurrentPage(1);
  };

  return (
    <div className="space-y-5">
      {/* Top Executive Header & Quick Action Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Clinical Executive Dashboard
            </h1>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/80 text-emerald-700 text-[11px] font-semibold">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Live Census
            </span>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-blue-50 border border-blue-200/80 text-[#2563EB] text-[11px] font-semibold">
              {isAllBranches ? "All Centres" : activeBranch?.name ?? "Store Scope"}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {isOwner
              ? "Real-time OPD triage queue, doctor throughput, and clinical billing overview"
              : "Real-time OPD triage queue and doctor throughput overview"}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {hasAnyFilter ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={clearAllFilters}
              className="h-9 text-xs text-slate-600 hover:text-slate-900 gap-1.5"
            >
              <Filter className="h-3.5 w-3.5" /> Clear Filter
            </Button>
          ) : null}
          <Link href="/dashboard/copilot">
            <Button
              size="sm"
              variant="outline"
              className="h-9 rounded-xl text-xs font-semibold gap-1.5 border-violet-200 bg-violet-50/70 text-violet-700 hover:bg-violet-100/80 hover:border-violet-300"
            >
              <Sparkles className="h-3.5 w-3.5" /> AI Copilot
            </Button>
          </Link>
          <Link href="/appointments">
            <Button
              size="sm"
              variant="outline"
              className="h-9 rounded-xl text-xs font-semibold gap-1.5 border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            >
              <CalendarDays className="h-3.5 w-3.5 text-slate-600" /> Book Slot
            </Button>
          </Link>
          <Link href="/opd">
            <Button
              size="sm"
              className="h-9 rounded-xl text-xs font-semibold gap-1.5 bg-[#0D9488] hover:bg-[#0F766E] text-white shadow-xs"
            >
              <Stethoscope className="h-3.5 w-3.5" /> Start OPD Session
            </Button>
          </Link>
        </div>
      </div>

      {/* Executive KPI Cards (Financial cards visible to owner only) */}
      <div
        className={`grid grid-cols-1 sm:grid-cols-2 ${
          isOwner ? "lg:grid-cols-4" : ""
        } gap-4`}
      >
        {isInitialLoading ? (
          Array.from({ length: isOwner ? 4 : 2 }).map((_, i) => (
            <div
              key={i}
              className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3"
            >
              <div className="flex items-center gap-3">
                <Skeleton className="h-11 w-11 rounded-xl" />
                <div className="space-y-2 flex-1">
                  <Skeleton className="h-3.5 w-28" />
                  <Skeleton className="h-7 w-16" />
                </div>
              </div>
              <Skeleton className="h-3 w-24" />
            </div>
          ))
        ) : (
          <>
            {/* Card 1: Today's Appointments */}
            <button
              type="button"
              onClick={() => {
                setSelectedKpi((prev) => (prev === "appointments" ? "all" : "appointments"));
                setCurrentPage(1);
              }}
              className={`group text-left rounded-2xl p-4 transition-all duration-150 cursor-pointer border bg-gradient-to-br from-[#F3F7FF] to-[#EBF2FF] ${
                effectiveKpi === "appointments" || effectiveKpi === "all"
                  ? "border-[#4F8DF9] shadow-sm"
                  : "border-blue-100 hover:border-blue-300"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-3">
                  <div className="h-11 w-11 rounded-xl bg-white/90 border border-blue-100 flex items-center justify-center shrink-0 shadow-2xs">
                    <CalendarDays className="h-5 w-5 text-[#2563EB]" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-slate-600">
                      {isTodaySelected ? "Today's Appointments" : "Day Appointments"}
                    </div>
                    <div className="text-2xl font-extrabold text-slate-900 mt-0.5 tabular-nums">
                      {dateAppointments.length}
                    </div>
                    <div className="mt-1 flex items-center gap-1 text-[11px] font-medium text-slate-500">
                      {appointmentDelta >= 0 ? (
                        <>
                          <ArrowUp className="h-3 w-3 text-emerald-600" />
                          <span>
                            {appointmentDelta} vs yesterday ({yesterdayAppointmentsCount})
                          </span>
                        </>
                      ) : (
                        <>
                          <ArrowDown className="h-3 w-3 text-rose-500" />
                          <span>
                            {Math.abs(appointmentDelta)} less than yesterday ({yesterdayAppointmentsCount})
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <span className="h-7 w-7 rounded-full bg-white/90 border border-blue-100 flex items-center justify-center text-slate-500 group-hover:text-[#2563EB] shrink-0">
                  <ChevronRight className="h-4 w-4" />
                </span>
              </div>
            </button>

            {/* Card 2: Active OPD Consults */}
            <button
              type="button"
              onClick={() => {
                setSelectedKpi((prev) => (prev === "opd" ? "all" : "opd"));
                setCurrentPage(1);
              }}
              className={`group text-left rounded-2xl p-4 transition-all duration-150 cursor-pointer border bg-gradient-to-br from-[#F0FBF6] to-[#E6F8EF] ${
                effectiveKpi === "opd"
                  ? "border-emerald-500 ring-2 ring-emerald-100 shadow-sm"
                  : "border-emerald-100 hover:border-emerald-300"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-3">
                  <div className="h-11 w-11 rounded-xl bg-white/90 border border-emerald-100 flex items-center justify-center shrink-0 shadow-2xs">
                    <Stethoscope className="h-5 w-5 text-emerald-600" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-slate-600">
                      Active OPD Consults
                    </div>
                    <div className="text-2xl font-extrabold text-slate-900 mt-0.5 tabular-nums">
                      {activeConsultsCount}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-[11px] font-medium text-emerald-700">
                      <span className="h-2 w-2 rounded-full bg-emerald-500" />
                      <span>Live now</span>
                    </div>
                  </div>
                </div>
                <span className="h-7 w-7 rounded-full bg-white/90 border border-emerald-100 flex items-center justify-center text-slate-500 group-hover:text-emerald-700 shrink-0">
                  <ChevronRight className="h-4 w-4" />
                </span>
              </div>
            </button>

            {/* Card 3: Daily Billing Volume (Owner only) */}
            {isOwner ? (
              <button
                type="button"
                onClick={() => {
                  setSelectedKpi((prev) => (prev === "billing" ? "all" : "billing"));
                  setCurrentPage(1);
                }}
                className={`group text-left rounded-2xl p-4 transition-all duration-150 cursor-pointer border bg-gradient-to-br from-[#F7F3FF] to-[#F0E9FF] ${
                  effectiveKpi === "billing"
                    ? "border-violet-500 ring-2 ring-violet-100 shadow-sm"
                    : "border-violet-100 hover:border-violet-300"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="h-11 w-11 rounded-xl bg-white/90 border border-violet-100 flex items-center justify-center shrink-0 shadow-2xs">
                      <Wallet className="h-5 w-5 text-violet-600" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-600">
                        Daily Billing Volume
                      </div>
                      <div className="text-2xl font-extrabold text-slate-900 mt-0.5 tabular-nums truncate">
                        {formatCurrencyINR(dailyBillingVolume)}
                      </div>
                      <div className="mt-1 flex items-center gap-1 text-[11px] font-medium text-slate-500">
                        {billingPctDelta !== null ? (
                          <>
                            {billingPctDelta >= 0 ? (
                              <ArrowUp className="h-3 w-3 text-emerald-600" />
                            ) : (
                              <ArrowDown className="h-3 w-3 text-rose-500" />
                            )}
                            <span>{Math.abs(billingPctDelta)}% vs yesterday</span>
                          </>
                        ) : (
                          <span>
                            {dateInvoices.length} bill{dateInvoices.length === 1 ? "" : "s"} on{" "}
                            {isTodaySelected ? "today" : selectedDate}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <span className="h-7 w-7 rounded-full bg-white/90 border border-violet-100 flex items-center justify-center text-slate-500 group-hover:text-violet-700 shrink-0">
                    <ChevronRight className="h-4 w-4" />
                  </span>
                </div>
              </button>
            ) : null}

            {/* Card 4: Invoices Generated (Owner only) */}
            {isOwner ? (
              <button
                type="button"
                onClick={() => {
                  setSelectedKpi((prev) => (prev === "invoices" ? "all" : "invoices"));
                  setCurrentPage(1);
                }}
                className={`group text-left rounded-2xl p-4 transition-all duration-150 cursor-pointer border bg-gradient-to-br from-[#FFF9EE] to-[#FDF2DC] ${
                  effectiveKpi === "invoices"
                    ? "border-amber-500 ring-2 ring-amber-100 shadow-sm"
                    : "border-amber-100 hover:border-amber-300"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-3">
                    <div className="h-11 w-11 rounded-xl bg-white/90 border border-amber-100 flex items-center justify-center shrink-0 shadow-2xs">
                      <FileText className="h-5 w-5 text-amber-600" />
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-slate-600">
                        Invoices Generated
                      </div>
                      <div className="text-2xl font-extrabold text-slate-900 mt-0.5 tabular-nums">
                        {dateInvoices.length}
                      </div>
                      <div className="mt-1 text-[11px] font-medium text-slate-500">
                        View details
                      </div>
                    </div>
                  </div>
                  <span className="h-7 w-7 rounded-full bg-white/90 border border-amber-100 flex items-center justify-center text-slate-500 group-hover:text-amber-700 shrink-0">
                    <ChevronRight className="h-4 w-4" />
                  </span>
                </div>
              </button>
            ) : null}
          </>
        )}
      </div>

      {/* Main White Dashboard Container */}
      <div className="rounded-2xl border border-slate-200/90 bg-white shadow-xs p-5 space-y-4">
        {/* Container Header Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center">
              {showInvoicesView ? (
                <FileText className="h-4 w-4 text-[#2563EB]" />
              ) : (
                <CalendarDays className="h-4 w-4 text-[#2563EB]" />
              )}
            </div>
            <h2 className="text-base font-bold text-slate-900">
              {showInvoicesView
                ? isTodaySelected
                  ? "Today's Invoices"
                  : `Invoices — ${formatReadableDate(selectedDate)}`
                : isTodaySelected
                  ? "Today's Appointments"
                  : `Appointments — ${formatReadableDate(selectedDate)}`}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => dateInputRef.current?.showPicker?.() || dateInputRef.current?.focus()}
              className="relative inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <CalendarDays className="h-3.5 w-3.5 text-slate-500" />
              <span>{formatReadableDate(selectedDate)}</span>
              <input
                ref={dateInputRef}
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value) {
                    setSelectedDate(e.target.value);
                    setCurrentPage(1);
                  }
                }}
                aria-label="Select dashboard date"
                className="absolute inset-0 opacity-0 cursor-pointer"
              />
            </button>
          </div>
        </div>

        {/* Inner 12-Col Grid: Left Table/Filters (8 cols) + Right Trend & Next Apt (4 cols) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left 8 Columns */}
          <div className="lg:col-span-8 space-y-4">
            {/* 4 Mini Status Counter Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <button
                type="button"
                onClick={() => {
                  setSelectedKpi("all");
                  setStatusFilter("all");
                  setCurrentPage(1);
                }}
                className={`flex items-center gap-3 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                  !showInvoicesView && statusFilter === "all"
                    ? "border-blue-200 bg-[#F8FAFF]"
                    : "border-slate-200 bg-slate-50/50 hover:bg-slate-50"
                }`}
              >
                <span className="h-9 w-9 rounded-full bg-blue-100/80 text-[#2563EB] flex items-center justify-center shrink-0">
                  <Users className="h-4 w-4" />
                </span>
                <div>
                  <div className="text-lg font-extrabold text-slate-900 leading-tight tabular-nums">
                    {dateAppointments.length}
                  </div>
                  <div className="text-[11px] font-medium text-slate-500">
                    Total Appointments
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedKpi("all");
                  setStatusFilter((prev) => (prev === "checked_in" ? "all" : "checked_in"));
                  setCurrentPage(1);
                }}
                className={`flex items-center gap-3 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                  statusFilter === "checked_in"
                    ? "border-emerald-400 bg-emerald-50/60"
                    : "border-slate-200 bg-slate-50/50 hover:bg-slate-50"
                }`}
              >
                <span className="h-9 w-9 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                  <Check className="h-4 w-4" />
                </span>
                <div>
                  <div className="text-lg font-extrabold text-slate-900 leading-tight tabular-nums">
                    {checkedInCount}
                  </div>
                  <div className="text-[11px] font-medium text-slate-500">Checked In</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedKpi("all");
                  setStatusFilter((prev) => (prev === "waiting" ? "all" : "waiting"));
                  setCurrentPage(1);
                }}
                className={`flex items-center gap-3 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                  statusFilter === "waiting"
                    ? "border-amber-400 bg-amber-50/60"
                    : "border-slate-200 bg-slate-50/50 hover:bg-slate-50"
                }`}
              >
                <span className="h-9 w-9 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center shrink-0">
                  <Clock className="h-4 w-4" />
                </span>
                <div>
                  <div className="text-lg font-extrabold text-slate-900 leading-tight tabular-nums">
                    {waitingCount}
                  </div>
                  <div className="text-[11px] font-medium text-slate-500">Waiting</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedKpi("all");
                  setStatusFilter((prev) =>
                    prev === "in_consultation" ? "all" : "in_consultation"
                  );
                  setCurrentPage(1);
                }}
                className={`flex items-center gap-3 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                  statusFilter === "in_consultation"
                    ? "border-sky-400 bg-sky-50/60"
                    : "border-slate-200 bg-slate-50/50 hover:bg-slate-50"
                }`}
              >
                <span className="h-9 w-9 rounded-full bg-slate-200/80 text-slate-700 flex items-center justify-center shrink-0">
                  <Hourglass className="h-4 w-4" />
                </span>
                <div>
                  <div className="text-lg font-extrabold text-slate-900 leading-tight tabular-nums">
                    {inConsultationCount}
                  </div>
                  <div className="text-[11px] font-medium text-slate-500">
                    In Consultation
                  </div>
                </div>
              </button>
            </div>

            {/* Search + Type/Status Filters */}
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCurrentPage(1);
                  }}
                  placeholder={
                    showInvoicesView
                      ? "Search invoice # or patient..."
                      : "Search patient..."
                  }
                  className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50/60 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                />
              </div>

              {!showInvoicesView ? (
                <div className="flex items-center gap-2">
                  <select
                    value={typeFilter}
                    onChange={(e) => {
                      setTypeFilter(e.target.value);
                      setCurrentPage(1);
                    }}
                    aria-label="Filter by appointment type"
                    className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-[#2563EB] focus:outline-none"
                  >
                    <option value="all">All Types</option>
                    {availableTypes.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>

                  <select
                    value={statusFilter}
                    onChange={(e) => {
                      setStatusFilter(e.target.value as StatusFilter);
                      setCurrentPage(1);
                    }}
                    aria-label="Filter by appointment status"
                    className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-[#2563EB] focus:outline-none"
                  >
                    <option value="all">All Status</option>
                    <option value="in_consultation">In Consultation</option>
                    <option value="waiting">Waiting</option>
                    <option value="checked_in">Checked In</option>
                    <option value="scheduled">Scheduled</option>
                    <option value="completed">Completed</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>
              ) : null}
            </div>

            {/* Table Card */}
            <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
              {showInvoicesView ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-500 font-semibold">
                        <th className="px-4 py-2.5 text-left">Invoice #</th>
                        <th className="px-4 py-2.5 text-left">Patient Name</th>
                        <th className="px-4 py-2.5 text-left">Status</th>
                        <th className="px-4 py-2.5 text-right">Amount</th>
                        <th className="px-4 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {pagedInvoices.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-10 text-center text-slate-400">
                            No invoices generated on {formatReadableDate(selectedDate)}.
                          </td>
                        </tr>
                      ) : (
                        pagedInvoices.map((inv) => (
                          <tr key={inv.id} className="hover:bg-slate-50/60">
                            <td className="px-4 py-3 font-mono font-semibold text-[#2563EB] whitespace-nowrap">
                              {inv.invoiceNumber}
                            </td>
                            <td className="px-4 py-3 font-semibold text-slate-900">
                              {inv.patientName || "Patient"}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                                  inv.status === "PAID"
                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                    : "bg-amber-50 text-amber-700 border-amber-200"
                                }`}
                              >
                                {inv.status}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right font-bold text-slate-900 tabular-nums">
                              {formatCurrencyINR(Number(inv.grandTotal) || 0)}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <Link href={`/billing/invoices/${inv.id}`}>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-7 rounded-lg px-3 text-xs font-medium"
                                >
                                  View
                                </Button>
                              </Link>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-500 font-semibold">
                        <th className="px-4 py-2.5 text-left whitespace-nowrap">Time</th>
                        <th className="px-4 py-2.5 text-left">Patient Name</th>
                        <th className="px-4 py-2.5 text-left">Type</th>
                        <th className="px-4 py-2.5 text-left">Status</th>
                        <th className="px-4 py-2.5 text-left">Doctor</th>
                        <th className="px-4 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {isInitialLoading ? (
                        Array.from({ length: PAGE_SIZE }).map((_, i) => (
                          <tr key={i}>
                            <td colSpan={6} className="px-4 py-3">
                              <Skeleton className="h-5 w-full" />
                            </td>
                          </tr>
                        ))
                      ) : pagedAppointments.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-slate-400">
                            No appointments found for {formatReadableDate(selectedDate)}.
                          </td>
                        </tr>
                      ) : (
                        pagedAppointments.map((apt) => {
                          const pill = getStatusPillMeta(apt.status);
                          return (
                            <tr key={apt.id} className="hover:bg-slate-50/70 transition-colors">
                              <td className="px-4 py-3 font-medium text-slate-600 tabular-nums whitespace-nowrap">
                                {formatSlot12h(apt.timeSlot)}
                              </td>
                              <td className="px-4 py-3 font-semibold text-slate-900 whitespace-nowrap">
                                <Link
                                  href={`/patients/${apt.patientId}`}
                                  className="hover:text-[#2563EB] hover:underline"
                                >
                                  {apt.patientName || "Patient"}
                                </Link>
                              </td>
                              <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                                {getAppointmentTypeLabel(apt)}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${pill.className}`}
                                >
                                  <span className={`text-[10px] ${pill.dotColor}`}>✦</span>
                                  {pill.label}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                                {apt.doctorName || "Assigned Doctor"}
                              </td>
                              <td className="px-4 py-3 text-right whitespace-nowrap">
                                <Link href={`/patients/${apt.patientId}`}>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-7 rounded-lg px-3 text-xs font-medium border-slate-200 text-slate-700 hover:border-blue-300 hover:text-[#2563EB]"
                                  >
                                    View
                                  </Button>
                                </Link>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Footer: View All + Pagination */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-white px-4 py-3">
                <Link href={showInvoicesView ? "/billing" : "/appointments"}>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 rounded-full px-3.5 text-xs font-semibold border-slate-200 text-slate-700 hover:bg-slate-50 gap-1.5"
                  >
                    {showInvoicesView ? "View All Invoices" : "View All Appointments"}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </Link>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={safePage <= 1}
                    aria-label="Previous page"
                    className="h-7 w-7 rounded-md border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-default"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>

                  {Array.from({ length: totalPages }, (_, i) => i + 1)
                    .slice(Math.max(0, safePage - 2), Math.max(3, safePage + 1))
                    .map((pageNum) => (
                      <button
                        key={pageNum}
                        type="button"
                        onClick={() => setCurrentPage(pageNum)}
                        className={`h-7 min-w-7 px-2 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                          pageNum === safePage
                            ? "bg-[#2563EB] text-white"
                            : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        {pageNum}
                      </button>
                    ))}

                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={safePage >= totalPages}
                    aria-label="Next page"
                    className="h-7 w-7 rounded-md border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-default"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Right 4 Columns: Appointment Trend + Next Appointment */}
          <div className="lg:col-span-4 space-y-4">
            {/* Appointment Trend Chart */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <TrendingUp className="h-4 w-4 text-slate-700" />
                  <span>Appointment Trend</span>
                </div>
                <span className="text-[11px] font-medium text-slate-400">Mon – Sun</span>
              </div>

              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={weeklyTrendData}
                    margin={{ top: 8, right: 6, left: -24, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="apptTrendBlue" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#60A5FA" />
                        <stop offset="100%" stopColor="#3B82F6" />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="#E2E8F0"
                    />
                    <XAxis
                      dataKey="day"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: "#475569", fontWeight: 500 }}
                    />
                    <YAxis
                      allowDecimals={false}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: "#64748B" }}
                    />
                    <Tooltip
                      cursor={{ fill: "rgba(37, 99, 235, 0.06)" }}
                      formatter={(value) => [
                        `${Number(value ?? 0)} Appointments`,
                        "Booked",
                      ]}
                      contentStyle={{
                        backgroundColor: "#ffffff",
                        borderColor: "#E2E8F0",
                        borderRadius: 10,
                        fontSize: 12,
                      }}
                    />
                    <Bar
                      dataKey="appointments"
                      fill="url(#apptTrendBlue)"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={26}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Next Appointment Card */}
            <div className="rounded-xl border border-blue-200/80 bg-gradient-to-br from-[#F2F7FF] to-[#E9F1FF] p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-11 w-11 rounded-full bg-blue-100/90 border border-blue-200 flex items-center justify-center shrink-0">
                    <Clock className="h-5 w-5 text-[#2563EB]" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-slate-600">
                      Next Appointment
                    </div>
                    {nextAppointment ? (
                      <>
                        <div className="text-lg font-extrabold text-slate-900 tracking-tight tabular-nums">
                          {formatSlot12h(nextAppointment.timeSlot)}
                        </div>
                        <div className="text-xs text-slate-600 truncate">
                          {nextAppointment.patientName || "Patient"} •{" "}
                          {getAppointmentTypeLabel(nextAppointment)}
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="text-sm font-bold text-slate-800 mt-0.5">
                          No upcoming slots
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Queue clear for {formatReadableDate(selectedDate)}
                        </div>
                      </>
                    )}
                  </div>
                </div>

                <Link
                  href={
                    nextAppointment
                      ? `/patients/${nextAppointment.patientId}`
                      : "/appointments"
                  }
                  className="shrink-0"
                >
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 rounded-full bg-white border-blue-200 text-xs font-semibold text-slate-700 hover:border-[#2563EB] hover:text-[#2563EB] gap-1"
                  >
                    <span>{nextAppointment ? "Go to Patient" : "Book Slot"}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
