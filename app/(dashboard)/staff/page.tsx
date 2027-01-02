"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Stethoscope,
  Users,
  Search,
  CalendarClock,
  Building2,
  Phone,
  ChevronRight,
  Sparkles,
  ShieldCheck,
  Clock,
  UserPlus,
  RefreshCw,
  SlidersHorizontal,
  Mail,
  CheckCircle2,
  AlertCircle,
  Lock,
  Unlock,
  X,
  Eye,
  EyeOff,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useActiveBranch } from "@/hooks/useActiveBranch";
import { usePageState } from "@/hooks/usePageState";
import { readSwrCache, writeSwrCache, invalidateSwrCache } from "@/lib/client-swr";
import {
  STAFF_CONTROL_CATALOG,
  STAFF_PAGE_CATALOG,
  STAFF_ROLE_CATALOG,
  getDefaultAccessForRole,
} from "@/lib/staff-access";
import type { StaffOperationalControls } from "@/db/schema/staff";

interface BranchAssignment {
  id: string;
  branchId: string;
  assignmentMode: "PRIMARY" | "SCHEDULED_VISITS" | "ON_CALL" | "UNAVAILABLE";
  consultationFeeOverride: string | null;
  isActive: boolean;
}

interface DoctorRow {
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
  isActive: boolean;
  agentEnabled: boolean;
  whatsappPhone: string | null;
  branchAssignments: BranchAssignment[];
}

interface BranchRow {
  id: string;
  name: string;
  code: string;
  city: string | null;
  isPrimary: boolean;
}

interface AppointmentSummary {
  id: string;
  doctorId: string;
  status: string;
  appointmentDate: string;
}

interface StaffMember {
  memberId: string;
  userId: string;
  name: string;
  email: string;
  emailVerified: boolean;
  role: string;
  joinedAt: string;
  isCurrentUser: boolean;
  employeeCode: string | null;
  designation: string | null;
  department: string | null;
  phone: string | null;
  isActive: boolean;
  loginEnabled: boolean;
  dataScopeMode: "ALL_BRANCHES" | "ASSIGNED_BRANCHES";
  allowedPagesCount: number;
  allowedBranchIds: string[];
  allowedBranchNames: string[];
  linkedDoctor: {
    id: string;
    fullName: string;
    specialty: string;
    isActive: boolean;
  } | null;
}

interface PendingInvitation {
  id: string;
  email: string;
  role: string | null;
  status: string;
  expiresAt: string;
}

const ROLE_STYLES: Record<string, string> = {
  owner: "bg-indigo-50 text-indigo-700 border-indigo-200",
  admin: "bg-sky-50 text-sky-700 border-sky-200",
  branch_incharge: "bg-violet-50 text-violet-700 border-violet-200",
  doctor: "bg-emerald-50 text-emerald-700 border-emerald-200",
  receptionist: "bg-amber-50 text-amber-700 border-amber-200",
};

const ASSIGNMENT_BADGE: Record<string, string> = {
  PRIMARY: "bg-emerald-50 text-emerald-700 border-emerald-200",
  SCHEDULED_VISITS: "bg-blue-50 text-blue-700 border-blue-200",
  ON_CALL: "bg-violet-50 text-violet-700 border-violet-200",
  UNAVAILABLE: "bg-slate-100 text-slate-500 border-slate-200",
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

type AssignableRole = "admin" | "branch_incharge" | "doctor" | "receptionist";

function createEmptyStaffDraft() {
  const defaults = getDefaultAccessForRole("receptionist");
  return {
    fullName: "",
    employeeCode: "",
    designation: "",
    department: "",
    phone: "",
    gender: "",
    joiningDate: "",
    role: "receptionist" as AssignableRole,
    dataScopeMode: "ALL_BRANCHES" as "ALL_BRANCHES" | "ASSIGNED_BRANCHES",
    allowedBranchIds: [] as string[],
    allowedPages: defaults.allowedPages as string[],
    controls: defaults.controls as StaffOperationalControls,
    loginId: "",
    password: "",
    confirmPassword: "",
    loginEnabled: true,
    createDoctorProfile: false,
    doctorSpecialty: "",
  };
}

function StaffAndDoctorsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { activeBranchId } = useActiveBranch();
  const tabParam = searchParams.get("tab");

  const [activeTab, setActiveTab] = usePageState<"doctors" | "staff">("staff:tab", "doctors");
  const [searchQuery, setSearchQuery] = usePageState("staff:search", "", { memoryOnly: true });
  const [showInactiveDoctors, setShowInactiveDoctors] = usePageState("staff:showInactive", false);

  // A link that names a tab wins over the remembered one
  useEffect(() => {
    if (tabParam === "staff" || tabParam === "doctors") setActiveTab(tabParam);
  }, [tabParam, setActiveTab]);

  const [doctors, setDoctors] = useState<DoctorRow[]>([]);
  const [branches, setBranches] = useState<BranchRow[]>([]);
  const [todayAppointments, setTodayAppointments] = useState<AppointmentSummary[]>([]);
  const [staffMembers, setStaffMembers] = useState<StaffMember[]>([]);
  const [invitations, setInvitations] = useState<PendingInvitation[]>([]);
  const [currentRole, setCurrentRole] = useState<string>("");
  const [canReadTeam, setCanReadTeam] = useState(false);
  const [canManageTeam, setCanManageTeam] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // New Staff Modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showNewConfirmPwd, setShowNewConfirmPwd] = useState(false);
  const [wizardStep, setWizardStep] = useState<0 | 1 | 2>(0);
  const [newStaff, setNewStaff] = useState(createEmptyStaffDraft);

  const loadData = useCallback(async () => {
    const today = getLocalTodayIso();
    const branchKey = activeBranchId || "all";
    const branchQs = activeBranchId ? `&branchId=${encodeURIComponent(activeBranchId)}` : "";
    const cacheKey = `staff:directory:${branchKey}:${today}`;

    const cached = readSwrCache<{
      doctors: DoctorRow[];
      currentRole: string;
      branches: BranchRow[];
      todayAppointments: AppointmentSummary[];
      staffMembers: StaffMember[];
      invitations: PendingInvitation[];
      canReadTeam?: boolean;
      canManageTeam?: boolean;
    }>(cacheKey, 5 * 60 * 1000);

    if (cached) {
      setDoctors(cached.doctors);
      setCurrentRole(cached.currentRole);
      setBranches(cached.branches);
      setTodayAppointments(cached.todayAppointments);
      setStaffMembers(cached.staffMembers);
      setInvitations(cached.invitations);
      setCanReadTeam(Boolean(cached.canReadTeam));
      setCanManageTeam(Boolean(cached.canManageTeam));
      setLoading(false);
    } else {
      setLoading(true);
    }

    setError(null);
    try {
      const [docRes, branchRes, apptRes, staffRes] = await Promise.all([
        fetch("/api/crm/doctors?includeAssignments=true"),
        fetch("/api/crm/branches"),
        fetch(`/api/crm/appointments?date=${today}&limit=200${branchQs}`),
        fetch("/api/crm/staff"),
      ]);

      if (!docRes.ok) {
        const errBody = await docRes.json().catch(() => ({}));
        throw new Error(errBody.error || "Failed to load doctors");
      }

      const docData = await docRes.json();
      const nextDoctors = docData.doctors || [];
      const nextRole = docData.role || "";
      setDoctors(nextDoctors);
      setCurrentRole(nextRole);

      let nextBranches: BranchRow[] = [];
      if (branchRes.ok) {
        const branchData = await branchRes.json();
        nextBranches = branchData.branches || [];
        setBranches(nextBranches);
      }

      let nextAppts: AppointmentSummary[] = [];
      if (apptRes.ok) {
        const apptData = await apptRes.json();
        nextAppts = apptData.appointments || [];
        setTodayAppointments(nextAppts);
      }

      let nextStaff: StaffMember[] = [];
      let nextInvites: PendingInvitation[] = [];
      const nextCanReadTeam = staffRes.ok;
      let nextCanManageTeam = false;
      if (staffRes.ok) {
        const staffData = await staffRes.json();
        nextStaff = staffData.staff || [];
        nextInvites = staffData.invitations || [];
        nextCanManageTeam = Boolean(staffData.canManageTeam);
        setStaffMembers(nextStaff);
        setInvitations(nextInvites);
      } else {
        setStaffMembers([]);
        setInvitations([]);
      }
      setCanReadTeam(nextCanReadTeam);
      setCanManageTeam(nextCanManageTeam);

      writeSwrCache(cacheKey, {
        doctors: nextDoctors,
        currentRole: nextRole,
        branches: nextBranches,
        todayAppointments: nextAppts,
        staffMembers: nextStaff,
        invitations: nextInvites,
        canReadTeam: nextCanReadTeam,
        canManageTeam: nextCanManageTeam,
      });
    } catch (err) {
      if (!cached) {
        setError(err instanceof Error ? err.message : "Failed to load directory");
      }
    } finally {
      setLoading(false);
    }
  }, [activeBranchId]);

  useEffect(() => {
    void Promise.resolve().then(() => loadData());
  }, [loadData]);

  const branchMap = useMemo(() => {
    return new Map(branches.map((b) => [b.id, b]));
  }, [branches]);

  const todayCountByDoctor = useMemo(() => {
    const counts = new Map<string, number>();
    for (const appt of todayAppointments) {
      if (appt.status === "cancelled" || appt.status === "no_show") continue;
      counts.set(appt.doctorId, (counts.get(appt.doctorId) || 0) + 1);
    }
    return counts;
  }, [todayAppointments]);

  const branchScopedDoctors = useMemo(() => {
    if (!activeBranchId) return doctors;
    return doctors.filter((doc) => {
      if (doc.primaryBranchId === activeBranchId) return true;
      if (doc.branchAssignments.length === 0) return true;
      return doc.branchAssignments.some(
        (a) => a.branchId === activeBranchId && a.isActive && a.assignmentMode !== "UNAVAILABLE"
      );
    });
  }, [doctors, activeBranchId]);

  const filteredDoctors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return branchScopedDoctors.filter((doc) => {
      if (!showInactiveDoctors && !doc.isActive) return false;
      if (!q) return true;
      const branchNames = doc.branchAssignments
        .map((a) => branchMap.get(a.branchId)?.name || "")
        .join(" ")
        .toLowerCase();
      return (
        doc.fullName.toLowerCase().includes(q) ||
        doc.specialty.toLowerCase().includes(q) ||
        (doc.roleTitle || "").toLowerCase().includes(q) ||
        branchNames.includes(q)
      );
    });
  }, [branchScopedDoctors, searchQuery, showInactiveDoctors, branchMap]);

  const filteredStaff = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return staffMembers;
    return staffMembers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        s.role.toLowerCase().includes(q)
    );
  }, [staffMembers, searchQuery]);

  const activeDoctorsCount = useMemo(
    () => branchScopedDoctors.filter((d) => d.isActive).length,
    [branchScopedDoctors]
  );

  // The Staff tab is only rendered for members with `team:read` (owner / admin / branch incharge).
  const resolvedTab: "doctors" | "staff" =
    activeTab === "staff" && canReadTeam ? "staff" : "doctors";

  const switchTab = (tab: "doctors" | "staff") => {
    if (tab === "staff" && !canReadTeam) return;
    setActiveTab(tab);
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", tab);
    router.replace(`/staff?${params.toString()}`, { scroll: false });
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    // Enter-key submits from earlier steps must advance the wizard, not create the account.
    if (wizardStep !== 2) {
      if (canAdvanceFromStep(wizardStep)) {
        setWizardStep((prev) => (prev === 0 ? 1 : 2));
      }
      return;
    }
    setCreateError(null);

    const failValidation = (msg: string) => {
      setCreateError(msg);
      toast.error(msg);
    };

    if (newStaff.fullName.trim().length < 2) {
      failValidation("Full Name must be at least 2 characters.");
      return;
    }
    const cleanEmail = newStaff.loginId.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      failValidation("Please enter a valid Login ID (email address).");
      return;
    }
    if (newStaff.password.length < 8) {
      failValidation("Password must be at least 8 characters.");
      return;
    }
    if (newStaff.password !== newStaff.confirmPassword) {
      failValidation("Password and Confirm Password do not match.");
      return;
    }
    if (
      newStaff.dataScopeMode === "ASSIGNED_BRANCHES" &&
      newStaff.allowedBranchIds.length === 0
    ) {
      failValidation("Select at least one branch for Assigned Branches scope.");
      return;
    }

    setCreating(true);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 20000);
    try {
      const res = await fetch("/api/crm/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          ...newStaff,
          fullName: newStaff.fullName.trim(),
          loginId: cleanEmail,
          gender: newStaff.gender || null,
          allowedBranchIds:
            newStaff.dataScopeMode === "ASSIGNED_BRANCHES" ? newStaff.allowedBranchIds : [],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || `Failed to create staff member (${res.status})`);
      }
      toast.success(`Staff account for ${newStaff.fullName.trim()} created!`);
      setCreateOpen(false);
      setNewStaff(createEmptyStaffDraft());
      setWizardStep(0);
      invalidateSwrCache("staff:directory:");
      if (data.memberId) {
        router.push(`/staff/${data.memberId}`);
      } else {
        void loadData();
      }
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === "AbortError";
      const msg = isAbort
        ? "Request timed out while creating staff account. Please try again."
        : err instanceof Error
        ? err.message
        : "Failed to create staff member";
      setCreateError(msg);
      toast.error(msg);
    } finally {
      window.clearTimeout(timeoutId);
      setCreating(false);
    }
  };

  const isOwnerViewer = currentRole === "owner";

  const handleNewStaffRoleChange = (role: AssignableRole) => {
    const defaults = getDefaultAccessForRole(role);
    setNewStaff((prev) => ({
      ...prev,
      role,
      dataScopeMode: defaults.dataScopeMode,
      allowedBranchIds:
        defaults.dataScopeMode === "ASSIGNED_BRANCHES" ? prev.allowedBranchIds : [],
      allowedPages: defaults.allowedPages,
      controls: defaults.controls,
    }));
  };

  const toggleNewStaffPage = (key: string) => {
    setNewStaff((prev) => {
      const exists = prev.allowedPages.includes(key);
      if (exists && prev.allowedPages.length === 1) {
        toast.error("At least one module page must stay enabled.");
        return prev;
      }
      return {
        ...prev,
        allowedPages: exists
          ? prev.allowedPages.filter((p) => p !== key)
          : [...prev.allowedPages, key],
      };
    });
  };

  const toggleNewStaffControl = (key: keyof StaffOperationalControls) => {
    setNewStaff((prev) => ({
      ...prev,
      controls: { ...prev.controls, [key]: !prev.controls[key] },
    }));
  };

  const toggleNewStaffBranch = (branchId: string) => {
    setNewStaff((prev) => ({
      ...prev,
      allowedBranchIds: prev.allowedBranchIds.includes(branchId)
        ? prev.allowedBranchIds.filter((id) => id !== branchId)
        : [...prev.allowedBranchIds, branchId],
    }));
  };

  const canAdvanceFromStep = (step: 0 | 1 | 2): boolean => {
    if (step === 0) return newStaff.fullName.trim().length >= 2;
    if (step === 1) {
      if (newStaff.dataScopeMode === "ASSIGNED_BRANCHES") {
        return newStaff.allowedBranchIds.length > 0;
      }
      return true;
    }
    return true;
  };

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Header & Top Switcher */}
      <div className="flex flex-col gap-4 rounded-xl border border-slate-200/80 bg-white p-5 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              Doctors &amp; Clinical Staff
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
              <CheckCircle2 className="h-3 w-3" />
              Live Clinic Directory
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Select any doctor to view their dedicated profile, live available slots, weekly schedule, and booked appointments.
          </p>
        </div>

        {/* Two Primary Section Buttons: Doctors | Staff */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="tablist"
            aria-label="Directory section"
            className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={resolvedTab === "doctors"}
              onClick={() => switchTab("doctors")}
              className={cn(
                "inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-all",
                resolvedTab === "doctors"
                  ? "bg-white text-blue-700 shadow-xs ring-1 ring-slate-200/80"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              <Stethoscope className="h-3.5 w-3.5" />
              <span>Doctors</span>
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums",
                  resolvedTab === "doctors"
                    ? "bg-blue-50 text-blue-700"
                    : "bg-slate-200/80 text-slate-600"
                )}
              >
                {activeDoctorsCount}
              </span>
            </button>

            {canReadTeam && (
              <button
                type="button"
                role="tab"
                aria-selected={resolvedTab === "staff"}
                onClick={() => switchTab("staff")}
                className={cn(
                  "inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-all",
                  resolvedTab === "staff"
                    ? "bg-white text-blue-700 shadow-xs ring-1 ring-slate-200/80"
                    : "text-slate-600 hover:text-slate-900"
                )}
              >
                <Users className="h-3.5 w-3.5" />
                <span>Staff</span>
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums",
                    resolvedTab === "staff"
                      ? "bg-blue-50 text-blue-700"
                      : "bg-slate-200/80 text-slate-600"
                  )}
                >
                  {staffMembers.length}
                </span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/settings/schedules"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50"
            >
              <CalendarClock className="h-3.5 w-3.5 text-slate-500" />
              Schedule Rules
            </Link>
            {canManageTeam && (
              <>
                <Link
                  href="/settings/practitioners"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-slate-500" />
                  Configure Doctors
                </Link>
                <Link
                  href="/settings/team"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Manage Team
                </Link>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              resolvedTab === "doctors"
                ? "Search doctors by name, specialty, or branch..."
                : "Search staff by name, email, or role..."
            }
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
          />
        </div>

        <div className="flex items-center gap-2.5">
          {resolvedTab === "doctors" && (
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600">
              <input
                type="checkbox"
                checked={showInactiveDoctors}
                onChange={(e) => setShowInactiveDoctors(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              Show inactive doctors
            </label>
          )}
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            Refresh
          </button>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="flex items-center gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* DOCTORS PANEL */}
      {resolvedTab === "doctors" && (
        <div className="space-y-4">
          {loading ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {[1, 2, 3, 4].map((idx) => (
                <div
                  key={idx}
                  className="h-52 animate-pulse rounded-xl border border-slate-200 bg-white p-5"
                />
              ))}
            </div>
          ) : filteredDoctors.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
              <Stethoscope className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-2 text-sm font-semibold text-slate-800">
                No doctors match your filter
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Try clearing the search query or configure practitioners in clinic settings.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {filteredDoctors.map((doc) => {
                const todayBooked = todayCountByDoctor.get(doc.id) || 0;
                const activeAssignments = doc.branchAssignments.filter(
                  (a) => a.isActive && a.assignmentMode !== "UNAVAILABLE"
                );
                const feeNum = Number(doc.consultationFee || 0);

                return (
                  <Link
                    key={doc.id}
                    href={`/staff/doctors/${doc.id}`}
                    className="group relative flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-5 shadow-2xs transition-all hover:border-blue-300 hover:shadow-md"
                  >
                    <div>
                      {/* Top row */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3.5">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-sm font-bold text-white shadow-xs">
                            {getInitials(doc.fullName)}
                          </div>
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <h2 className="text-base font-bold text-slate-900 group-hover:text-blue-700 transition-colors">
                                {doc.fullName}
                              </h2>
                              {!doc.isActive && (
                                <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                                  Inactive
                                </span>
                              )}
                              {doc.isVisitingConsultant && (
                                <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                                  Visiting Consultant
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-xs font-medium text-blue-700">
                              {doc.roleTitle || "Consultant"}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 tabular-nums">
                          <span>₹{feeNum.toLocaleString("en-IN")}</span>
                        </div>
                      </div>

                      {/* Specialty */}
                      <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-slate-600">
                        {doc.specialty}
                      </p>

                      {/* Branch badges */}
                      <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
                        {activeAssignments.length > 0 ? (
                          activeAssignments.map((assign) => {
                            const branch = branchMap.get(assign.branchId);
                            return (
                              <span
                                key={assign.id}
                                className={cn(
                                  "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold",
                                  ASSIGNMENT_BADGE[assign.assignmentMode] ||
                                    "bg-slate-50 text-slate-600 border-slate-200"
                                )}
                              >
                                <Building2 className="h-2.5 w-2.5" />
                                {branch?.code || branch?.name || "Branch"}
                                <span className="opacity-70">
                                  · {assign.assignmentMode.replace("_", " ")}
                                </span>
                              </span>
                            );
                          })
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-500">
                            <Building2 className="h-2.5 w-2.5" />
                            Clinic-wide
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Footer telemetry */}
                    <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3.5 text-[11px] text-slate-500">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-700 tabular-nums">
                          <CalendarClock className="h-3.5 w-3.5 text-blue-600" />
                          {todayBooked} booked today
                        </span>
                        {doc.phoneE164 && (
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Phone className="h-3 w-3 text-slate-400" />
                            {doc.phoneE164}
                          </span>
                        )}
                        {doc.minAdvanceNoticeHours > 0 && (
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Clock className="h-3 w-3 text-slate-400" />
                            {doc.minAdvanceNoticeHours}h notice
                          </span>
                        )}
                        {doc.agentEnabled && (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                            <Sparkles className="h-3 w-3" />
                            Agent Ready
                          </span>
                        )}
                      </div>

                      <span className="inline-flex items-center gap-1 font-semibold text-blue-600 group-hover:translate-x-0.5 transition-transform">
                        View Slots &amp; Profile
                        <ChevronRight className="h-3.5 w-3.5" />
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* STAFF PANEL */}
      {resolvedTab === "staff" && (
        <div className="space-y-4">
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Clinic Team &amp; Staff Directory
                </h2>
                <p className="text-[11px] text-slate-500">
                  Click any staff name to manage personal details, page &amp; branch access controls, and login credentials
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canManageTeam && (
                  <button
                    type="button"
                    onClick={() => {
                      setCreateError(null);
                      setWizardStep(0);
                      setCreateOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-blue-700 cursor-pointer"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    New Staff
                  </button>
                )}
                <Link
                  href="/settings/team"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-blue-600" />
                  Invites &amp; Roles
                </Link>
              </div>
            </div>

            {loading ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Loading clinic staff...
              </div>
            ) : filteredStaff.length === 0 ? (
              <div className="p-10 text-center">
                <Users className="mx-auto h-8 w-8 text-slate-300" />
                <p className="mt-2 text-sm font-semibold text-slate-800">
                  No staff members found
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Invite doctors or receptionists from Team Management.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <th className="px-5 py-3">Staff Member</th>
                      <th className="px-5 py-3">Login ID &amp; Contact</th>
                      <th className="px-5 py-3">Role &amp; Access</th>
                      <th className="px-5 py-3">Data Scope</th>
                      <th className="px-5 py-3">Login Status</th>
                      <th className="px-5 py-3 text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredStaff.map((member) => (
                      <tr key={member.memberId} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5">
                          <Link
                            href={`/staff/${member.memberId}`}
                            className="group flex items-center gap-2.5"
                          >
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-[11px] font-bold text-blue-700 group-hover:bg-blue-600 group-hover:text-white transition-colors">
                              {getInitials(member.name)}
                            </div>
                            <div>
                              <div className="flex items-center gap-1.5 font-semibold text-slate-900 group-hover:text-blue-600 transition-colors">
                                <span>{member.name}</span>
                                {member.isCurrentUser && (
                                  <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                                    You
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {member.designation || "Clinic Staff"}
                                {member.department ? ` • ${member.department}` : ""}
                                {member.employeeCode ? ` • ${member.employeeCode}` : ""}
                              </div>
                            </div>
                          </Link>
                        </td>
                        <td className="px-5 py-3.5 text-slate-600">
                          <div className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                            <Mail className="h-3.5 w-3.5 text-slate-400" />
                            {member.email}
                          </div>
                          {member.phone && (
                            <div className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                              <Phone className="h-3 w-3 text-slate-400" />
                              {member.phone}
                            </div>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex flex-col items-start gap-1">
                            <span
                              className={cn(
                                "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize",
                                ROLE_STYLES[member.role] ||
                                  "bg-slate-100 text-slate-700 border-slate-200"
                              )}
                            >
                              {member.role.replace("_", " ")}
                            </span>
                            <span className="text-[10px] text-slate-500">
                              {member.allowedPagesCount} nav pages enabled
                            </span>
                          </div>
                        </td>
                        <td className="px-5 py-3.5">
                          {member.dataScopeMode === "ALL_BRANCHES" ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                              <Building2 className="h-3 w-3 text-slate-400" />
                              All Branches
                            </span>
                          ) : (
                            <div className="flex max-w-[220px] flex-wrap items-center gap-1">
                              {(member.allowedBranchNames ?? []).length > 0 ? (
                                (member.allowedBranchNames ?? []).slice(0, 2).map((name) => (
                                  <span
                                    key={name}
                                    className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700"
                                  >
                                    <Building2 className="h-3 w-3" />
                                    {name}
                                  </span>
                                ))
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">
                                  <Building2 className="h-3 w-3" />
                                  No branch assigned
                                </span>
                              )}
                              {(member.allowedBranchNames ?? []).length > 2 && (
                                <span className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                  +{(member.allowedBranchNames ?? []).length - 2}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold",
                              member.loginEnabled
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                : "border-rose-200 bg-rose-50 text-rose-700"
                            )}
                          >
                            {member.loginEnabled ? (
                              <>
                                <Unlock className="h-3 w-3" /> Active
                              </>
                            ) : (
                              <>
                                <Lock className="h-3 w-3" /> Disabled
                              </>
                            )}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <Link
                            href={`/staff/${member.memberId}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-blue-600 hover:bg-blue-50 hover:border-blue-200 transition"
                          >
                            {canManageTeam ? "Manage" : "View"}
                            <ChevronRight className="h-3.5 w-3.5" />
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {invitations.length > 0 && (
            <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-amber-800">
                Pending Invitations ({invitations.length})
              </h3>
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {invitations.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs"
                  >
                    <div className="truncate">
                      <p className="truncate font-semibold text-slate-800">
                        {inv.email}
                      </p>
                      <p className="text-[11px] capitalize text-slate-500">
                        Role: {inv.role || "member"}
                      </p>
                    </div>
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                      Pending
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      {/* NEW STAFF MODAL */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="sticky top-0 z-10 border-b border-slate-100 bg-white px-5 py-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Create New Staff Account
                  </h3>
                  <p className="text-xs text-slate-500">
                    Identity, role &amp; branch scope, then module permissions and login credentials
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Step indicator */}
              <ol className="mt-4 flex items-center gap-2">
                {[
                  { id: 0 as const, label: "Identity" },
                  { id: 1 as const, label: "Role & Branches" },
                  { id: 2 as const, label: "Permissions & Login" },
                ].map((step, idx) => {
                  const isActive = wizardStep === step.id;
                  const isDone = wizardStep > step.id;
                  return (
                    <li key={step.id} className="flex flex-1 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (step.id <= wizardStep || canAdvanceFromStep(wizardStep)) {
                            setWizardStep(step.id);
                          }
                        }}
                        className={cn(
                          "flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer",
                          isActive
                            ? "bg-blue-50 text-blue-700 ring-1 ring-blue-200"
                            : isDone
                            ? "text-emerald-700 hover:bg-emerald-50"
                            : "text-slate-400 hover:bg-slate-50"
                        )}
                      >
                        <span
                          className={cn(
                            "flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold",
                            isActive
                              ? "bg-blue-600 text-white"
                              : isDone
                              ? "bg-emerald-600 text-white"
                              : "bg-slate-200 text-slate-500"
                          )}
                        >
                          {isDone ? <CheckCircle2 className="h-3 w-3" /> : idx + 1}
                        </span>
                        <span className="hidden sm:inline">{step.label}</span>
                      </button>
                      {idx < 2 && (
                        <span
                          className={cn(
                            "h-px flex-1",
                            wizardStep > step.id ? "bg-emerald-300" : "bg-slate-200"
                          )}
                        />
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>

            <form noValidate onSubmit={handleCreateStaff} className="p-5 space-y-5 text-xs">
              {createError && (
                <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{createError}</span>
                </div>
              )}

              {wizardStep === 0 && (
              <div className="space-y-3">
                <h4 className="font-bold uppercase tracking-wider text-slate-500 text-[11px]">
                  1. Personal Details
                </h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">
                      Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={newStaff.fullName}
                      onChange={(e) =>
                        setNewStaff({ ...newStaff, fullName: e.target.value })
                      }
                      placeholder="e.g. Priya Sharma"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">
                      Phone Number
                    </label>
                    <input
                      type="tel"
                      value={newStaff.phone}
                      onChange={(e) =>
                        setNewStaff({ ...newStaff, phone: e.target.value })
                      }
                      placeholder="+91 98XXXXXXXX"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">
                      Designation
                    </label>
                    <input
                      type="text"
                      value={newStaff.designation}
                      onChange={(e) =>
                        setNewStaff({ ...newStaff, designation: e.target.value })
                      }
                      placeholder="e.g. Front Desk Executive"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">
                      Department
                    </label>
                    <input
                      type="text"
                      value={newStaff.department}
                      onChange={(e) =>
                        setNewStaff({ ...newStaff, department: e.target.value })
                      }
                      placeholder="e.g. Reception / Billing"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">
                      Employee Code
                    </label>
                    <input
                      type="text"
                      value={newStaff.employeeCode}
                      onChange={(e) =>
                        setNewStaff({ ...newStaff, employeeCode: e.target.value })
                      }
                      placeholder="e.g. EMP-105"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">
                      Joining Date
                    </label>
                    <input
                      type="date"
                      value={newStaff.joiningDate}
                      onChange={(e) =>
                        setNewStaff({ ...newStaff, joiningDate: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
              )}

              {wizardStep === 1 && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <h4 className="font-bold uppercase tracking-wider text-slate-500 text-[11px]">
                    2. Role &amp; Branch Scope
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    The role defines the RBAC ceiling. Page access and operational controls in the
                    next step can only narrow it further.
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {STAFF_ROLE_CATALOG.filter(
                      (r) =>
                        r.key !== "owner" &&
                        (r.assignableByAdmin || isOwnerViewer)
                    ).map((roleDef) => {
                      const selected = newStaff.role === roleDef.key;
                      return (
                        <button
                          key={roleDef.key}
                          type="button"
                          onClick={() =>
                            handleNewStaffRoleChange(roleDef.key as AssignableRole)
                          }
                          className={cn(
                            "flex flex-col items-start gap-1 rounded-xl border px-3 py-2.5 text-left transition-all cursor-pointer",
                            selected
                              ? "border-blue-300 bg-blue-50/70 ring-1 ring-blue-200"
                              : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                          )}
                        >
                          <span className="flex w-full items-center justify-between gap-2">
                            <span
                              className={cn(
                                "text-xs font-bold",
                                selected ? "text-blue-800" : "text-slate-800"
                              )}
                            >
                              {roleDef.shortLabel}
                            </span>
                            {selected && (
                              <CheckCircle2 className="h-3.5 w-3.5 text-blue-600" />
                            )}
                          </span>
                          <span className="text-[11px] leading-relaxed text-slate-500">
                            {roleDef.description}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2 border-t border-slate-100 pt-4">
                  <h4 className="font-bold uppercase tracking-wider text-slate-500 text-[11px]">
                    Clinic Branch Data Access
                  </h4>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {(
                      [
                        {
                          value: "ALL_BRANCHES" as const,
                          title: "All Clinic Branches",
                          hint: "Can view and operate across every centre in this clinic.",
                        },
                        {
                          value: "ASSIGNED_BRANCHES" as const,
                          title: "Assigned Branches Only",
                          hint: "Locked to the specific centres selected below.",
                        },
                      ]
                    ).map((opt) => {
                      const selected = newStaff.dataScopeMode === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            setNewStaff((prev) => ({
                              ...prev,
                              dataScopeMode: opt.value,
                              allowedBranchIds:
                                opt.value === "ALL_BRANCHES" ? [] : prev.allowedBranchIds,
                            }))
                          }
                          className={cn(
                            "flex flex-col items-start gap-1 rounded-xl border px-3 py-2.5 text-left transition-all cursor-pointer",
                            selected
                              ? "border-blue-300 bg-blue-50/70 ring-1 ring-blue-200"
                              : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                          )}
                        >
                          <span className="flex w-full items-center justify-between gap-2">
                            <span
                              className={cn(
                                "text-xs font-bold",
                                selected ? "text-blue-800" : "text-slate-800"
                              )}
                            >
                              {opt.title}
                            </span>
                            {selected && (
                              <CheckCircle2 className="h-3.5 w-3.5 text-blue-600" />
                            )}
                          </span>
                          <span className="text-[11px] leading-relaxed text-slate-500">
                            {opt.hint}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {newStaff.dataScopeMode === "ASSIGNED_BRANCHES" && (
                  <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-700">
                        Permitted Branches
                      </span>
                      <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600 ring-1 ring-slate-200">
                        {newStaff.allowedBranchIds.length} selected
                      </span>
                    </div>
                    {branches.length === 0 ? (
                      <p className="text-[11px] text-amber-700">
                        No branches found for this clinic. Create a branch in Settings first.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {branches.map((b) => {
                          const checked = newStaff.allowedBranchIds.includes(b.id);
                          return (
                            <button
                              key={b.id}
                              type="button"
                              onClick={() => toggleNewStaffBranch(b.id)}
                              className={cn(
                                "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition-all cursor-pointer",
                                checked
                                  ? "border-blue-300 bg-blue-50 ring-1 ring-blue-200"
                                  : "border-slate-200 bg-white hover:border-slate-300"
                              )}
                            >
                              <span className="min-w-0">
                                <span className="block truncate text-[11px] font-semibold text-slate-800">
                                  {b.name}
                                </span>
                                <span className="block truncate font-mono text-[10px] text-slate-400">
                                  {b.code}
                                  {b.isPrimary ? " · Primary" : ""}
                                </span>
                              </span>
                              <span
                                className={cn(
                                  "flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                                  checked
                                    ? "border-blue-600 bg-blue-600 text-white"
                                    : "border-slate-300 bg-white"
                                )}
                              >
                                {checked && <CheckCircle2 className="h-3 w-3" />}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {newStaff.role === "doctor" && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 space-y-2">
                    <label className="flex items-center gap-2 font-semibold text-emerald-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newStaff.createDoctorProfile}
                        onChange={(e) =>
                          setNewStaff({
                            ...newStaff,
                            createDoctorProfile: e.target.checked,
                          })
                        }
                      />
                      Also create linked Doctor Directory profile for scheduling
                    </label>
                    {newStaff.createDoctorProfile && (
                      <input
                        type="text"
                        value={newStaff.doctorSpecialty}
                        onChange={(e) =>
                          setNewStaff({
                            ...newStaff,
                            doctorSpecialty: e.target.value,
                          })
                        }
                        placeholder="Doctor Specialty (e.g. Ophthalmology)"
                        className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-slate-900 focus:outline-none"
                      />
                    )}
                  </div>
                )}
              </div>
              )}

              {wizardStep === 2 && (
              <div className="space-y-5">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-bold uppercase tracking-wider text-slate-500 text-[11px]">
                      3. Module Access
                    </h4>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                      {newStaff.allowedPages.length} of {STAFF_PAGE_CATALOG.length} pages
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Only the modules ticked here will be visible and callable for this staff member.
                  </p>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {STAFF_PAGE_CATALOG.map((pageDef) => {
                      const checked = newStaff.allowedPages.includes(pageDef.key);
                      return (
                        <button
                          key={pageDef.key}
                          type="button"
                          onClick={() => toggleNewStaffPage(pageDef.key)}
                          className={cn(
                            "flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition-all cursor-pointer",
                            checked
                              ? "border-blue-300 bg-blue-50/70"
                              : "border-slate-200 bg-white hover:border-slate-300"
                          )}
                        >
                          <span className="min-w-0">
                            <span className="block text-[11px] font-semibold text-slate-800">
                              {pageDef.label}
                            </span>
                            <span className="block truncate text-[10px] text-slate-400">
                              {pageDef.href}
                            </span>
                          </span>
                          <span
                            className={cn(
                              "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                              checked
                                ? "border-blue-600 bg-blue-600 text-white"
                                : "border-slate-300 bg-white"
                            )}
                          >
                            {checked && <CheckCircle2 className="h-3 w-3" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2 border-t border-slate-100 pt-4">
                  <h4 className="font-bold uppercase tracking-wider text-slate-500 text-[11px]">
                    Operational Controls
                  </h4>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {STAFF_CONTROL_CATALOG.map((ctrl) => {
                      const enabled = Boolean(newStaff.controls[ctrl.key]);
                      const lockedForNonOwner =
                        ctrl.key === "canManageStaff" && !isOwnerViewer;
                      return (
                        <button
                          key={ctrl.key}
                          type="button"
                          disabled={lockedForNonOwner}
                          onClick={() => toggleNewStaffControl(ctrl.key)}
                          className={cn(
                            "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition-all",
                            lockedForNonOwner
                              ? "cursor-not-allowed border-slate-200 bg-slate-50 opacity-60"
                              : "cursor-pointer",
                            !lockedForNonOwner && enabled
                              ? "border-emerald-300 bg-emerald-50/70"
                              : !lockedForNonOwner
                              ? "border-slate-200 bg-white hover:border-slate-300"
                              : ""
                          )}
                        >
                          <span className="min-w-0">
                            <span className="block text-[11px] font-semibold text-slate-800">
                              {ctrl.label}
                            </span>
                            <span className="block text-[10px] leading-snug text-slate-400">
                              {lockedForNonOwner ? "Owner only" : ctrl.description}
                            </span>
                          </span>
                          <span
                            className={cn(
                              "relative inline-flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors",
                              enabled ? "bg-emerald-600" : "bg-slate-300"
                            )}
                          >
                            <span
                              className={cn(
                                "h-3 w-3 rounded-full bg-white shadow-xs transition-transform",
                                enabled ? "translate-x-3" : "translate-x-0"
                              )}
                            />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-3 border-t border-slate-100 pt-4">
                  <h4 className="font-bold uppercase tracking-wider text-slate-500 text-[11px]">
                    4. Login Credentials
                  </h4>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Login ID (Email Address) *
                  </label>
                  <input
                    type="email"
                    required
                    value={newStaff.loginId}
                    onChange={(e) =>
                      setNewStaff({ ...newStaff, loginId: e.target.value })
                    }
                    placeholder="staff.member@clinic.com"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">
                      Password * (min 8 chars)
                    </label>
                    <div className="relative">
                      <input
                        type={showNewPwd ? "text" : "password"}
                        required
                        minLength={8}
                        value={newStaff.password}
                        onChange={(e) =>
                          setNewStaff({ ...newStaff, password: e.target.value })
                        }
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 pr-9 text-slate-900 focus:border-blue-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPwd((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                      >
                        {showNewPwd ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">
                      Confirm Password *
                    </label>
                    <div className="relative">
                      <input
                        type={showNewConfirmPwd ? "text" : "password"}
                        required
                        minLength={8}
                        value={newStaff.confirmPassword}
                        onChange={(e) =>
                          setNewStaff({
                            ...newStaff,
                            confirmPassword: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 pr-9 text-slate-900 focus:border-blue-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewConfirmPwd((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                      >
                        {showNewConfirmPwd ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
              </div>
              )}

              <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>

                <div className="flex items-center gap-2">
                  {wizardStep > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setWizardStep((prev) => (prev === 2 ? 1 : 0))
                      }
                      className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Back
                    </button>
                  )}

                  {wizardStep < 2 ? (
                    <button
                      type="button"
                      disabled={!canAdvanceFromStep(wizardStep)}
                      onClick={() =>
                        setWizardStep((prev) => (prev === 0 ? 1 : 2))
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                    >
                      Continue
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={creating}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      {creating ? "Creating Staff..." : "Create Staff & Configure Access"}
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function StaffAndDoctorsPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white" />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {[1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="h-48 animate-pulse rounded-xl border border-slate-200 bg-white"
              />
            ))}
          </div>
        </div>
      }
    >
      <StaffAndDoctorsContent />
    </Suspense>
  );
}
