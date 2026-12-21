"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Building2,
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  ExternalLink,
  IndianRupee,
  KeyRound,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Stethoscope,
  Trash2,
  Unlock,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { invalidateSwrCache, readSwrCache, writeSwrCache } from "@/lib/client-swr";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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

const TAB_IDS: DoctorTab[] = ["overview", "availability", "schedule", "profile"];

const TABS: Array<{
  id: DoctorTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "overview", label: "Overview", icon: UserCheck },
  { id: "availability", label: "Availability", icon: Clock },
  { id: "schedule", label: "Weekly Schedule", icon: CalendarClock },
  { id: "profile", label: "Settings & Access", icon: Pencil },
];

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

function isDoctorTab(value: string | null): value is DoctorTab {
  return value !== null && (TAB_IDS as string[]).includes(value);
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

function DoctorDetailSkeleton() {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <Skeleton className="h-8 w-56 rounded-lg" />
        <Skeleton className="h-8 w-64 rounded-lg" />
      </div>
      <Skeleton className="h-40 rounded-xl" />
      <Skeleton className="h-9 w-full rounded-lg" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Skeleton className="h-96 rounded-xl lg:col-span-5" />
        <Skeleton className="h-96 rounded-xl lg:col-span-7" />
      </div>
    </div>
  );
}

export default function DoctorDetailPage() {
  return (
    <Suspense fallback={<DoctorDetailSkeleton />}>
      <DoctorDetailContent />
    </Suspense>
  );
}

function DoctorDetailContent() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const doctorId = params?.id;
  const detailCacheKey = doctorId ? `doctor:detail:${doctorId}` : "";

  const [cachedDetail] = useState<DoctorDetailCachePayload | null>(() =>
    detailCacheKey ? readSwrCache<DoctorDetailCachePayload>(detailCacheKey, 3 * 60 * 1000) : null
  );

  const [activeTab, setActiveTab] = useState<DoctorTab>(() => {
    const tab = searchParams.get("tab");
    return isDoctorTab(tab) ? tab : "overview";
  });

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
  const [loadError, setLoadError] = useState<string | null>(null);

  // Profile edit form state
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

  // Branch assignment form state
  const [newAssignBranchId, setNewAssignBranchId] = useState("");
  const [newAssignMode, setNewAssignMode] = useState<AssignmentMode>("PRIMARY");
  const [newAssignMinNotice, setNewAssignMinNotice] = useState(0);
  const [newAssignAllowedCodes, setNewAssignAllowedCodes] = useState<string[]>([]);
  const [newAssignNotes, setNewAssignNotes] = useState("");
  const [savingAssign, setSavingAssign] = useState(false);

  // Hermes / WhatsApp agent form state
  const [editWhatsappPhone, setEditWhatsappPhone] = useState("");
  const [editAgentEnabled, setEditAgentEnabled] = useState(false);
  const [savingAgent, setSavingAgent] = useState(false);
  const [rotatingToken, setRotatingToken] = useState(false);
  const [generatedToken, setGeneratedToken] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);

  const canManageSchedule = role === "owner" || role === "admin" || role === "doctor";
  const isAdmin = role === "owner" || role === "admin";

  // Tab state is seeded from ?tab= on mount; switching tabs mirrors it back into the URL
  // via the native History API so deep links stay shareable without a server round-trip.
  const switchTab = useCallback(
    (tab: DoctorTab) => {
      setActiveTab(tab);
      if (!doctorId) return;
      const next = new URLSearchParams(searchParams.toString());
      next.set("tab", tab);
      window.history.replaceState(null, "", `/staff/doctors/${doctorId}?${next.toString()}`);
    },
    [doctorId, searchParams]
  );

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

    const assignments = doc.branchAssignments || [];
    const assignedIds = new Set(assignments.map((a) => a.branchId));
    const firstUnassigned = availBranches.find((b) => !assignedIds.has(b.id));
    const targetBranchId = firstUnassigned?.id || availBranches[0]?.id || "";
    const existing = assignments.find((a) => a.branchId === targetBranchId);
    setNewAssignBranchId(targetBranchId);
    setNewAssignMode(existing?.assignmentMode ?? "PRIMARY");
    setNewAssignMinNotice(existing?.minNoticeHours ?? 0);
    setNewAssignAllowedCodes(existing?.allowedAppointmentTypeCodes ?? []);
    setNewAssignNotes(existing?.notes ?? "");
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
      setLoadError(null);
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
        setLoadError(err instanceof Error ? err.message : "Failed to load doctor");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [doctorId, detailCacheKey, hydrateForms]
  );

  useEffect(() => {
    // Defer to a macrotask so the initial fetch never triggers a synchronous setState cascade
    const timer = window.setTimeout(() => {
      void loadDoctor(false);
    }, 0);
    return () => window.clearTimeout(timer);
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
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to update doctor profile");
      }
      broadcastDoctorUpdate();
      setDoctor(data.doctor);
      hydrateForms(data.doctor, branches);
      toast.success("Doctor profile saved and synced across Booking, CRM & Hermes Agent.");
      await loadDoctor(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save doctor profile");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleUpsertBranchAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doctorId || !newAssignBranchId) return;
    setSavingAssign(true);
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
          allowedAppointmentTypeCodes: newAssignAllowedCodes,
          notes: newAssignNotes.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to update branch assignment");
      }
      broadcastDoctorUpdate();
      toast.success("Branch assignment saved and synced across Booking & Hermes Agent.");
      await loadDoctor(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save branch assignment");
    } finally {
      setSavingAssign(false);
    }
  };

  const handleRemoveBranchAssignment = async (branchId: string) => {
    if (!doctorId) return;
    setSavingAssign(true);
    try {
      const res = await fetch(
        `/api/crm/doctors/assignments?doctorId=${doctorId}&branchId=${branchId}`,
        { method: "DELETE" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to remove branch assignment");
      }
      broadcastDoctorUpdate();
      toast.success("Branch assignment removed.");
      await loadDoctor(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove branch assignment");
    } finally {
      setSavingAssign(false);
    }
  };

  const handleSaveAgentSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doctorId) return;
    setSavingAgent(true);
    try {
      const res = await fetch(`/api/crm/doctors/${doctorId}/agent`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          whatsappPhone: editWhatsappPhone.trim() || null,
          agentEnabled: editAgentEnabled,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to save Hermes Agent settings");
      }
      broadcastDoctorUpdate();
      toast.success("Hermes WhatsApp Agent settings saved.");
      await loadDoctor(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update agent settings");
    } finally {
      setSavingAgent(false);
    }
  };

  const handleRotateAgentToken = async () => {
    if (!doctorId) return;
    setRotatingToken(true);
    try {
      const res = await fetch(`/api/crm/doctors/${doctorId}/agent`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to rotate agent token");
      }
      setGeneratedToken(data.agentToken);
      setCopiedToken(false);
      broadcastDoctorUpdate();
      toast.success("New Hermes Agent token generated. Copy it now — shown once.");
      await loadDoctor(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to generate token");
    } finally {
      setRotatingToken(false);
    }
  };

  const handleQuickUnblock = async (blockId: string) => {
    try {
      const res = await fetch(`/api/crm/schedules/blocks?id=${blockId}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to unblock time");
      }
      broadcastDoctorUpdate();
      toast.success("Block removed — slots reopened immediately across all channels.");
      await loadDoctor(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to unblock");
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

  const toggleBlockedCode = useCallback((code: string) => {
    setEditBlockedCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  }, []);

  const toggleCoveredCode = useCallback((code: string) => {
    setEditCoveredCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  }, []);

  const selectAssignBranch = useCallback(
    (branchId: string) => {
      setNewAssignBranchId(branchId);
      const existing = doctor?.branchAssignments?.find((a) => a.branchId === branchId);
      setNewAssignMode(existing?.assignmentMode ?? "PRIMARY");
      setNewAssignMinNotice(existing?.minNoticeHours ?? 0);
      setNewAssignAllowedCodes(existing?.allowedAppointmentTypeCodes ?? []);
      setNewAssignNotes(existing?.notes ?? "");
    },
    [doctor]
  );

  if (loading) {
    return <DoctorDetailSkeleton />;
  }

  if (!doctor) {
    return (
      <div className="space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link href="/staff">
            <ArrowLeft className="h-3.5 w-3.5" />
            All Doctors
          </Link>
        </Button>
        <Card className="flex flex-col items-center justify-center gap-3 p-10 text-center">
          <AlertCircle className="h-8 w-8 text-rose-500" />
          <p className="text-sm font-semibold text-slate-900">
            {loadError || "Doctor profile not found"}
          </p>
          <p className="max-w-md text-xs text-slate-500">
            The practitioner may have been removed, or you may not have access to this clinic branch.
          </p>
          <Button type="button" size="sm" onClick={() => void loadDoctor(false)}>
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </Button>
        </Card>
      </div>
    );
  }

  const feeNum = Number(doctor.consultationFee || 0);
  const activeShiftsCount = schedules.filter((s) => s.isActive).length;
  return (
    <div className="space-y-4">
      {/* Top navigation + primary actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button asChild variant="outline" size="sm">
            <Link href="/staff">
              <ArrowLeft className="h-3.5 w-3.5" />
              All Doctors
            </Link>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void loadDoctor(true)}
            disabled={refreshing}
            title="Sync latest changes from Booking & Hermes Agent"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
            Sync
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href="/opd">
              <ClipboardList className="h-3.5 w-3.5 text-emerald-600" />
              OPD Queue
            </Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/appointments">
              <Calendar className="h-3.5 w-3.5" />
              Book Appointment
            </Link>
          </Button>
        </div>
      </div>

      {/* Identity + live KPIs */}
      <Card className="p-5">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-lg font-bold text-white shadow-sm">
              {getInitials(doctor.fullName)}
            </div>
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-slate-900">
                  {doctor.fullName}
                </h1>
                <Badge variant={doctor.isActive ? "success" : "secondary"}>
                  <CheckCircle2 className="h-3 w-3" />
                  {doctor.isActive ? "Active" : "Inactive"}
                </Badge>
                {doctor.isVisitingConsultant && <Badge variant="warning">Visiting Consultant</Badge>}
                {doctor.agentEnabled && (
                  <Badge variant="billing">
                    <Sparkles className="h-3 w-3" />
                    Hermes Agent
                  </Badge>
                )}
              </div>

              <p className="text-xs font-semibold text-blue-700">
                {doctor.roleTitle || "Consultant"}
              </p>
              <p className="max-w-2xl text-xs leading-relaxed text-slate-600">{doctor.specialty}</p>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <IndianRupee className="h-3.5 w-3.5 text-slate-400" />
                  <strong className="text-slate-900">₹{feeNum.toLocaleString("en-IN")}</strong>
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
                    +{doctor.whatsappPhone}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Clock className="h-3.5 w-3.5 text-slate-400" />
                  Min notice{" "}
                  <strong className="text-slate-900">{doctor.minAdvanceNoticeHours}h</strong>
                </span>
              </div>
            </div>
          </div>

          <div className="grid shrink-0 grid-cols-2 gap-2.5 sm:grid-cols-4 lg:w-88">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-center">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Today
              </p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">{todayCount}</p>
            </div>
            <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-2.5 text-center">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-blue-700">
                Upcoming
              </p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-blue-700">
                {upcomingCount}
              </p>
            </div>
            <button
              type="button"
              onClick={() => switchTab("availability")}
              className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-2.5 text-center transition hover:bg-emerald-100/70"
            >
              <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
                Open Today
              </p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-emerald-700">
                {todayMatrix?.summary.available ?? 0}
              </p>
            </button>
            <button
              type="button"
              onClick={() => switchTab("schedule")}
              className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-2.5 text-center transition hover:bg-indigo-100/70"
            >
              <p className="text-[10px] font-semibold uppercase tracking-wider text-indigo-700">
                Shifts
              </p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-indigo-700">
                {activeShiftsCount}
              </p>
            </button>
          </div>
        </div>
      </Card>

      {/* Section tabs */}
      <div className="flex flex-wrap items-end justify-between gap-2 border-b border-slate-200">
        <div
          className="flex flex-wrap items-center gap-1"
          role="tablist"
          aria-label="Doctor sections"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => switchTab(tab.id)}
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

        {activeTab === "availability" && (
          <Link
            href={`/staff/doctors/${doctorId}/availability`}
            className="inline-flex items-center gap-1 pb-1.5 text-[11px] font-semibold text-emerald-700 hover:underline"
          >
            Open full-page availability
            <ExternalLink className="h-3 w-3" />
          </Link>
        )}
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === "overview" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            {/* Today's slots */}
            <Card className="p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <Clock className="h-4 w-4 text-emerald-600" />
                    Today&apos;s Slots
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    {todayMatrix
                      ? `${todayMatrix.summary.available} available · ${todayMatrix.summary.booked} booked · ${todayMatrix.summary.blocked} blocked`
                      : "Live slot snapshot"}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="tonal"
                  size="xs"
                  onClick={() => switchTab("availability")}
                >
                  Manage / Block
                </Button>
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
                      onClick={() => switchTab("schedule")}
                      className="mt-2.5 text-[11px] font-semibold text-blue-600 hover:underline"
                    >
                      Configure weekly shifts →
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
                            onClick={() => switchTab("availability")}
                            className="inline-flex items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50/70 px-2 py-1.5 text-[11px] font-semibold tabular-nums text-emerald-800 transition hover:bg-emerald-100"
                          >
                            {slot.timeSlot}
                          </button>
                        );
                      }
                      if (slot.status === "BOOKED") {
                        return (
                          <div
                            key={slot.timeSlot}
                            className="inline-flex flex-col items-center justify-center rounded-lg border border-blue-200 bg-blue-50/70 px-2 py-1 text-center text-[10px] font-semibold tabular-nums text-blue-800"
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
                            onClick={() => switchTab("availability")}
                            className="inline-flex flex-col items-center justify-center rounded-lg border border-rose-200 bg-rose-50/70 px-2 py-1 text-center text-[10px] font-semibold tabular-nums text-rose-700 hover:bg-rose-100"
                          >
                            <span className="line-through">{slot.timeSlot}</span>
                            <span className="text-[9px] font-normal">Blocked</span>
                          </button>
                        );
                      }
                      return (
                        <div
                          key={slot.timeSlot}
                          className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] tabular-nums text-slate-400"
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
                    onClick={() => switchTab("availability")}
                    className="mt-3 w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    View all {todayMatrix.slots.length} slots &amp; block options →
                  </button>
                )}
              </div>
            </Card>

            {/* Weekly schedule snapshot */}
            <Card className="p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <CalendarClock className="h-4 w-4 text-blue-600" />
                    Weekly Schedule
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    {schedules.length === 0
                      ? "Uses clinic branch defaults"
                      : `${activeShiftsCount} active of ${schedules.length} shifts`}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="tonal"
                  size="xs"
                  onClick={() => switchTab("schedule")}
                >
                  Edit Hours
                </Button>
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
                          <span className="font-medium tabular-nums text-slate-700">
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
            </Card>

            {/* Upcoming blocked slots with quick unblock */}
            {blocks.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-800">
                    <Ban className="h-3.5 w-3.5" />
                    Blocked Slots ({blocks.length})
                  </h2>
                  <button
                    type="button"
                    onClick={() => switchTab("availability")}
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
                        <p className="font-semibold tabular-nums text-slate-800">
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
                          <p className="mt-0.5 truncate text-[11px] text-slate-500">{b.reason}</p>
                        )}
                      </div>
                      {canManageSchedule && (
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => void handleQuickUnblock(b.id)}
                          className="shrink-0 text-emerald-700"
                        >
                          <Unlock className="h-2.5 w-2.5" />
                          Unblock
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Booked slots & appointments */}
          <div className="lg:col-span-7">
            <Card className="overflow-hidden">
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
                              <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white">
                                #{appt.tokenNumber}
                              </span>
                            )}
                            <span className="text-xs font-bold text-slate-900">
                              {appt.patientName || "Patient"}
                            </span>
                            {appt.patientUhid && (
                              <span className="text-[10px] font-medium tabular-nums text-slate-400">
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
                            <span className="inline-flex items-center gap-1 font-medium tabular-nums text-slate-700">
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
                          <Button asChild variant="tonal" size="xs">
                            <Link href={`/copilot?patientId=${appt.patientId}&appointmentId=${appt.id}`}>
                              <Sparkles className="h-3 w-3" />
                              Copilot
                            </Link>
                          </Button>
                          <Button asChild variant="outline" size="xs">
                            <Link href={`/patients/${appt.patientId}`}>
                              Profile
                              <ExternalLink className="h-3 w-3" />
                            </Link>
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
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
          onSchedulesChanged={() => void loadDoctor(true)}
        />
      )}

      {/* TAB 4: SETTINGS & ACCESS */}
      {activeTab === "profile" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Personal & clinical details */}
          <form onSubmit={handleSaveProfile} className="lg:col-span-7">
            <Card className="space-y-4 p-5">
              <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <Pencil className="h-4 w-4 text-blue-600" />
                    Personal &amp; Clinical Details
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Single source of truth for Booking, OPD, printouts &amp; Hermes Agent.
                  </p>
                </div>
                {!canManageSchedule && <Badge variant="secondary">Read-only</Badge>}
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="doc-full-name">Full Name *</Label>
                  <Input
                    id="doc-full-name"
                    required
                    disabled={!canManageSchedule}
                    value={editFullName}
                    onChange={(e) => setEditFullName(e.target.value)}
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="doc-role-title">Role / Designation</Label>
                  <Input
                    id="doc-role-title"
                    disabled={!canManageSchedule}
                    value={editRoleTitle}
                    onChange={(e) => setEditRoleTitle(e.target.value)}
                    placeholder="e.g., Senior Consultant"
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="doc-specialty">Specialty / Qualification *</Label>
                  <Input
                    id="doc-specialty"
                    required
                    disabled={!canManageSchedule}
                    value={editSpecialty}
                    onChange={(e) => setEditSpecialty(e.target.value)}
                    placeholder="e.g., MD (General Medicine)"
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="doc-phone">Contact Phone (E.164)</Label>
                  <Input
                    id="doc-phone"
                    disabled={!canManageSchedule}
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    placeholder="+919876543210"
                    className="h-9 font-mono text-xs tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="doc-fee">Consultation Fee (₹)</Label>
                  <Input
                    id="doc-fee"
                    type="number"
                    min={0}
                    step="1"
                    disabled={!canManageSchedule}
                    value={editFee}
                    onChange={(e) => setEditFee(e.target.value)}
                    className="h-9 text-xs tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="doc-min-notice">Min Advance Notice (hours)</Label>
                  <Input
                    id="doc-min-notice"
                    type="number"
                    min={0}
                    max={720}
                    disabled={!canManageSchedule}
                    value={editMinNotice}
                    onChange={(e) => setEditMinNotice(Number(e.target.value))}
                    className="h-9 text-xs tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="doc-primary-branch">Primary Clinic Branch</Label>
                  <Select
                    value={editPrimaryBranchId || "none"}
                    onValueChange={(value) =>
                      setEditPrimaryBranchId(value === "none" ? "" : value)
                    }
                    disabled={!canManageSchedule}
                  >
                    <SelectTrigger id="doc-primary-branch" className="h-9 text-xs">
                      <SelectValue placeholder="None / Multi-Branch" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">None / Multi-Branch</SelectItem>
                      {branches.map((b) => (
                        <SelectItem key={b.id} value={b.id}>
                          {b.code} — {b.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-5 border-t border-slate-100 pt-3.5">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    disabled={!canManageSchedule}
                    checked={editIsActive}
                    onChange={(e) => setEditIsActive(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                  />
                  Active practitioner (visible in Booking)
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    disabled={!canManageSchedule}
                    checked={editIsVisiting}
                    onChange={(e) => setEditIsVisiting(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                  />
                  Visiting consultant
                </label>
              </div>

              {appointmentTypes.length > 0 && (
                <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                  <div className="space-y-1">
                    <p className="text-[11px] font-bold text-slate-700">
                      Excluded appointment types
                    </p>
                    <p className="text-[10px] text-slate-500">
                      Never offered to this doctor, even when a branch allows the type.
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {appointmentTypes.map((at) => {
                        const isBlocked = editBlockedCodes.includes(at.code);
                        return (
                          <button
                            key={at.id}
                            type="button"
                            disabled={!canManageSchedule}
                            onClick={() => toggleBlockedCode(at.code)}
                            className={cn(
                              "rounded-md border px-2 py-0.5 text-[10px] font-semibold transition disabled:cursor-not-allowed",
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
                  </div>

                  <div className="space-y-1 border-t border-slate-200 pt-3">
                    <p className="text-[11px] font-bold text-slate-700">
                      Covered appointment types
                    </p>
                    <p className="text-[10px] text-slate-500">
                      Leave empty to cover every type except exclusions.
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {appointmentTypes.map((at) => {
                        const isCovered = editCoveredCodes.includes(at.code);
                        return (
                          <button
                            key={at.id}
                            type="button"
                            disabled={!canManageSchedule}
                            onClick={() => toggleCoveredCode(at.code)}
                            className={cn(
                              "rounded-md border px-2 py-0.5 text-[10px] font-semibold transition disabled:cursor-not-allowed",
                              isCovered
                                ? "border-emerald-300 bg-emerald-100 text-emerald-800"
                                : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                            )}
                          >
                            {at.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="doc-notes">Internal Notes</Label>
                <Textarea
                  id="doc-notes"
                  disabled={!canManageSchedule}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Internal notes for reception & scheduling team"
                  className="min-h-20 text-xs"
                />
              </div>

              {canManageSchedule && (
                <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => hydrateForms(doctor, branches)}
                    disabled={savingProfile}
                  >
                    Reset
                  </Button>
                  <Button type="submit" size="sm" disabled={savingProfile}>
                    <Save className="h-3.5 w-3.5" />
                    {savingProfile ? "Saving..." : "Save profile"}
                  </Button>
                </div>
              )}
            </Card>
          </form>

          <div className="space-y-4 lg:col-span-5">
            {/* Branch assignments */}
            <Card className="space-y-3.5 p-5">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Building2 className="h-4 w-4 text-blue-600" />
                  Branch Assignments
                </h2>
                <p className="text-[11px] text-slate-500">
                  Controls which centres list this doctor during appointment booking.
                </p>
              </div>

              <div className="space-y-2">
                {doctor.branchAssignments.length === 0 ? (
                  <p className="text-xs text-slate-500">No branches assigned yet.</p>
                ) : (
                  doctor.branchAssignments.map((assign) => {
                    const br = branchMap.get(assign.branchId);
                    const unavailable = assign.assignmentMode === "UNAVAILABLE" || !assign.isActive;
                    return (
                      <div
                        key={assign.id}
                        className={cn(
                          "rounded-lg border px-3 py-2 text-xs",
                          unavailable
                            ? "border-rose-200 bg-rose-50/60"
                            : "border-slate-200 bg-slate-50/70"
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900">
                              {br ? `${br.code} — ${br.name}` : "Branch"}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              <strong className="text-slate-700">
                                {assign.assignmentMode.replace(/_/g, " ")}
                              </strong>
                              {assign.minNoticeHours > 0
                                ? ` · ${assign.minNoticeHours}h min notice`
                                : ""}
                              {assign.allowedAppointmentTypeCodes.length > 0
                                ? ` · ${assign.allowedAppointmentTypeCodes.length} type${
                                    assign.allowedAppointmentTypeCodes.length === 1 ? "" : "s"
                                  }`
                                : ""}
                            </p>
                            {assign.notes && (
                              <p className="mt-0.5 text-[11px] text-slate-500">{assign.notes}</p>
                            )}
                          </div>
                          {isAdmin && (
                            <Button
                              type="button"
                              variant="outline"
                              size="icon-sm"
                              disabled={savingAssign}
                              onClick={() => void handleRemoveBranchAssignment(assign.branchId)}
                              title="Remove branch assignment"
                              className="shrink-0 text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {isAdmin && branches.length > 0 && newAssignBranchId && (
                <form
                  onSubmit={handleUpsertBranchAssignment}
                  className="space-y-2.5 border-t border-slate-100 pt-3"
                >
                  <p className="text-[11px] font-bold text-slate-700">
                    Add / update branch assignment
                  </p>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Select value={newAssignBranchId} onValueChange={selectAssignBranch}>
                      <SelectTrigger className="h-9 text-xs">
                        <SelectValue placeholder="Select branch" />
                      </SelectTrigger>
                      <SelectContent>
                        {branches.map((b) => (
                          <SelectItem key={b.id} value={b.id}>
                            {b.code} — {b.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    <Select
                      value={newAssignMode}
                      onValueChange={(value) => setNewAssignMode(value as AssignmentMode)}
                    >
                      <SelectTrigger className="h-9 text-xs">
                        <SelectValue placeholder="Assignment mode" />
                      </SelectTrigger>
                      <SelectContent>
                        {ASSIGNMENT_MODES.map((m) => (
                          <SelectItem key={m.value} value={m.value}>
                            {m.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="assign-min-notice" className="text-[11px]">
                        Min notice (hours)
                      </Label>
                      <Input
                        id="assign-min-notice"
                        type="number"
                        min={0}
                        max={720}
                        value={newAssignMinNotice}
                        onChange={(e) => setNewAssignMinNotice(Number(e.target.value))}
                        className="h-9 text-xs tabular-nums"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="assign-notes" className="text-[11px]">
                        Notes
                      </Label>
                      <Input
                        id="assign-notes"
                        value={newAssignNotes}
                        onChange={(e) => setNewAssignNotes(e.target.value)}
                        placeholder="e.g., OPD only on Tue/Thu"
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>

                  {appointmentTypes.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-[11px] font-semibold text-slate-600">
                        Allowed appointment types at this branch
                      </p>
                      <p className="text-[10px] text-slate-500">
                        Leave empty to allow every type this doctor covers.
                      </p>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {appointmentTypes.map((at) => {
                          const isAllowed = newAssignAllowedCodes.includes(at.code);
                          return (
                            <button
                              key={at.id}
                              type="button"
                              onClick={() =>
                                setNewAssignAllowedCodes((prev) =>
                                  prev.includes(at.code)
                                    ? prev.filter((c) => c !== at.code)
                                    : [...prev, at.code]
                                )
                              }
                              className={cn(
                                "rounded-md border px-2 py-0.5 text-[10px] font-semibold transition",
                                isAllowed
                                  ? "border-blue-300 bg-blue-100 text-blue-800"
                                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                              )}
                            >
                              {at.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <Button
                    type="submit"
                    size="sm"
                    variant="elevated"
                    disabled={savingAssign}
                    className="w-full"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {savingAssign ? "Saving..." : "Save branch assignment"}
                  </Button>
                </form>
              )}
            </Card>

            {/* Hermes WhatsApp Agent */}
            <Card className="space-y-3.5 p-5">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Sparkles className="h-4 w-4 text-indigo-600" />
                  Hermes WhatsApp Agent
                </h2>
                <p className="text-[11px] text-slate-500">
                  Lets {doctor.fullName} check appointments, view slots and block time over
                  WhatsApp.
                </p>
              </div>

              <form onSubmit={handleSaveAgentSettings} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="agent-whatsapp-phone">
                    WhatsApp number (digits only, e.g. 919876543210)
                  </Label>
                  <Input
                    id="agent-whatsapp-phone"
                    value={editWhatsappPhone}
                    onChange={(e) => setEditWhatsappPhone(e.target.value)}
                    placeholder="919876543210"
                    disabled={!isAdmin}
                    className="h-9 font-mono text-xs tabular-nums"
                  />
                </div>

                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={editAgentEnabled}
                    onChange={(e) => setEditAgentEnabled(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                  />
                  Enable Hermes WhatsApp Agent
                </label>

                {isAdmin && (
                  <Button
                    type="submit"
                    size="sm"
                    variant="billing"
                    disabled={savingAgent}
                    className="w-full"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingAgent ? "Saving..." : "Save agent settings"}
                  </Button>
                )}
              </form>

              <div className="space-y-2.5 rounded-lg border border-slate-200 bg-white p-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-900">Bearer token</p>
                    <p className="text-[11px] text-slate-500">
                      {doctor.hasAgentToken
                        ? `Active token created${
                            doctor.agentTokenCreatedAt
                              ? ` on ${new Date(doctor.agentTokenCreatedAt).toLocaleDateString()}`
                              : ""
                          }.`
                        : "No token generated yet."}
                    </p>
                  </div>
                  {isAdmin && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={rotatingToken}
                      onClick={() => void handleRotateAgentToken()}
                      className="shrink-0"
                    >
                      <KeyRound className="h-3.5 w-3.5 text-blue-600" />
                      {rotatingToken
                        ? "Generating..."
                        : doctor.hasAgentToken
                          ? "Rotate token"
                          : "Generate token"}
                    </Button>
                  )}
                </div>

                {generatedToken && (
                  <div className="space-y-2 rounded-md border border-amber-200 bg-amber-50 p-2.5">
                    <p className="text-[11px] font-semibold text-amber-900">
                      Copy now — shown once. Any prior token has been invalidated.
                    </p>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 select-all break-all rounded border border-amber-200 bg-white p-1.5 font-mono text-[11px] text-slate-900">
                        {generatedToken}
                      </code>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          void navigator.clipboard.writeText(generatedToken);
                          setCopiedToken(true);
                        }}
                        className="shrink-0"
                      >
                        {copiedToken ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedToken ? "Copied" : "Copy"}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </Card>

            <p className="text-[11px] text-slate-500">
              Need the clinic-wide practitioner matrix?{" "}
              <Link
                href="/settings/practitioners"
                className="font-semibold text-blue-600 hover:underline"
              >
                Open Settings → Practitioners
              </Link>
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

