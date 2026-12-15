"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Search,
  UserPlus,
  Users,
  Wallet,
  CalendarCheck,
  UserCheck,
  MessageSquare,
  Stethoscope,
  Calendar,
  Receipt,
  Sparkles,
  RefreshCw,
  Eye,
  Send,
  Loader2,
  Phone,
  MapPin,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { QuickPatientRegistrationModal } from "@/components/appointments/QuickPatientRegistrationModal";
import { useActiveBranch } from "@/hooks/useActiveBranch";
import { readSwrCache, writeSwrCache } from "@/lib/client-swr";
import { formatCurrencyINR } from "@/utils/formatting";

interface DirectoryPatient {
  id: string;
  uhid: string;
  fullName: string;
  gender: "male" | "female" | "other";
  age: number | null;
  ageGroup: "PAEDIATRIC" | "ADULT" | "SENIOR" | null;
  phone: string;
  phoneE164: string | null;
  city: string | null;
  bloodGroup: string | null;
  allergies: string[] | null;
  source: string;
  branchId: string | null;
  branchName: string | null;
  branchCode: string | null;
  visitCount: number;
  lastVisitDate: string | null;
  rxCount: number;
  invoiceCount: number;
  outstandingBalance: number;
  createdAt: string;
}

interface DirectorySummary {
  totalPatients: number;
  activePatients: number;
  confirmedAppointments: number;
  paymentDuesTotal: number;
  paymentDuesCount: number;
}

type PeriodKey = "7d" | "30d" | "90d" | "ytd" | "all";
type KpiFilterKey = "all" | "active" | "confirmed" | "due";

const PERIOD_STORAGE_KEY = "hms_patients_period_v1";

function loadSavedPeriod(): PeriodKey {
  if (typeof window === "undefined") return "30d";
  const val = window.localStorage.getItem(PERIOD_STORAGE_KEY);
  if (val === "7d" || val === "30d" || val === "90d" || val === "ytd" || val === "all") {
    return val;
  }
  return "30d";
}

export default function PatientsDirectoryPage() {
  const router = useRouter();
  const { activeBranchId, activeBranch, isAllBranches } = useActiveBranch();

  const [period, setPeriod] = React.useState<PeriodKey>(() => loadSavedPeriod());
  const [kpiFilter, setKpiFilter] = React.useState<KpiFilterKey>("all");

  const [patients, setPatients] = React.useState<DirectoryPatient[]>([]);
  const [summary, setSummary] = React.useState<DirectorySummary>({
    totalPatients: 0,
    activePatients: 0,
    confirmedAppointments: 0,
    paymentDuesTotal: 0,
    paymentDuesCount: 0,
  });
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  // Search & Filters
  const [searchQuery, setSearchQuery] = React.useState("");
  const [debouncedQuery, setDebouncedQuery] = React.useState("");
  const [genderFilter, setGenderFilter] = React.useState("");
  const [ageGroupFilter, setAgeGroupFilter] = React.useState("");
  const [sourceFilter, setSourceFilter] = React.useState("");
  const [onlyWithDue, setOnlyWithDue] = React.useState(false);
  const [onlyWithAllergies, setOnlyWithAllergies] = React.useState(false);

  // Register Modal
  const [registerOpen, setRegisterOpen] = React.useState(false);

  // WhatsApp Send Modal
  const [waPatient, setWaPatient] = React.useState<DirectoryPatient | null>(null);
  const [waPhone, setWaPhone] = React.useState("");
  const [waTemplate, setWaTemplate] = React.useState<
    "bill_receipt_v1" | "prescription_ready_v1" | "appointment_confirmation_v1"
  >("prescription_ready_v1");
  const [waSending, setWaSending] = React.useState(false);
  const [waFeedback, setWaFeedback] = React.useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  React.useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(searchQuery.trim()), 200);
    return () => window.clearTimeout(t);
  }, [searchQuery]);

  const handlePeriodChange = (nextPeriod: PeriodKey) => {
    setPeriod(nextPeriod);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(PERIOD_STORAGE_KEY, nextPeriod);
    }
  };

  const loadPatients = React.useCallback(async () => {
    const params = new URLSearchParams({
      directory: "true",
      limit: "150",
      period,
      kpiFilter,
    });
    if (debouncedQuery) params.set("query", debouncedQuery);
    if (activeBranchId) params.set("branchId", activeBranchId);
    if (genderFilter) params.set("gender", genderFilter);
    if (ageGroupFilter) params.set("ageGroup", ageGroupFilter);
    if (sourceFilter) params.set("source", sourceFilter);
    if (onlyWithDue) params.set("hasDue", "true");
    if (onlyWithAllergies) params.set("hasAllergies", "true");

    const url = `/api/crm/patients?${params.toString()}`;
    const cached = readSwrCache<{ patients: DirectoryPatient[]; summary: DirectorySummary }>(url);
    if (cached) {
      setPatients(cached.patients);
      setSummary(cached.summary);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);

    try {
      const res = await fetch(url);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to load clinic patients");
      }
      const nextPatients = data.patients || [];
      const nextSummary = data.summary || {
        totalPatients: 0,
        activePatients: 0,
        confirmedAppointments: 0,
        paymentDuesTotal: 0,
        paymentDuesCount: 0,
      };
      setPatients(nextPatients);
      setSummary(nextSummary);
      writeSwrCache(url, { patients: nextPatients, summary: nextSummary });
    } catch (err) {
      if (!cached) {
        setError(err instanceof Error ? err.message : "Failed to load patients");
      }
    } finally {
      setLoading(false);
    }
  }, [
    debouncedQuery,
    activeBranchId,
    period,
    kpiFilter,
    genderFilter,
    ageGroupFilter,
    sourceFilter,
    onlyWithDue,
    onlyWithAllergies,
  ]);

  React.useEffect(() => {
    void loadPatients();
  }, [loadPatients]);

  const hasActiveFilters = Boolean(
    debouncedQuery ||
      kpiFilter !== "all" ||
      genderFilter ||
      ageGroupFilter ||
      sourceFilter ||
      onlyWithDue ||
      onlyWithAllergies
  );

  const clearFilters = () => {
    setSearchQuery("");
    setDebouncedQuery("");
    setKpiFilter("all");
    setGenderFilter("");
    setAgeGroupFilter("");
    setSourceFilter("");
    setOnlyWithDue(false);
    setOnlyWithAllergies(false);
  };

  const openWhatsAppModal = (e: React.MouseEvent, p: DirectoryPatient) => {
    e.stopPropagation();
    setWaPatient(p);
    setWaPhone(p.phoneE164 || p.phone || "");
    setWaTemplate("prescription_ready_v1");
    setWaFeedback(null);
  };

  const handleSendWhatsApp = async () => {
    if (!waPatient) return;
    if (!waPhone.trim() || waPhone.replace(/\D/g, "").length < 10) {
      setWaFeedback({
        type: "err",
        text: "Valid 10-digit patient mobile number is required.",
      });
      return;
    }

    setWaSending(true);
    setWaFeedback(null);
    try {
      const res = await fetch("/api/crm/whatsapp/outbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send_test",
          recipientPhone: waPhone.trim(),
          patientName: waPatient.fullName,
          templateName: waTemplate,
          branchId: activeBranchId || waPatient.branchId || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to queue WhatsApp message");
      }
      const docLabel =
        waTemplate === "bill_receipt_v1"
          ? "Invoice / Bill Receipt"
          : waTemplate === "prescription_ready_v1"
          ? "Prescription"
          : "Medical Record Summary";
      setWaFeedback({
        type: "ok",
        text: `${docLabel} queued for ${waPatient.fullName} on WhatsApp.`,
      });
    } catch (err) {
      setWaFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to send WhatsApp message",
      });
    } finally {
      setWaSending(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              Patients Directory
            </h1>
            {!isAllBranches && activeBranch?.name && (
              <Badge
                variant="outline"
                className="text-[11px] font-semibold bg-blue-50 text-blue-700 border-blue-200"
              >
                {activeBranch.name}
              </Badge>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Search all registered patients, open clinical &amp; billing records, and send prescriptions or invoices on WhatsApp
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select value={period} onValueChange={(v) => handlePeriodChange(v as PeriodKey)}>
            <SelectTrigger className="h-8 w-[140px] text-xs font-semibold" title="Filter KPIs & activity by time period">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="7d">Last 7 Days</SelectItem>
              <SelectItem value="30d">Last 30 Days</SelectItem>
              <SelectItem value="90d">Last 90 Days</SelectItem>
              <SelectItem value="ytd">Year to Date</SelectItem>
              <SelectItem value="all">All Time</SelectItem>
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadPatients()}
            disabled={loading}
            className="h-8 text-xs gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => setRegisterOpen(true)}
            className="h-8 bg-[#2563EB] hover:bg-blue-700 text-xs font-semibold gap-1.5"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Register Patient
          </Button>
        </div>
      </div>

      {/* Interactive Clickable KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setKpiFilter("all")}
          className={`text-left rounded-xl border bg-white p-3.5 shadow-2xs transition cursor-pointer flex items-center justify-between ${
            kpiFilter === "all"
              ? "border-blue-500 ring-2 ring-blue-500/15"
              : "border-slate-200 hover:border-slate-300"
          }`}
        >
          <div>
            <span className="text-[11px] font-semibold text-slate-500">Total Patients</span>
            <div className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">
              {summary.totalPatients}
            </div>
          </div>
          <div className="h-9 w-9 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
            <Users className="h-4 w-4" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setKpiFilter((prev) => (prev === "active" ? "all" : "active"))}
          className={`text-left rounded-xl border bg-white p-3.5 shadow-2xs transition cursor-pointer flex items-center justify-between ${
            kpiFilter === "active"
              ? "border-emerald-500 ring-2 ring-emerald-500/15"
              : "border-slate-200 hover:border-slate-300"
          }`}
        >
          <div>
            <span className="text-[11px] font-semibold text-slate-500">Active Patients</span>
            <div className="text-xl font-bold text-emerald-700 tabular-nums mt-0.5">
              {summary.activePatients}
            </div>
          </div>
          <div className="h-9 w-9 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <UserCheck className="h-4 w-4" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setKpiFilter((prev) => (prev === "confirmed" ? "all" : "confirmed"))}
          className={`text-left rounded-xl border bg-white p-3.5 shadow-2xs transition cursor-pointer flex items-center justify-between ${
            kpiFilter === "confirmed"
              ? "border-indigo-500 ring-2 ring-indigo-500/15"
              : "border-slate-200 hover:border-slate-300"
          }`}
        >
          <div>
            <span className="text-[11px] font-semibold text-slate-500">Confirmed Appointments</span>
            <div className="text-xl font-bold text-indigo-700 tabular-nums mt-0.5">
              {summary.confirmedAppointments}
            </div>
          </div>
          <div className="h-9 w-9 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
            <CalendarCheck className="h-4 w-4" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setKpiFilter((prev) => (prev === "due" ? "all" : "due"))}
          className={`text-left rounded-xl border bg-white p-3.5 shadow-2xs transition cursor-pointer flex items-center justify-between ${
            kpiFilter === "due"
              ? "border-amber-500 ring-2 ring-amber-500/15"
              : "border-slate-200 hover:border-slate-300"
          }`}
        >
          <div>
            <span className="text-[11px] font-semibold text-slate-500">
              Payment Dues ({summary.paymentDuesCount})
            </span>
            <div className="text-xl font-bold text-amber-700 tabular-nums mt-0.5">
              {formatCurrencyINR(summary.paymentDuesTotal)}
            </div>
          </div>
          <div className="h-9 w-9 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
            <Wallet className="h-4 w-4" />
          </div>
        </button>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs space-y-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search patient by name, UHID, mobile number, or city..."
              className="pl-9 h-9 text-xs"
            />
          </div>

          <select
            value={genderFilter}
            onChange={(e) => setGenderFilter(e.target.value)}
            className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          >
            <option value="">All Genders</option>
            <option value="male">Male</option>
            <option value="female">Female</option>
            <option value="other">Other</option>
          </select>

          <select
            value={ageGroupFilter}
            onChange={(e) => setAgeGroupFilter(e.target.value)}
            className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          >
            <option value="">All Age Groups</option>
            <option value="PAEDIATRIC">Paediatric (&lt;18)</option>
            <option value="ADULT">Adult (18–59)</option>
            <option value="SENIOR">Senior (60+)</option>
          </select>

          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          >
            <option value="">All Sources</option>
            <option value="web">Web / Desk</option>
            <option value="walk_in">Walk-In</option>
            <option value="whatsapp_agent">WhatsApp</option>
            <option value="phone">Phone</option>
          </select>

          <button
            type="button"
            onClick={() => setOnlyWithDue((v) => !v)}
            className={`h-9 px-3 rounded-md border text-xs font-semibold transition ${
              onlyWithDue
                ? "border-amber-400 bg-amber-50 text-amber-800"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            Pending Due
          </button>

          <button
            type="button"
            onClick={() => setOnlyWithAllergies((v) => !v)}
            className={`h-9 px-3 rounded-md border text-xs font-semibold transition ${
              onlyWithAllergies
                ? "border-rose-400 bg-rose-50 text-rose-800"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            Allergies
          </button>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="h-9 px-2.5 rounded-md text-xs font-semibold text-slate-500 hover:text-slate-900 inline-flex items-center gap-1"
            >
              <X className="h-3.5 w-3.5" />
              Clear
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700">
          {error}
        </div>
      )}

      {/* Industry-Grade Patients Table */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-slate-50/80">
                <TableHead>UHID</TableHead>
                <TableHead>Patient Name</TableHead>
                <TableHead>Age / Gender</TableHead>
                <TableHead>Mobile &amp; Location</TableHead>
                <TableHead>Visits &amp; Last Visit</TableHead>
                <TableHead className="text-center">Rx / Bills</TableHead>
                <TableHead className="text-right">Balance Due</TableHead>
                <TableHead className="text-right">Staff &amp; WhatsApp Shortcuts</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-10 text-xs text-slate-400">
                    <Loader2 className="h-4 w-4 animate-spin inline mr-2" />
                    Loading clinic patients...
                  </TableCell>
                </TableRow>
              ) : patients.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-10 text-xs text-slate-500">
                    No patients match your search or filters.
                  </TableCell>
                </TableRow>
              ) : (
                patients.map((p) => {
                  const allergies = p.allergies || [];
                  return (
                    <TableRow
                      key={p.id}
                      onClick={() => router.push(`/patients/${p.id}`)}
                      className="cursor-pointer hover:bg-blue-50/40 transition-colors"
                    >
                      <TableCell className="font-mono text-xs font-bold text-[#2563EB] whitespace-nowrap">
                        {p.uhid}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-900 text-xs">
                            {p.fullName}
                          </span>
                          {allergies.length > 0 && (
                            <Badge
                              variant="outline"
                              className="border-rose-300 bg-rose-50 text-rose-700 text-[10px] px-1.5 py-0"
                            >
                              Allergy
                            </Badge>
                          )}
                        </div>
                        {p.branchCode && (
                          <span className="text-[10px] text-slate-400 font-mono">
                            {p.branchCode}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-slate-600 capitalize whitespace-nowrap">
                        {p.age ? `${p.age}Y` : "—"} · {p.gender}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1 text-xs text-slate-800 tabular-nums">
                          <Phone className="h-3 w-3 text-slate-400" />
                          {p.phoneE164 || p.phone}
                        </div>
                        {p.city && (
                          <div className="flex items-center gap-1 text-[10px] text-slate-500">
                            <MapPin className="h-2.5 w-2.5 text-slate-400" />
                            {p.city}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="text-xs font-semibold text-slate-800 tabular-nums">
                          {p.visitCount} {p.visitCount === 1 ? "visit" : "visits"}
                        </div>
                        <div className="text-[10px] text-slate-500 tabular-nums">
                          {p.lastVisitDate ? `Last: ${p.lastVisitDate}` : "No visits yet"}
                        </div>
                      </TableCell>
                      <TableCell className="text-center text-xs font-mono text-slate-600 tabular-nums">
                        {p.rxCount} Rx · {p.invoiceCount} Bill
                      </TableCell>
                      <TableCell className="text-right text-xs font-bold tabular-nums">
                        {p.outstandingBalance > 0 ? (
                          <span className="text-amber-700">
                            {formatCurrencyINR(p.outstandingBalance)}
                          </span>
                        ) : (
                          <span className="text-emerald-600 font-semibold">Settled</span>
                        )}
                      </TableCell>
                      <TableCell
                        className="text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={(e) => openWhatsAppModal(e, p)}
                            className="h-7 px-2 text-[11px] border-emerald-200 bg-emerald-50/70 text-emerald-700 hover:bg-emerald-100"
                            title="Send Invoice / Prescription / Medical Record via WhatsApp"
                          >
                            <MessageSquare className="h-3 w-3" />
                          </Button>
                          <Button
                            asChild
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-[11px] border-slate-200 text-slate-700 hover:bg-slate-50"
                            title="Open OPD Clinical"
                          >
                            <Link href={`/opd?patientId=${p.id}`}>
                              <Stethoscope className="h-3 w-3 text-blue-600" />
                            </Link>
                          </Button>
                          <Button
                            asChild
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-[11px] border-slate-200 text-slate-700 hover:bg-slate-50"
                            title="Book Appointment"
                          >
                            <Link href={`/appointments?patientId=${p.id}`}>
                              <Calendar className="h-3 w-3 text-indigo-600" />
                            </Link>
                          </Button>
                          <Button
                            asChild
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-[11px] border-slate-200 text-slate-700 hover:bg-slate-50"
                            title="Create Invoice / Bill"
                          >
                            <Link href={`/billing?patientId=${p.id}`}>
                              <Receipt className="h-3 w-3 text-emerald-600" />
                            </Link>
                          </Button>
                          <Button
                            asChild
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-[11px] border-indigo-200 bg-indigo-50/60 text-indigo-700 hover:bg-indigo-100"
                            title="Open in AI Copilot"
                          >
                            <Link href={`/dashboard/copilot?patientId=${p.id}`}>
                              <Sparkles className="h-3 w-3" />
                            </Link>
                          </Button>
                          <Button
                            asChild
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-[11px] border-blue-200 text-blue-700 hover:bg-blue-50"
                            title="View Full Patient Record"
                          >
                            <Link href={`/patients/${p.id}`}>
                              <Eye className="h-3 w-3" />
                            </Link>
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Register Patient Modal */}
      <QuickPatientRegistrationModal
        open={registerOpen}
        onOpenChange={setRegisterOpen}
        onPatientCreated={() => {
          void loadPatients();
        }}
      />

      {/* Send via WhatsApp Modal */}
      <Dialog open={Boolean(waPatient)} onOpenChange={(o) => !o && setWaPatient(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <MessageSquare className="h-4 w-4 text-emerald-600" />
              Send to Patient via WhatsApp
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Patient: <strong>{waPatient?.fullName}</strong> ({waPatient?.uhid})
            </DialogDescription>
          </DialogHeader>

          {waPatient && (
            <div className="space-y-3 py-1 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  WhatsApp Mobile Number
                </label>
                <Input
                  value={waPhone}
                  onChange={(e) => setWaPhone(e.target.value)}
                  placeholder="10-digit mobile number"
                  className="h-8 text-xs tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <label className="font-semibold text-slate-700 block">
                  Select Document to Send
                </label>
                {(
                  [
                    {
                      id: "prescription_ready_v1",
                      title: "Prescription (Rx)",
                      desc: "Send latest approved digital prescription & medication instructions",
                    },
                    {
                      id: "bill_receipt_v1",
                      title: "Invoice / Billing Receipt",
                      desc: "Send tax invoice & payment receipt details",
                    },
                    {
                      id: "appointment_confirmation_v1",
                      title: "Medical Record & Visit Summary",
                      desc: "Send clinical visit summary & follow-up care note",
                    },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setWaTemplate(opt.id)}
                    className={`w-full text-left rounded-lg border p-2.5 transition ${
                      waTemplate === opt.id
                        ? "border-emerald-500 bg-emerald-50/70"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                    }`}
                  >
                    <div className="font-semibold text-slate-900">{opt.title}</div>
                    <div className="text-[11px] text-slate-500">{opt.desc}</div>
                  </button>
                ))}
              </div>

              {waFeedback && (
                <div
                  className={`rounded-lg border p-2.5 font-medium ${
                    waFeedback.type === "ok"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-rose-200 bg-rose-50 text-rose-700"
                  }`}
                >
                  {waFeedback.text}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setWaPatient(null)}
                  className="h-8 text-xs"
                >
                  Close
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={waSending}
                  onClick={handleSendWhatsApp}
                  className="h-8 bg-emerald-600 hover:bg-emerald-700 text-xs font-bold gap-1.5"
                >
                  {waSending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  Send on WhatsApp
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
