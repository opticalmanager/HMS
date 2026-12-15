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
import { readSwrCache, writeSwrCache, invalidateSwrCache } from "@/lib/client-swr";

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

function StaffAndDoctorsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { activeBranchId } = useActiveBranch();
  const initialTab = searchParams.get("tab") === "staff" ? "staff" : "doctors";

  const [activeTab, setActiveTab] = useState<"doctors" | "staff">(initialTab);
  const [searchQuery, setSearchQuery] = useState("");
  const [showInactiveDoctors, setShowInactiveDoctors] = useState(false);

  const [doctors, setDoctors] = useState<DoctorRow[]>([]);
  const [branches, setBranches] = useState<BranchRow[]>([]);
  const [todayAppointments, setTodayAppointments] = useState<AppointmentSummary[]>([]);
  const [staffMembers, setStaffMembers] = useState<StaffMember[]>([]);
  const [invitations, setInvitations] = useState<PendingInvitation[]>([]);
  const [currentRole, setCurrentRole] = useState<string>("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // New Staff Modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showNewConfirmPwd, setShowNewConfirmPwd] = useState(false);
  const [newStaff, setNewStaff] = useState({
    fullName: "",
    employeeCode: "",
    designation: "",
    department: "",
    phone: "",
    gender: "",
    joiningDate: "",
    role: "receptionist" as "admin" | "branch_incharge" | "doctor" | "receptionist",
    dataScopeMode: "ALL_BRANCHES" as "ALL_BRANCHES" | "ASSIGNED_BRANCHES",
    allowedBranchIds: [] as string[],
    loginId: "",
    password: "",
    confirmPassword: "",
    loginEnabled: true,
    createDoctorProfile: false,
    doctorSpecialty: "",
  });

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
    }>(cacheKey, 5 * 60 * 1000);

    if (cached) {
      setDoctors(cached.doctors);
      setCurrentRole(cached.currentRole);
      setBranches(cached.branches);
      setTodayAppointments(cached.todayAppointments);
      setStaffMembers(cached.staffMembers);
      setInvitations(cached.invitations);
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
      if (staffRes.ok) {
        const staffData = await staffRes.json();
        nextStaff = staffData.staff || [];
        nextInvites = staffData.invitations || [];
        setStaffMembers(nextStaff);
        setInvitations(nextInvites);
      }

      writeSwrCache(cacheKey, {
        doctors: nextDoctors,
        currentRole: nextRole,
        branches: nextBranches,
        todayAppointments: nextAppts,
        staffMembers: nextStaff,
        invitations: nextInvites,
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

  const switchTab = (tab: "doctors" | "staff") => {
    setActiveTab(tab);
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", tab);
    router.replace(`/staff?${params.toString()}`, { scroll: false });
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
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
      setNewStaff({
        fullName: "",
        employeeCode: "",
        designation: "",
        department: "",
        phone: "",
        gender: "",
        joiningDate: "",
        role: "receptionist",
        dataScopeMode: "ALL_BRANCHES",
        allowedBranchIds: [],
        loginId: "",
        password: "",
        confirmPassword: "",
        loginEnabled: true,
        createDoctorProfile: false,
        doctorSpecialty: "",
      });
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
              aria-selected={activeTab === "doctors"}
              onClick={() => switchTab("doctors")}
              className={cn(
                "inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-all",
                activeTab === "doctors"
                  ? "bg-white text-blue-700 shadow-xs ring-1 ring-slate-200/80"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              <Stethoscope className="h-3.5 w-3.5" />
              <span>Doctors</span>
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums",
                  activeTab === "doctors"
                    ? "bg-blue-50 text-blue-700"
                    : "bg-slate-200/80 text-slate-600"
                )}
              >
                {activeDoctorsCount}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "staff"}
              onClick={() => switchTab("staff")}
              className={cn(
                "inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-all",
                activeTab === "staff"
                  ? "bg-white text-blue-700 shadow-xs ring-1 ring-slate-200/80"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              <Users className="h-3.5 w-3.5" />
              <span>Staff</span>
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums",
                  activeTab === "staff"
                    ? "bg-blue-50 text-blue-700"
                    : "bg-slate-200/80 text-slate-600"
                )}
              >
                {staffMembers.length}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/settings/schedules"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50"
            >
              <CalendarClock className="h-3.5 w-3.5 text-slate-500" />
              Schedule Rules
            </Link>
            {(currentRole === "owner" || currentRole === "admin") && (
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
              activeTab === "doctors"
                ? "Search doctors by name, specialty, or branch..."
                : "Search staff by name, email, or role..."
            }
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
          />
        </div>

        <div className="flex items-center gap-2.5">
          {activeTab === "doctors" && (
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
      {activeTab === "doctors" && (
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
      {activeTab === "staff" && (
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
                {(currentRole === "owner" || currentRole === "admin") && (
                  <button
                    type="button"
                    onClick={() => {
                      setCreateError(null);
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
                          <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                            <Building2 className="h-3 w-3 text-slate-400" />
                            {member.dataScopeMode === "ALL_BRANCHES"
                              ? "All Branches"
                              : "Assigned Branches"}
                          </span>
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
                            Manage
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
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white px-5 py-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Create New Staff Account
                </h3>
                <p className="text-xs text-slate-500">
                  Add personal details, role &amp; branch access, and login credentials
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

            <form noValidate onSubmit={handleCreateStaff} className="p-5 space-y-5 text-xs">
              {createError && (
                <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{createError}</span>
                </div>
              )}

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

              <div className="space-y-3 border-t border-slate-100 pt-4">
                <h4 className="font-bold uppercase tracking-wider text-slate-500 text-[11px]">
                  2. Role &amp; Clinic Data Scope
                </h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">
                      RBAC Role *
                    </label>
                    <select
                      value={newStaff.role}
                      onChange={(e) =>
                        setNewStaff({
                          ...newStaff,
                          role: e.target.value as
                            | "admin"
                            | "branch_incharge"
                            | "doctor"
                            | "receptionist",
                        })
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
                    >
                      <option value="receptionist">Receptionist (Front Desk)</option>
                      <option value="doctor">Doctor (Consultant)</option>
                      <option value="branch_incharge">Branch Incharge</option>
                      <option value="admin">Admin (Operations)</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">
                      Clinic Branch Data Access
                    </label>
                    <select
                      value={newStaff.dataScopeMode}
                      onChange={(e) =>
                        setNewStaff({
                          ...newStaff,
                          dataScopeMode: e.target.value as
                            | "ALL_BRANCHES"
                            | "ASSIGNED_BRANCHES",
                        })
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
                    >
                      <option value="ALL_BRANCHES">All Clinic Branches</option>
                      <option value="ASSIGNED_BRANCHES">Assigned Branches Only</option>
                    </select>
                  </div>
                </div>

                {newStaff.dataScopeMode === "ASSIGNED_BRANCHES" &&
                  branches.length > 0 && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                      <span className="block font-semibold text-slate-700">
                        Select Permitted Branches:
                      </span>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {branches.map((b) => {
                          const checked = newStaff.allowedBranchIds.includes(b.id);
                          return (
                            <label
                              key={b.id}
                              className="flex items-center gap-2 rounded border border-slate-200 bg-white px-2.5 py-1.5 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setNewStaff((prev) => ({
                                    ...prev,
                                    allowedBranchIds: checked
                                      ? prev.allowedBranchIds.filter(
                                          (id) => id !== b.id
                                        )
                                      : [...prev.allowedBranchIds, b.id],
                                  }))
                                }
                              />
                              <span className="truncate font-medium text-slate-800">
                                {b.name}
                              </span>
                            </label>
                          );
                        })}
                      </div>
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

              <div className="space-y-3 border-t border-slate-100 pt-4">
                <h4 className="font-bold uppercase tracking-wider text-slate-500 text-[11px]">
                  3. Login Credentials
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

              {createError && (
                <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{createError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  {creating ? "Creating Staff..." : "Create Staff & Configure Access"}
                </button>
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
