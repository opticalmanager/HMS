"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  CalendarClock,
  Clock,
  Building2,
  Phone,
  Stethoscope,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Ban,
  ClipboardList,
  RefreshCw,
  IndianRupee,
  UserCheck,
  ExternalLink,
  Pencil,
  Save,
  KeyRound,
  Copy,
  Check,
  Trash2,
  Plus,
  Globe,
  Unlock,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { invalidateSwrCache, readSwrCache, writeSwrCache } from "@/lib/client-swr";
import {
  DoctorAvailabilityWorkspace,
  type SlotMatrixResponse,
} from "@/components/doctors/DoctorAvailabilityWorkspace";
import {
  DoctorWeeklyScheduleEditor,
  type DoctorScheduleItem,
} from "@/components/doctors/DoctorWeeklyScheduleEditor";

type AssignmentMode =
  | "PRIMARY"
  | "ON_DEMAND"
  | "SCHEDULED_VISITS"
  | "ROSTERED_SUPPORT"
  | "OUTSTATION"
  | "UNAVAILABLE";

interface BranchAssignment {
  id: string;
  branchId: string;
  assignmentMode: AssignmentMode;
  allowedAppointmentTypeCodes: string[];
  minNoticeHours: number;
  isActive: boolean;
  notes: string | null;
}

interface DoctorDetail {
  id: string;
  userId: string | null;
  primaryBranchId: string | null;
  fullName: string;
  roleTitle: string | null;
  specialty: string;
  phoneE164: string | null;
  consultationFee: string | number;
  minAdvanceNoticeHours: number;
  isVisitingConsultant: boolean;
  coveredAppointmentTypeCodes: string[];
  blockedAppointmentTypeCodes: string[];
  notes: string | null;
  isActive: boolean;
  agentEnabled: boolean;
  whatsappPhone: string | null;
  hasAgentToken?: boolean;
  agentTokenCreatedAt?: string | null;
  branchAssignments: BranchAssignment[];
}

interface BranchRow {
  id: string;
  name: string;
  code: string;
  city: string | null;
  isPrimary: boolean;
}

interface SlotBlockRow {
  id: string;
  branchId: string | null;
  startAt: string;
  endAt: string;
  reason: string | null;
  createdVia?: string;
}

interface AppointmentRow {
  id: string;
  patientId: string;
  patientName?: string;
  patientPhone?: string;
  patientUhid?: string;
  branchId: string | null;
  branchName?: string | null;
  appointmentDate: string;
  timeSlot: string;
  status: string;
  tokenNumber: number | null;
  chiefComplaints: string | null;
  department: string;
  isWalkIn: boolean;
}

interface AppointmentTypeOption {
  id: string;
  code: string;
  name: string;
  category: string;
}

type DoctorTab = "overview" | "availability" | "schedule" | "profile";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const ASSIGNMENT_MODES: Array<{ value: AssignmentMode; label: string }> = [
  { value: "PRIMARY", label: "Primary" },
  { value: "ON_DEMAND", label: "On Demand" },
  { value: "SCHEDULED_VISITS", label: "Scheduled Visits" },
  { value: "ROSTERED_SUPPORT", label: "Rostered Support" },
  { value: "OUTSTATION", label: "Outstation" },
  { value: "UNAVAILABLE", label: "Unavailable" },
];

const STATUS_BADGE: Record<string, string> = {
  pending_approval: "bg-purple-50 text-purple-700 border-purple-200",
  scheduled: "bg-blue-50 text-blue-700 border-blue-200",
  confirmed: "bg-blue-50 text-blue-700 border-blue-200",
  arrived: "bg-amber-50 text-amber-700 border-amber-200",
  checked_in: "bg-amber-50 text-amber-700 border-amber-200",
  in_consultation: "bg-indigo-50 text-indigo-700 border-indigo-200",
  in_progress: "bg-indigo-50 text-indigo-700 border-indigo-200",
  completed: "bg-emerald-50 text-emerald-700 border-emerald-200",
  cancelled: "bg-rose-50 text-rose-700 border-rose-200",
  no_show: "bg-slate-100 text-slate-600 border-slate-200",
};

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getInitials(name: string): string {
  const cleaned = name.replace(/^Dr\.?\s+/i, "").trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "DR";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function broadcastDoctorUpdate() {
  invalidateSwrCache("appts:");
  invalidateSwrCache("doctors:");
  invalidateSwrCache("doctor:");
  invalidateSwrCache("slots:");
  invalidateSwrCache("staff:");
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("hms-doctor-schedule-updated"));
  }
}

interface DoctorDetailCachePayload {
  doctor: DoctorDetail;
  role: string;
  branches: BranchRow[];
  schedules: DoctorScheduleItem[];
  blocks: SlotBlockRow[];
  appointments: AppointmentRow[];
  appointmentTypes: AppointmentTypeOption[];
}

export default function DoctorDetailPage() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const doctorId = params?.id;
  const detailCacheKey = doctorId ? `doctor:detail:${doctorId}` : "";

  const [cachedDetail] = useState<DoctorDetailCachePayload | null>(() =>
    detailCacheKey ? readSwrCache<DoctorDetailCachePayload>(detailCacheKey, 3 * 60 * 1000) : null
  );

  const initialTab = (searchParams.get("tab") as DoctorTab | null) || "overview";
  const [activeTab, setActiveTab] = useState<DoctorTab>(
    ["overview", "availability", "schedule", "profile"].includes(initialTab)
      ? initialTab
      : "overview"
  );

  const [doctor, setDoctor] = useState<DoctorDetail | null>(() => cachedDetail?.doctor ?? null);
  const [role, setRole] = useState<string>(() => cachedDetail?.role ?? "");
  const [branches, setBranches] = useState<BranchRow[]>(() => cachedDetail?.branches ?? []);
  const [schedules, setSchedules] = useState<DoctorScheduleItem[]>(
    () => cachedDetail?.schedules ?? []
  );
  const [blocks, setBlocks] = useState<SlotBlockRow[]>(() => cachedDetail?.blocks ?? []);
  const [appointments, setAppointments] = useState<AppointmentRow[]>(
    () => cachedDetail?.appointments ?? []
  );
  const [appointmentTypes, setAppointmentTypes] = useState<AppointmentTypeOption[]>(
    () => cachedDetail?.appointmentTypes ?? []
  );

  const [todayMatrix, setTodayMatrix] = useState<SlotMatrixResponse | null>(null);
  const [apptFilter, setApptFilter] = useState<"upcoming" | "completed" | "all">("upcoming");
  const [loading, setLoading] = useState<boolean>(() => !cachedDetail);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [globalFeedback, setGlobalFeedback] = useState<string | null>(null);

  // Profile Edit Form State
  const [editFullName, setEditFullName] = useState("");
  const [editRoleTitle, setEditRoleTitle] = useState("");
  const [editSpecialty, setEditSpecialty] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editFee, setEditFee] = useState("500");
  const [editMinNotice, setEditMinNotice] = useState(0);
  const [editPrimaryBranchId, setEditPrimaryBranchId] = useState("");
  const [editIsVisiting, setEditIsVisiting] = useState(false);
  const [editIsActive, setEditIsActive] = useState(true);
  const [editNotes, setEditNotes] = useState("");
  const [editCoveredCodes, setEditCoveredCodes] = useState<string[]>([]);
  const [editBlockedCodes, setEditBlockedCodes] = useState<string[]>([]);
  const [savingProfile, setSavingProfile] = useState(false);

  // Branch Assignment Form State
  const [newAssignBranchId, setNewAssignBranchId] = useState("");
  const [newAssignMode, setNewAssignMode] = useState<AssignmentMode>("PRIMARY");
  const [newAssignMinNotice, setNewAssignMinNotice] = useState(0);
  const [savingAssign, setSavingAssign] = useState(false);

  // Hermes / WhatsApp Agent Form State
  const [editWhatsappPhone, setEditWhatsappPhone] = useState("");
  const [editAgentEnabled, setEditAgentEnabled] = useState(false);
  const [savingAgent, setSavingAgent] = useState(false);
  const [rotatingToken, setRotatingToken] = useState(false);
  const [generatedToken, setGeneratedToken] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);

  const canManageSchedule = role === "owner" || role === "admin" || role === "doctor";
  const isAdmin = role === "owner" || role === "admin";

  const hydrateForms = useCallback((doc: DoctorDetail, availBranches: BranchRow[]) => {
    setEditFullName(doc.fullName || "");
    setEditRoleTitle(doc.roleTitle || "");
    setEditSpecialty(doc.specialty || "");
    setEditPhone(doc.phoneE164 || "");
    setEditFee(String(Number(doc.consultationFee || 0)));
    setEditMinNotice(doc.minAdvanceNoticeHours || 0);
    setEditPrimaryBranchId(doc.primaryBranchId || "");
    setEditIsVisiting(Boolean(doc.isVisitingConsultant));
    setEditIsActive(Boolean(doc.isActive));
    setEditNotes(doc.notes || "");
    setEditCoveredCodes(doc.coveredAppointmentTypeCodes || []);
    setEditBlockedCodes(doc.blockedAppointmentTypeCodes || []);
    setEditWhatsappPhone(doc.whatsappPhone || "");
    setEditAgentEnabled(Boolean(doc.agentEnabled));

    const assignedIds = new Set((doc.branchAssignments || []).map((a) => a.branchId));
    const firstUnassigned = availBranches.find((b) => !assignedIds.has(b.id));
    setNewAssignBranchId(firstUnassigned?.id || availBranches[0]?.id || "");
  }, []);

  const loadDoctor = useCallback(
    async (silent = false) => {
      if (!doctorId) return;
      const hasCached = Boolean(
        detailCacheKey && readSwrCache<DoctorDetailCachePayload>(detailCacheKey, 3 * 60 * 1000)
      );
      if (silent || hasCached) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await fetch(`/api/crm/doctors/${doctorId}`, { cache: "no-store" });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error || "Failed to load doctor details");
        }
        const data = await res.json();
        const branchList: BranchRow[] = data.branches || [];
        setDoctor(data.doctor);
        setRole(data.role || "");
        setBranches(branchList);
        setSchedules(data.schedules || []);
        setBlocks(data.blocks || []);
        setAppointments(data.appointments || []);
        setAppointmentTypes(data.appointmentTypes || []);
        if (!silent) {
          hydrateForms(data.doctor, branchList);
        }

        if (detailCacheKey && data.doctor) {
          writeSwrCache<DoctorDetailCachePayload>(detailCacheKey, {
            doctor: data.doctor,
            role: data.role || "",
            branches: branchList,
            schedules: data.schedules || [],
            blocks: data.blocks || [],
            appointments: data.appointments || [],
            appointmentTypes: data.appointmentTypes || [],
          });
        }

        // Unblock initial page render immediately; fetch today's slot summary non-blockingly
        setLoading(false);

        const defaultBranch =
          data.doctor?.primaryBranchId ||
          data.doctor?.branchAssignments?.find(
            (a: BranchAssignment) => a.isActive && a.assignmentMode !== "UNAVAILABLE"
          )?.branchId ||
          branchList[0]?.id ||
          "";
        const qs = new URLSearchParams({ date: getLocalTodayIso() });
        if (defaultBranch) qs.set("branchId", defaultBranch);
        void fetch(`/api/crm/doctors/${doctorId}/slots?${qs.toString()}`, {
          cache: "no-store",
        })
          .then((slotRes) => (slotRes.ok ? slotRes.json() : null))
          .then((slotData) => {
            if (slotData?.success) {
              setTodayMatrix(slotData);
            }
          })
          .catch(() => {});
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load doctor");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [doctorId, detailCacheKey, hydrateForms]
  );

  useEffect(() => {
    loadDoctor(false);
  }, [loadDoctor]);

  // Auto-refresh on tab focus so external updates (Booking / Hermes Agent) reflect immediately
  useEffect(() => {
    const onFocus = () => {
      if (document.visibilityState === "visible") {
        void loadDoctor(true);
      }
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [loadDoctor]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doctorId) return;
    setSavingProfile(true);
    setError(null);
    setGlobalFeedback(null);
    try {
      const res = await fetch(`/api/crm/doctors/${doctorId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: editFullName.trim(),
          roleTitle: editRoleTitle.trim() || null,
          specialty: editSpecialty.trim(),
          phone: editPhone.trim() || undefined,
          consultationFee: editFee,
          minAdvanceNoticeHours: Number(editMinNotice) || 0,
          primaryBranchId: editPrimaryBranchId || null,
          isVisitingConsultant: editIsVisiting,
          isActive: editIsActive,
          notes: editNotes.trim() || null,
          coveredAppointmentTypeCodes: editCoveredCodes,
          blockedAppointmentTypeCodes: editBlockedCodes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to update doctor profile");
      }
      broadcastDoctorUpdate();
      setDoctor(data.doctor);
      hydrateForms(data.doctor, branches);
      setGlobalFeedback(
        "Doctor profile saved and synced across Appointment Booking, CRM & Hermes Agent."
      );
      await loadDoctor(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save doctor profile");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleUpsertBranchAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doctorId || !newAssignBranchId) return;
    setSavingAssign(true);
    setError(null);
    setGlobalFeedback(null);
    try {
      const res = await fetch("/api/crm/doctors/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          doctorId,
          branchId: newAssignBranchId,
          assignmentMode: newAssignMode,
          minNoticeHours: Number(newAssignMinNotice) || 0,
          isActive: newAssignMode !== "UNAVAILABLE",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to update branch assignment");
      }
      broadcastDoctorUpdate();
      setGlobalFeedback("Branch assignment saved and synced across Booking & Hermes Agent.");
      await loadDoctor(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save branch assignment");
    } finally {
      setSavingAssign(false);
    }
  };

  const handleRemoveBranchAssignment = async (branchId: string) => {
    if (!doctorId) return;
    setSavingAssign(true);
    setError(null);
    setGlobalFeedback(null);
    try {
      const res = await fetch(
        `/api/crm/doctors/assignments?doctorId=${doctorId}&branchId=${branchId}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to remove branch assignment");
      }
      broadcastDoctorUpdate();
      setGlobalFeedback("Branch assignment removed.");
      await loadDoctor(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove branch assignment");
    } finally {
      setSavingAssign(false);
    }
  };

  const handleSaveAgentSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doctorId) return;
    setSavingAgent(true);
    setError(null);
    setGlobalFeedback(null);
    try {
      const res = await fetch(`/api/crm/doctors/${doctorId}/agent`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          whatsappPhone: editWhatsappPhone.trim() || null,
          agentEnabled: editAgentEnabled,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to save Hermes Agent settings");
      }
      broadcastDoctorUpdate();
      setGlobalFeedback("Hermes WhatsApp Agent settings saved.");
      await loadDoctor(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update agent settings");
    } finally {
      setSavingAgent(false);
    }
  };

  const handleRotateAgentToken = async () => {
    if (!doctorId) return;
    setRotatingToken(true);
    setError(null);
    try {
      const res = await fetch(`/api/crm/doctors/${doctorId}/agent`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to rotate agent token");
      }
      setGeneratedToken(data.agentToken);
      setCopiedToken(false);
      broadcastDoctorUpdate();
      setGlobalFeedback("New Hermes Agent token generated. Copy it now — shown once.");
      await loadDoctor(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate token");
    } finally {
      setRotatingToken(false);
    }
  };

  const handleQuickUnblock = async (blockId: string) => {
    setError(null);
    setGlobalFeedback(null);
    try {
      const res = await fetch(`/api/crm/schedules/blocks?id=${blockId}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to unblock time");
      }
      broadcastDoctorUpdate();
      setGlobalFeedback("Block removed — slots reopened immediately across all channels.");
      await loadDoctor(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to unblock");
    }
  };

  const branchMap = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);
  const todayIso = useMemo(() => getLocalTodayIso(), []);

  const handleAvailabilityMutated = useCallback(() => {
    void loadDoctor(true);
  }, [loadDoctor]);

  const handleAvailabilityMatrixLoaded = useCallback(
    (m: SlotMatrixResponse) => {
      if (m.date === todayIso) setTodayMatrix(m);
    },
    [todayIso]
  );

  const filteredAppointments = useMemo(() => {
    return appointments.filter((a) => {
      if (apptFilter === "upcoming") {
        return (
          a.appointmentDate >= todayIso &&
          a.status !== "completed" &&
          a.status !== "cancelled" &&
          a.status !== "no_show"
        );
      }
      if (apptFilter === "completed") {
        return a.status === "completed";
      }
      return true;
    });
  }, [appointments, apptFilter, todayIso]);

  const upcomingCount = useMemo(
    () =>
      appointments.filter(
        (a) =>
          a.appointmentDate >= todayIso &&
          a.status !== "completed" &&
          a.status !== "cancelled" &&
          a.status !== "no_show"
      ).length,
    [appointments, todayIso]
  );

  const todayCount = useMemo(
    () =>
      appointments.filter(
        (a) =>
          a.appointmentDate === todayIso &&
          a.status !== "cancelled" &&
          a.status !== "no_show"
      ).length,
    [appointments, todayIso]
  );

  const defaultBranchId = useMemo(() => {
    if (!doctor) return "";
    const activeAssign = doctor.branchAssignments?.find(
      (a) => a.isActive && a.assignmentMode !== "UNAVAILABLE"
    );
    return doctor.primaryBranchId || activeAssign?.branchId || branches[0]?.id || "";
  }, [doctor, branches]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-36 animate-pulse rounded-xl border border-slate-200 bg-white" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="h-96 animate-pulse rounded-xl border border-slate-200 bg-white lg:col-span-5" />
          <div className="h-96 animate-pulse rounded-xl border border-slate-200 bg-white lg:col-span-7" />
        </div>
      </div>
    );
  }

  if (!doctor) {
    return (
      <div className="space-y-4">
        <Link
          href="/staff"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Doctors &amp; Staff
        </Link>
        <div className="flex items-center gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs font-medium text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error || "Doctor not found"}</span>
        </div>
      </div>
    );
  }

  const feeNum = Number(doctor.consultationFee || 0);
  const activeShiftsCount = schedules.filter((s) => s.isActive).length;

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Top Breadcrumb + Logical Navigation & Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/staff"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Doctors
          </Link>
          <Link
            href="/staff?tab=staff"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
          >
            Staff Directory
          </Link>
          <button
            type="button"
            onClick={() => loadDoctor(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
            title="Sync latest changes from Booking & Hermes Agent"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
            Sync
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManageSchedule && (
            <button
              type="button"
              onClick={() => setActiveTab("profile")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition",
                activeTab === "profile"
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              )}
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit Personal Details
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab("availability")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold shadow-xs transition",
              activeTab === "availability"
                ? "bg-emerald-700 text-white ring-2 ring-emerald-200"
                : "bg-emerald-600 text-white hover:bg-emerald-700"
            )}
          >
            <Clock className="h-3.5 w-3.5" />
            Availability &amp; Time Slots
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("schedule")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition",
              activeTab === "schedule"
                ? "border-blue-600 bg-blue-50 text-blue-700"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            )}
          >
            <CalendarClock className="h-3.5 w-3.5 text-blue-600" />
            Weekly Slots
          </button>
          <Link
            href="/appointments"
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700"
          >
            <Calendar className="h-3.5 w-3.5" />
            Book Appointment
          </Link>
          <Link
            href="/opd"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <ClipboardList className="h-3.5 w-3.5 text-emerald-600" />
            OPD Queue
          </Link>
        </div>
      </div>

      {/* Global Feedback / Error Banners */}
      {globalFeedback && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{globalFeedback}</span>
          </div>
          <button type="button" onClick={() => setGlobalFeedback(null)}>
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
          <button type="button" onClick={() => setError(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Doctor Profile Header Card (Central Source of Truth) */}
      <div className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-2xs">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-lg font-bold text-white shadow-sm">
              {getInitials(doctor.fullName)}
            </div>
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-slate-900">
                  {doctor.fullName}
                </h1>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                    doctor.isActive
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : "border-slate-200 bg-slate-100 text-slate-600"
                  )}
                >
                  <CheckCircle2 className="h-3 w-3" />
                  {doctor.isActive ? "Active Practitioner" : "Inactive"}
                </span>
                {doctor.isVisitingConsultant && (
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700">
                    Visiting Consultant
                  </span>
                )}
                {doctor.agentEnabled && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                    <Sparkles className="h-3 w-3" />
                    Hermes Agent Active
                  </span>
                )}
              </div>

              <p className="text-xs font-semibold text-blue-700">
                {doctor.roleTitle || "Consultant"}
              </p>
              <p className="max-w-3xl text-xs leading-relaxed text-slate-600">
                {doctor.specialty}
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <IndianRupee className="h-3.5 w-3.5 text-slate-400" />
                  Fee:{" "}
                  <strong className="text-slate-900">
                    ₹{feeNum.toLocaleString("en-IN")}
                  </strong>
                </span>
                {doctor.phoneE164 && (
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <Phone className="h-3.5 w-3.5 text-slate-400" />
                    {doctor.phoneE164}
                  </span>
                )}
                {doctor.whatsappPhone && (
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
                    WA: +{doctor.whatsappPhone}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Clock className="h-3.5 w-3.5 text-slate-400" />
                  Min Notice: <strong>{doctor.minAdvanceNoticeHours}h</strong>
                </span>
              </div>
            </div>
          </div>

          {/* Live KPI Pills */}
          <div className="grid shrink-0 grid-cols-2 gap-2.5 sm:grid-cols-4 lg:w-88">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-center">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Today
              </p>
              <p className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
                {todayCount}
              </p>
            </div>
            <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-2.5 text-center">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-blue-700">
                Upcoming
              </p>
              <p className="mt-0.5 text-lg font-bold text-blue-700 tabular-nums">
                {upcomingCount}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab("availability")}
              className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-2.5 text-center transition hover:bg-emerald-100/70"
            >
              <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
                Open Today
              </p>
              <p className="mt-0.5 text-lg font-bold text-emerald-700 tabular-nums">
                {todayMatrix?.summary.available ?? 0}
              </p>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("schedule")}
              className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-2.5 text-center transition hover:bg-indigo-100/70"
            >
              <p className="text-[10px] font-semibold uppercase tracking-wider text-indigo-700">
                Shifts
              </p>
              <p className="mt-0.5 text-lg font-bold text-indigo-700 tabular-nums">
                {activeShiftsCount}
              </p>
            </button>
          </div>
        </div>

        {/* Branch Assignments & Central Sync Strip */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold text-slate-500">Branches:</span>
            {doctor.branchAssignments.length === 0 ? (
              <span className="text-[11px] text-slate-400">No branch assignments yet</span>
            ) : (
              doctor.branchAssignments.map((assign) => {
                const branch = branchMap.get(assign.branchId);
                return (
                  <span
                    key={assign.id}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium",
                      assign.assignmentMode === "UNAVAILABLE" || !assign.isActive
                        ? "border-rose-200 bg-rose-50/60 text-rose-700"
                        : "border-slate-200 bg-slate-50 text-slate-700"
                    )}
                  >
                    <Building2 className="h-3 w-3 text-blue-600" />
                    <span className="font-semibold">{branch?.name || "Branch"}</span>
                    <span className="text-slate-400">
                      ({assign.assignmentMode.replace(/_/g, " ")})
                    </span>
                    {assign.minNoticeHours > 0 && (
                      <span className="font-semibold text-amber-700 tabular-nums">
                        · {assign.minNoticeHours}h notice
                      </span>
                    )}
                  </span>
                );
              })
            )}
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
            <Globe className="h-3.5 w-3.5 text-blue-600" />
            Live Sync: Booking, CRM &amp; Hermes Agent
          </span>
        </div>
      </div>

      {/* Primary Section Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-1">
        <div className="flex flex-wrap items-center gap-1">
          {[
            { id: "overview" as const, label: "Overview & Appointments", icon: UserCheck },
            { id: "availability" as const, label: "Availability & Time Slots", icon: Clock },
            { id: "schedule" as const, label: "Weekly Slot Setup", icon: CalendarClock },
            {
              id: "profile" as const,
              label: "Edit Details, Branches & Agent",
              icon: Pencil,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-t-lg border-b-2 px-3.5 py-2 text-xs font-semibold transition",
                  active
                    ? "border-blue-600 bg-blue-50/60 text-blue-700"
                    : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        <Link
          href={`/staff/doctors/${doctorId}/availability`}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline"
        >
          Open Standalone Availability Page
          <ExternalLink className="h-3 w-3" />
        </Link>
      </div>

      {/* TAB 1: OVERVIEW & APPOINTMENTS */}
      {activeTab === "overview" && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* LEFT: Today's Slots Snapshot + Weekly Hours + Upcoming Blocks */}
          <div className="space-y-5 lg:col-span-5">
            {/* Today's Time Slots Quick Card */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <Clock className="h-4 w-4 text-emerald-600" />
                    Today&apos;s Time Slots ({todayIso})
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    {todayMatrix
                      ? `${todayMatrix.summary.available} Available · ${todayMatrix.summary.booked} Booked · ${todayMatrix.summary.blocked} Blocked`
                      : "Live slot snapshot"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab("availability")}
                  className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                >
                  Manage / Block
                </button>
              </div>

              <div className="mt-3.5">
                {!todayMatrix || todayMatrix.slots.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-4 text-center">
                    <p className="text-xs font-semibold text-slate-700">
                      No open slots scheduled today
                    </p>
                    {todayMatrix?.unavailableReason && (
                      <p className="mt-1 text-[11px] text-slate-500">
                        {todayMatrix.unavailableReason}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveTab("schedule")}
                      className="mt-2.5 text-[11px] font-semibold text-blue-600 hover:underline"
                    >
                      Configure Weekly Shifts →
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {todayMatrix.slots.slice(0, 16).map((slot) => {
                      if (slot.status === "AVAILABLE") {
                        return (
                          <button
                            key={slot.timeSlot}
                            type="button"
                            onClick={() => setActiveTab("availability")}
                            className="inline-flex items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50/70 px-2 py-1.5 text-[11px] font-semibold text-emerald-800 tabular-nums transition hover:bg-emerald-100"
                          >
                            {slot.timeSlot}
                          </button>
                        );
                      }
                      if (slot.status === "BOOKED") {
                        return (
                          <div
                            key={slot.timeSlot}
                            className="inline-flex flex-col items-center justify-center rounded-lg border border-blue-200 bg-blue-50/70 px-2 py-1 text-center text-[10px] font-semibold text-blue-800 tabular-nums"
                            title={slot.appointment?.patientName || "Booked"}
                          >
                            <span>{slot.timeSlot}</span>
                            <span className="max-w-full truncate text-[9px] font-normal">
                              {slot.appointment?.patientName || "Booked"}
                            </span>
                          </div>
                        );
                      }
                      if (slot.status === "BLOCKED") {
                        return (
                          <button
                            key={slot.timeSlot}
                            type="button"
                            onClick={() => setActiveTab("availability")}
                            className="inline-flex flex-col items-center justify-center rounded-lg border border-rose-200 bg-rose-50/70 px-2 py-1 text-center text-[10px] font-semibold text-rose-700 tabular-nums hover:bg-rose-100"
                          >
                            <span className="line-through">{slot.timeSlot}</span>
                            <span className="text-[9px] font-normal">Blocked</span>
                          </button>
                        );
                      }
                      return (
                        <div
                          key={slot.timeSlot}
                          className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] text-slate-400 tabular-nums"
                        >
                          {slot.timeSlot}
                        </div>
                      );
                    })}
                  </div>
                )}
                {todayMatrix && todayMatrix.slots.length > 16 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab("availability")}
                    className="mt-3 w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    View all {todayMatrix.slots.length} slots &amp; block options →
                  </button>
                )}
              </div>
            </div>

            {/* Weekly Schedule Snapshot */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <CalendarClock className="h-4 w-4 text-blue-600" />
                  Weekly Schedule
                </h2>
                <button
                  type="button"
                  onClick={() => setActiveTab("schedule")}
                  className="text-[11px] font-semibold text-blue-600 hover:underline"
                >
                  Edit Hours &amp; Slots
                </button>
              </div>

              {schedules.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500">
                  No custom weekly schedules configured (uses clinic branch defaults).
                </p>
              ) : (
                <div className="mt-3 space-y-2">
                  {schedules.map((sch) => {
                    const br = sch.branchId ? branchMap.get(sch.branchId) : null;
                    return (
                      <div
                        key={sch.id}
                        className={cn(
                          "flex items-center justify-between rounded-lg border px-3 py-2 text-xs",
                          sch.isActive
                            ? "border-slate-100 bg-slate-50/70"
                            : "border-slate-100 bg-slate-100/50 opacity-60"
                        )}
                      >
                        <div className="flex items-center gap-2">
                          <span className="w-9 font-bold text-slate-800">
                            {DAY_NAMES[sch.dayOfWeek] || `D${sch.dayOfWeek}`}
                          </span>
                          <span className="font-medium text-slate-700 tabular-nums">
                            {sch.startTime.slice(0, 5)} – {sch.endTime.slice(0, 5)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-slate-500">
                          {br && (
                            <span className="rounded bg-white px-1.5 py-0.5 font-medium text-slate-600 ring-1 ring-slate-200">
                              {br.code}
                            </span>
                          )}
                          <span className="tabular-nums">{sch.slotDurationMins || 15}m</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Upcoming Slot Blocks with Quick Unblock */}
            {blocks.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-800">
                    <Ban className="h-3.5 w-3.5" />
                    Upcoming Blocked Slots ({blocks.length})
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab("availability")}
                    className="text-[11px] font-semibold text-amber-900 hover:underline"
                  >
                    Manage
                  </button>
                </div>
                <div className="mt-2.5 space-y-2">
                  {blocks.slice(0, 6).map((b) => (
                    <div
                      key={b.id}
                      className="flex items-start justify-between gap-2 rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-800 tabular-nums">
                          {new Date(b.startAt).toLocaleString("en-IN", {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}{" "}
                          –{" "}
                          {new Date(b.endAt).toLocaleTimeString("en-IN", {
                            timeStyle: "short",
                          })}
                        </p>
                        {b.reason && (
                          <p className="mt-0.5 truncate text-[11px] text-slate-500">
                            {b.reason}
                          </p>
                        )}
                      </div>
                      {canManageSchedule && (
                        <button
                          type="button"
                          onClick={() => handleQuickUnblock(b.id)}
                          className="inline-flex shrink-0 items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-100"
                        >
                          <Unlock className="h-2.5 w-2.5" />
                          Unblock
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* RIGHT: Booked Slots & Appointments */}
          <div className="lg:col-span-7">
            <div className="rounded-xl border border-slate-200 bg-white shadow-2xs">
              <div className="flex flex-col gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <UserCheck className="h-4 w-4 text-blue-600" />
                    Booked Slots &amp; Appointments
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Real-time patient bookings assigned to {doctor.fullName}
                  </p>
                </div>

                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-semibold">
                  {(["upcoming", "completed", "all"] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setApptFilter(tab)}
                      className={cn(
                        "rounded-md px-2.5 py-1 capitalize transition",
                        apptFilter === tab
                          ? "bg-white text-blue-700 shadow-2xs"
                          : "text-slate-600 hover:text-slate-900"
                      )}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
              </div>

              {filteredAppointments.length === 0 ? (
                <div className="p-10 text-center">
                  <Stethoscope className="mx-auto h-8 w-8 text-slate-300" />
                  <p className="mt-2 text-sm font-semibold text-slate-800">
                    No {apptFilter === "all" ? "" : apptFilter} appointments found
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    New bookings for {doctor.fullName} will appear here immediately.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {filteredAppointments.map((appt) => {
                    const branch = appt.branchId ? branchMap.get(appt.branchId) : null;
                    return (
                      <div
                        key={appt.id}
                        className="flex flex-col gap-3 px-5 py-3.5 transition hover:bg-slate-50/70 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {appt.tokenNumber && (
                              <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                                #{appt.tokenNumber}
                              </span>
                            )}
                            <span className="text-xs font-bold text-slate-900">
                              {appt.patientName || "Patient"}
                            </span>
                            {appt.patientUhid && (
                              <span className="text-[10px] font-medium text-slate-400 tabular-nums">
                                {appt.patientUhid}
                              </span>
                            )}
                            <span
                              className={cn(
                                "rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize",
                                STATUS_BADGE[appt.status] ||
                                  "border-slate-200 bg-slate-50 text-slate-600"
                              )}
                            >
                              {appt.status.replace(/_/g, " ")}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                            <span className="inline-flex items-center gap-1 font-medium text-slate-700 tabular-nums">
                              <Calendar className="h-3 w-3 text-slate-400" />
                              {appt.appointmentDate} · {appt.timeSlot}
                            </span>
                            {(branch?.name || appt.branchName) && (
                              <span className="inline-flex items-center gap-1">
                                <Building2 className="h-3 w-3 text-slate-400" />
                                {branch?.name || appt.branchName}
                              </span>
                            )}
                            {appt.chiefComplaints && (
                              <span className="max-w-xs truncate text-slate-500">
                                {appt.chiefComplaints}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <Link
                            href={`/copilot?patientId=${appt.patientId}&appointmentId=${appt.id}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                          >
                            <Sparkles className="h-3 w-3" />
                            Copilot
                          </Link>
                          <Link
                            href={`/patients/${appt.patientId}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Profile
                            <ExternalLink className="h-3 w-3" />
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: AVAILABILITY & TIME SLOTS */}
      {activeTab === "availability" && (
        <DoctorAvailabilityWorkspace
          doctorId={doctor.id}
          branches={branches}
          defaultBranchId={defaultBranchId}
          canManage={canManageSchedule}
          initialMatrix={todayMatrix}
          onDataMutated={handleAvailabilityMutated}
          onMatrixLoaded={handleAvailabilityMatrixLoaded}
        />
      )}

      {/* TAB 3: WEEKLY SCHEDULE & SLOT SETUP */}
      {activeTab === "schedule" && (
        <DoctorWeeklyScheduleEditor
          doctorId={doctor.id}
          schedules={schedules}
          branches={branches}
          defaultBranchId={defaultBranchId}
          canManage={canManageSchedule}
          onSchedulesChanged={() => loadDoctor(true)}
        />
      )}

      {/* TAB 4: EDIT PERSONAL DETAILS, BRANCH ASSIGNMENTS & HERMES AGENT */}
      {activeTab === "profile" && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Personal & Clinical Details Form */}
          <form
            onSubmit={handleSaveProfile}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4 lg:col-span-7"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Pencil className="h-4 w-4 text-blue-600" />
                  Personal &amp; Clinical Details
                </h2>
                <p className="text-[11px] text-slate-500">
                  Central doctor record used by Appointment Booking, OPD, Printouts &amp;
                  Hermes Agent.
                </p>
              </div>
              {!canManageSchedule && (
                <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                  Read-only
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  disabled={!canManageSchedule}
                  value={editFullName}
                  onChange={(e) => setEditFullName(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Role / Designation
                </label>
                <input
                  type="text"
                  disabled={!canManageSchedule}
                  value={editRoleTitle}
                  onChange={(e) => setEditRoleTitle(e.target.value)}
                  placeholder="e.g., Senior Consultant"
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Specialty / Department *
                </label>
                <input
                  type="text"
                  required
                  disabled={!canManageSchedule}
                  value={editSpecialty}
                  onChange={(e) => setEditSpecialty(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Contact Phone (E.164 / 10-digit)
                </label>
                <input
                  type="text"
                  disabled={!canManageSchedule}
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  placeholder="+919876543210"
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Consultation Fee (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  step="50"
                  disabled={!canManageSchedule}
                  value={editFee}
                  onChange={(e) => setEditFee(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 tabular-nums focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Min Advance Notice (Hours)
                </label>
                <input
                  type="number"
                  min={0}
                  max={720}
                  disabled={!canManageSchedule}
                  value={editMinNotice}
                  onChange={(e) => setEditMinNotice(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 tabular-nums focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Primary Clinic Branch
                </label>
                <select
                  disabled={!canManageSchedule}
                  value={editPrimaryBranchId}
                  onChange={(e) => setEditPrimaryBranchId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
                >
                  <option value="">None / Multi-Branch</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Toggles */}
            <div className="flex flex-wrap items-center gap-5 pt-1">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  disabled={!canManageSchedule}
                  checked={editIsActive}
                  onChange={(e) => setEditIsActive(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                />
                Active Practitioner (visible in Booking)
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  disabled={!canManageSchedule}
                  checked={editIsVisiting}
                  onChange={(e) => setEditIsVisiting(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                />
                Visiting Consultant
              </label>
            </div>

            {/* Covered / Blocked Appointment Types */}
            {appointmentTypes.length > 0 && (
              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                <p className="text-[11px] font-bold text-slate-700">
                  Appointment Type Exclusions (Block specific types for this doctor)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {appointmentTypes.map((at) => {
                    const isBlocked = editBlockedCodes.includes(at.code);
                    return (
                      <button
                        key={at.id}
                        type="button"
                        disabled={!canManageSchedule}
                        onClick={() =>
                          setEditBlockedCodes((prev) =>
                            prev.includes(at.code)
                              ? prev.filter((c) => c !== at.code)
                              : [...prev, at.code]
                          )
                        }
                        className={cn(
                          "rounded-md border px-2 py-0.5 text-[10px] font-semibold transition",
                          isBlocked
                            ? "border-rose-300 bg-rose-100 text-rose-800 line-through"
                            : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                        )}
                      >
                        {at.name}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[10px] text-slate-500">
                  Click any appointment type to toggle exclusion (strikethrough = excluded).
                </p>
              </div>
            )}

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Clinical / Scheduling Notes
              </label>
              <textarea
                rows={3}
                disabled={!canManageSchedule}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                placeholder="e.g., Available for specialty consults on Tue/Thu only..."
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
              />
            </div>

            {canManageSchedule && (
              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingProfile ? "Saving..." : "Save Doctor Details"}
                </button>
              </div>
            )}
          </form>

          {/* RIGHT COLUMN: Branch Assignments + Hermes WhatsApp Agent */}
          <div className="space-y-5 lg:col-span-5">
            {/* Branch Assignments */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3.5">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Building2 className="h-4 w-4 text-blue-600" />
                  Branch Assignments
                </h2>
                <p className="text-[11px] text-slate-500">
                  Controls which clinic centres list this doctor during appointment booking.
                </p>
              </div>

              <div className="space-y-2">
                {doctor.branchAssignments.length === 0 ? (
                  <p className="text-xs text-slate-500">No branches assigned yet.</p>
                ) : (
                  doctor.branchAssignments.map((assign) => {
                    const br = branchMap.get(assign.branchId);
                    return (
                      <div
                        key={assign.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
                      >
                        <div>
                          <p className="font-bold text-slate-900">
                            {br ? `${br.code} — ${br.name}` : "Branch"}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Mode:{" "}
                            <strong className="text-slate-700">
                              {assign.assignmentMode.replace(/_/g, " ")}
                            </strong>
                            {assign.minNoticeHours > 0
                              ? ` · ${assign.minNoticeHours}h min notice`
                              : ""}
                          </p>
                        </div>
                        {isAdmin && (
                          <button
                            type="button"
                            disabled={savingAssign}
                            onClick={() => handleRemoveBranchAssignment(assign.branchId)}
                            className="rounded-md border border-rose-200 bg-white p-1 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                            title="Remove branch assignment"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {isAdmin && branches.length > 0 && (
                <form
                  onSubmit={handleUpsertBranchAssignment}
                  className="space-y-2.5 border-t border-slate-100 pt-3"
                >
                  <p className="text-[11px] font-bold text-slate-700">
                    Add / Update Branch Assignment
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <select
                      value={newAssignBranchId}
                      onChange={(e) => setNewAssignBranchId(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                    >
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.code} — {b.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={newAssignMode}
                      onChange={(e) => setNewAssignMode(e.target.value as AssignmentMode)}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                    >
                      {ASSIGNMENT_MODES.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      max={720}
                      value={newAssignMinNotice}
                      onChange={(e) => setNewAssignMinNotice(Number(e.target.value))}
                      placeholder="Min notice (h)"
                      className="w-32 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800 tabular-nums"
                    />
                    <button
                      type="submit"
                      disabled={savingAssign || !newAssignBranchId}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {savingAssign ? "Saving..." : "Save Branch"}
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Hermes / WhatsApp Doctor Agent Settings */}
            <div className="rounded-xl border border-indigo-200 bg-white p-5 shadow-2xs space-y-3.5">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Sparkles className="h-4 w-4 text-indigo-600" />
                  Hermes WhatsApp Doctor Agent
                </h2>
                <p className="text-[11px] text-slate-500">
                  Allows {doctor.fullName} to check appointments, view slots, and block
                  time directly via WhatsApp.
                </p>
              </div>

              <form onSubmit={handleSaveAgentSettings} className="space-y-3">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    Doctor WhatsApp Number (digits, e.g. 919876543210)
                  </label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={editWhatsappPhone}
                    onChange={(e) => setEditWhatsappPhone(e.target.value)}
                    placeholder="919876543210"
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 tabular-nums focus:border-indigo-500 focus:outline-none disabled:bg-slate-50"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={editAgentEnabled}
                    onChange={(e) => setEditAgentEnabled(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                  />
                  Enable Hermes WhatsApp Agent for this doctor
                </label>

                {isAdmin && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={savingAgent}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {savingAgent ? "Saving..." : "Save Agent Settings"}
                    </button>
                    <button
                      type="button"
                      disabled={rotatingToken}
                      onClick={handleRotateAgentToken}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      {rotatingToken
                        ? "Generating..."
                        : doctor.hasAgentToken
                        ? "Rotate Token"
                        : "Generate Token"}
                    </button>
                  </div>
                )}
              </form>

              {generatedToken && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-1.5">
                  <p className="text-[11px] font-bold text-amber-900">
                    One-Time Agent Token (copy now):
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 truncate rounded bg-white px-2 py-1 text-[10px] font-mono text-slate-800 ring-1 ring-amber-200">
                      {generatedToken}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(generatedToken);
                        setCopiedToken(true);
                      }}
                      className="inline-flex items-center gap-1 rounded bg-amber-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-amber-700"
                    >
                      {copiedToken ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedToken ? "Copied" : "Copy"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
