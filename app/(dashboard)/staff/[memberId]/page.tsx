"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  User,
  ShieldCheck,
  KeyRound,
  Save,
  Building2,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Lock,
  Unlock,
  LayoutGrid,
  Sliders,
  Trash2,
  Stethoscope,
  RefreshCw,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  ALL_STAFF_PAGE_KEYS,
  STAFF_CONTROL_CATALOG,
  STAFF_PAGE_CATALOG,
  getDefaultAccessForRole,
} from "@/lib/staff-access";
import type { StaffOperationalControls } from "@/db/schema/staff";

type TabId = "personal" | "access" | "credentials";

interface BranchItem {
  id: string;
  name: string;
  branchCode: string;
  city: string | null;
  isPrimary: boolean;
  isActive: boolean;
}

interface PersonalDetailsState {
  fullName: string;
  employeeCode: string;
  designation: string;
  department: string;
  phone: string;
  alternatePhone: string;
  gender: string;
  dateOfBirth: string;
  joiningDate: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  qualification: string;
  registrationNumber: string;
  notes: string;
  isActive: boolean;
}

interface AccessControlsState {
  role: "owner" | "admin" | "branch_incharge" | "doctor" | "receptionist";
  allowedPages: string[];
  dataScopeMode: "ALL_BRANCHES" | "ASSIGNED_BRANCHES";
  allowedBranchIds: string[];
  canAccessAllClinicPatients: boolean;
  controls: StaffOperationalControls;
  loginEnabled: boolean;
}

interface StaffDetailPayload {
  memberId: string;
  userId: string;
  role: "owner" | "admin" | "branch_incharge" | "doctor" | "receptionist";
  joinedAt: string;
  isCurrentUser: boolean;
  name: string;
  email: string;
  linkedDoctor: {
    id: string;
    fullName: string;
    specialty: string;
    isActive: boolean;
  } | null;
  personalDetails: PersonalDetailsState;
  accessControls: Omit<AccessControlsState, "role">;
  credentials: {
    loginId: string;
    hasPasswordAccount: boolean;
    loginEnabled: boolean;
    lastUpdatedAt: string | null;
  };
}

const ROLE_LABELS: Record<string, string> = {
  owner: "Owner (Director)",
  admin: "Admin (Operations)",
  branch_incharge: "Branch Incharge",
  doctor: "Doctor (Consultant)",
  receptionist: "Receptionist (Front Desk)",
};

export default function StaffDetailPage() {
  const params = useParams();
  const router = useRouter();
  const memberId = String(params?.memberId ?? "");

  const [activeTab, setActiveTab] = useState<TabId>("personal");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [viewerRole, setViewerRole] = useState<string>("");
  const [canManageTeam, setCanManageTeam] = useState(false);
  const [isSelf, setIsSelf] = useState(false);
  const [staff, setStaff] = useState<StaffDetailPayload | null>(null);
  const [branches, setBranches] = useState<BranchItem[]>([]);

  const [personal, setPersonal] = useState<PersonalDetailsState | null>(null);
  const [access, setAccess] = useState<AccessControlsState | null>(null);
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loginEnabled, setLoginEnabled] = useState(true);
  const [revokeSessions, setRevokeSessions] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [toastMsg, setToastMsg] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const notify = (type: "success" | "error", text: string) => {
    setToastMsg({ type, text });
    setTimeout(() => {
      setToastMsg((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const loadStaffDetail = useCallback(async () => {
    if (!memberId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/crm/staff/${memberId}`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to load staff member");
      }
      setViewerRole(data.viewerRole || "");
      setCanManageTeam(Boolean(data.canManageTeam));
      setIsSelf(Boolean(data.isSelf));
      setStaff(data.staff);
      setBranches(data.branches || []);
      setPersonal(data.staff.personalDetails);
      setAccess({
        role: data.staff.role,
        ...data.staff.accessControls,
      });
      setLoginId(data.staff.credentials.loginId || "");
      setLoginEnabled(data.staff.credentials.loginEnabled);
      setPassword("");
      setConfirmPassword("");
      setRevokeSessions(false);
    } catch (err) {
      notify(
        "error",
        err instanceof Error ? err.message : "Failed to load staff details"
      );
    } finally {
      setLoading(false);
    }
  }, [memberId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadStaffDetail();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadStaffDetail]);

  const canEdit = canManageTeam;
  const isTargetOwner = staff?.role === "owner";
  const isOwnerViewer = viewerRole === "owner";
  // Non-owners can never rewrite their own role / access matrix (self-escalation guard).
  const selfAccessLocked = isSelf && !isOwnerViewer;
  // Profile + credentials are editable by any team manager, except on an owner account
  // viewed by a non-owner.
  const profileLocked = !canEdit || (isTargetOwner && !isOwnerViewer);
  // The access matrix additionally locks out non-owner self-edits.
  const editLocked = profileLocked || selfAccessLocked;

  const controlCategories = useMemo(() => {
    const groups = new Map<string, typeof STAFF_CONTROL_CATALOG>();
    for (const item of STAFF_CONTROL_CATALOG) {
      const list = groups.get(item.category) ?? [];
      list.push(item);
      groups.set(item.category, list);
    }
    return Array.from(groups.entries());
  }, []);

  // Branches already assigned to this staff member that sit outside the viewer's own
  // branch scope. They are not rendered in the picker (the API only returns the
  // viewer's branches) and are preserved as-is by the PATCH handler.
  const outOfScopeBranchCount = useMemo(() => {
    if (!access) return 0;
    const visibleBranchIds = new Set(branches.map((b) => b.id));
    return access.allowedBranchIds.filter((id) => !visibleBranchIds.has(id)).length;
  }, [access, branches]);

  const handleSavePersonal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!personal || profileLocked) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/crm/staff/${memberId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          personalDetails: {
            ...personal,
            gender: personal.gender ? personal.gender : null,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to save personal details");
      }
      notify("success", "Personal details saved successfully.");
      await loadStaffDetail();
    } catch (err) {
      notify(
        "error",
        err instanceof Error ? err.message : "Failed to save personal details"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAccess = async () => {
    if (!access || editLocked) return;
    if (
      access.dataScopeMode === "ASSIGNED_BRANCHES" &&
      access.allowedBranchIds.length === 0
    ) {
      notify(
        "error",
        "Select at least one clinic branch when using Assigned Branches scope."
      );
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/crm/staff/${memberId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accessControls: {
            role: isTargetOwner ? undefined : access.role,
            allowedPages: access.allowedPages,
            dataScopeMode: access.dataScopeMode,
            allowedBranchIds: access.allowedBranchIds,
            canAccessAllClinicPatients: access.canAccessAllClinicPatients,
            controls: access.controls,
            loginEnabled,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update access controls");
      }
      notify("success", "Access & controls updated successfully.");
      await loadStaffDetail();
    } catch (err) {
      notify(
        "error",
        err instanceof Error ? err.message : "Failed to update access controls"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (profileLocked) return;
    if (password || confirmPassword) {
      if (password.length < 8) {
        notify("error", "Password must be at least 8 characters.");
        return;
      }
      if (password !== confirmPassword) {
        notify("error", "Password and Confirm Password do not match.");
        return;
      }
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/crm/staff/${memberId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          credentials: {
            loginId,
            password: password || undefined,
            confirmPassword: confirmPassword || undefined,
            loginEnabled,
            revokeSessions,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update login credentials");
      }
      notify("success", "Login credentials saved successfully.");
      await loadStaffDetail();
    } catch (err) {
      notify(
        "error",
        err instanceof Error ? err.message : "Failed to update credentials"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveStaff = async () => {
    if (!staff || staff.isCurrentUser || staff.role === "owner" || profileLocked) {
      return;
    }
    if (
      !window.confirm(
        `Remove ${staff.name} from this clinic? They will lose access immediately.`
      )
    ) {
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/crm/staff/${memberId}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to remove staff");
      }
      router.push("/staff?tab=staff");
    } catch (err) {
      notify(
        "error",
        err instanceof Error ? err.message : "Failed to remove staff"
      );
      setSaving(false);
    }
  };

  const togglePage = (key: string) => {
    if (!access || editLocked) return;
    if (access.allowedPages.includes(key) && access.allowedPages.length === 1) {
      notify("error", "At least one module page must stay enabled for this staff member.");
      return;
    }
    setAccess((prev) => {
      if (!prev) return prev;
      const exists = prev.allowedPages.includes(key);
      return {
        ...prev,
        allowedPages: exists
          ? prev.allowedPages.filter((p) => p !== key)
          : [...prev.allowedPages, key],
      };
    });
  };

  const toggleBranch = (branchId: string) => {
    if (!access || editLocked) return;
    setAccess((prev) => {
      if (!prev) return prev;
      const exists = prev.allowedBranchIds.includes(branchId);
      return {
        ...prev,
        allowedBranchIds: exists
          ? prev.allowedBranchIds.filter((b) => b !== branchId)
          : [...prev.allowedBranchIds, branchId],
      };
    });
  };

  const toggleControl = (key: keyof StaffOperationalControls) => {
    if (!access || editLocked) return;
    setAccess((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        controls: {
          ...prev.controls,
          [key]: !prev.controls[key],
        },
      };
    });
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white" />
        <div className="h-96 animate-pulse rounded-xl border border-slate-200 bg-white" />
      </div>
    );
  }

  if (!staff || !personal || !access) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        <p className="font-semibold">Staff member could not be loaded.</p>
        <Link
          href="/staff?tab=staff"
          className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Staff Directory
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-fade-in">
      {toastMsg && (
        <div
          className={cn(
            "flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium shadow-xs",
            toastMsg.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          )}
        >
          {toastMsg.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          )}
          <span>{toastMsg.text}</span>
        </div>
      )}

      {profileLocked && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="space-y-0.5">
            <p className="font-semibold">Read-only view</p>
            <p className="text-[11px] leading-relaxed">
              {isTargetOwner && !isOwnerViewer
                ? "Only a clinic owner can modify an owner account."
                : "Your role does not have permission to manage staff access."}
            </p>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <Link
              href="/staff?tab=staff"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Staff &amp; Doctors
            </Link>

            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-bold tracking-tight text-slate-900">
                {staff.name}
              </h1>
              <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
                {ROLE_LABELS[staff.role] || staff.role}
              </span>
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                  loginEnabled
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-rose-200 bg-rose-50 text-rose-700"
                )}
              >
                {loginEnabled ? (
                  <>
                    <Unlock className="h-3 w-3" /> Login Active
                  </>
                ) : (
                  <>
                    <Lock className="h-3 w-3" /> Login Disabled
                  </>
                )}
              </span>
              {staff.linkedDoctor && (
                <Link
                  href={`/staff/doctors/${staff.linkedDoctor.id}`}
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50/70 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                >
                  <Stethoscope className="h-3 w-3" />
                  Doctor Profile
                </Link>
              )}
            </div>

            <p className="text-xs text-slate-500">
              Login ID: <span className="font-mono text-slate-700">{staff.email}</span>
              {personal.employeeCode ? ` • ID: ${personal.employeeCode}` : ""}
              {personal.designation ? ` • ${personal.designation}` : ""}
              {personal.department ? ` (${personal.department})` : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={loadStaffDetail}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
            {!profileLocked && !staff.isCurrentUser && staff.role !== "owner" && (
              <button
                type="button"
                onClick={handleRemoveStaff}
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remove Staff
              </button>
            )}
          </div>
        </div>

        {/* Section Tabs */}
        <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={() => setActiveTab("personal")}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition cursor-pointer",
              activeTab === "personal"
                ? "bg-[#2563EB] text-white shadow-xs"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900"
            )}
          >
            <User className="h-3.5 w-3.5" />
            Personal Details
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("access")}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition cursor-pointer",
              activeTab === "access"
                ? "bg-[#2563EB] text-white shadow-xs"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900"
            )}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Access &amp; Controls
            <span
              className={cn(
                "rounded px-1.5 py-0.5 text-[10px]",
                activeTab === "access"
                  ? "bg-white/20 text-white"
                  : "bg-white text-slate-600"
              )}
            >
              {access.allowedPages.length}/{STAFF_PAGE_CATALOG.length} pages
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("credentials")}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition cursor-pointer",
              activeTab === "credentials"
                ? "bg-[#2563EB] text-white shadow-xs"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900"
            )}
          >
            <KeyRound className="h-3.5 w-3.5" />
            Login Credentials
          </button>
        </div>
      </div>

      {profileLocked && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          Read-only view. Only clinic Owners or Admins can edit staff profiles, permissions, or login credentials.
        </div>
      )}

      {/* TAB 1: PERSONAL DETAILS */}
      {activeTab === "personal" && (
        <form
          onSubmit={handleSavePersonal}
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-5"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Personal &amp; Employment Details
              </h2>
              <p className="text-xs text-slate-500">
                Store contact details, employment metadata, and emergency information
              </p>
            </div>
            {!profileLocked && (
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? "Saving..." : "Save Personal Details"}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 text-xs">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Full Name *
              </label>
              <input
                type="text"
                required
                disabled={profileLocked}
                value={personal.fullName}
                onChange={(e) =>
                  setPersonal({ ...personal, fullName: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Employee Code
              </label>
              <input
                type="text"
                disabled={profileLocked}
                placeholder="e.g. EMP-104"
                value={personal.employeeCode}
                onChange={(e) =>
                  setPersonal({ ...personal, employeeCode: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Designation
              </label>
              <input
                type="text"
                disabled={profileLocked}
                placeholder="e.g. Front Desk Coordinator"
                value={personal.designation}
                onChange={(e) =>
                  setPersonal({ ...personal, designation: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Department
              </label>
              <input
                type="text"
                disabled={profileLocked}
                placeholder="e.g. Reception / Ophthalmology"
                value={personal.department}
                onChange={(e) =>
                  setPersonal({ ...personal, department: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Primary Phone
              </label>
              <input
                type="tel"
                disabled={profileLocked}
                placeholder="+91 98XXXXXXXX"
                value={personal.phone}
                onChange={(e) =>
                  setPersonal({ ...personal, phone: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Alternate Phone
              </label>
              <input
                type="tel"
                disabled={profileLocked}
                value={personal.alternatePhone}
                onChange={(e) =>
                  setPersonal({ ...personal, alternatePhone: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Gender
              </label>
              <select
                disabled={profileLocked}
                value={personal.gender}
                onChange={(e) =>
                  setPersonal({ ...personal, gender: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
              >
                <option value="">Select gender</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other</option>
                <option value="prefer_not_to_say">Prefer not to say</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Date of Birth
              </label>
              <input
                type="date"
                disabled={profileLocked}
                value={personal.dateOfBirth}
                onChange={(e) =>
                  setPersonal({ ...personal, dateOfBirth: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Joining Date
              </label>
              <input
                type="date"
                disabled={profileLocked}
                value={personal.joiningDate}
                onChange={(e) =>
                  setPersonal({ ...personal, joiningDate: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Qualification
              </label>
              <input
                type="text"
                disabled={profileLocked}
                placeholder="e.g. B.Optom / MBA Healthcare"
                value={personal.qualification}
                onChange={(e) =>
                  setPersonal({ ...personal, qualification: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Registration / License No.
              </label>
              <input
                type="text"
                disabled={profileLocked}
                value={personal.registrationNumber}
                onChange={(e) =>
                  setPersonal({
                    ...personal,
                    registrationNumber: e.target.value,
                  })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
              />
            </div>

            <div className="flex items-center gap-2.5 pt-5">
              <input
                id="staff-active-toggle"
                type="checkbox"
                disabled={profileLocked}
                checked={personal.isActive}
                onChange={(e) =>
                  setPersonal({ ...personal, isActive: e.target.checked })
                }
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              <label
                htmlFor="staff-active-toggle"
                className="font-semibold text-slate-700 cursor-pointer"
              >
                Staff Profile Active
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 text-xs pt-2 border-t border-slate-100">
            <div className="sm:col-span-2">
              <label className="mb-1 block font-semibold text-slate-700">
                Residential Address
              </label>
              <input
                type="text"
                disabled={profileLocked}
                value={personal.address}
                onChange={(e) =>
                  setPersonal({ ...personal, address: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                City
              </label>
              <input
                type="text"
                disabled={profileLocked}
                value={personal.city}
                onChange={(e) =>
                  setPersonal({ ...personal, city: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  State
                </label>
                <input
                  type="text"
                  disabled={profileLocked}
                  value={personal.state}
                  onChange={(e) =>
                    setPersonal({ ...personal, state: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Pincode
                </label>
                <input
                  type="text"
                  disabled={profileLocked}
                  value={personal.pincode}
                  onChange={(e) =>
                    setPersonal({ ...personal, pincode: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Emergency Contact Name
              </label>
              <input
                type="text"
                disabled={profileLocked}
                value={personal.emergencyContactName}
                onChange={(e) =>
                  setPersonal({
                    ...personal,
                    emergencyContactName: e.target.value,
                  })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Emergency Contact Phone
              </label>
              <input
                type="tel"
                disabled={profileLocked}
                value={personal.emergencyContactPhone}
                onChange={(e) =>
                  setPersonal({
                    ...personal,
                    emergencyContactPhone: e.target.value,
                  })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block font-semibold text-slate-700">
                HR / Internal Notes
              </label>
              <input
                type="text"
                disabled={profileLocked}
                value={personal.notes}
                onChange={(e) =>
                  setPersonal({ ...personal, notes: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
              />
            </div>
          </div>
        </form>
      )}

      {/* TAB 2: ACCESS & CONTROLS */}
      {activeTab === "access" && (
        <div className="space-y-5">
          {selfAccessLocked && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
              <Lock className="mt-0.5 h-4 w-4 shrink-0" />
              <p className="text-[11px] leading-relaxed">
                You cannot modify your own role or access controls. Ask a clinic owner to make this change.
              </p>
            </div>
          )}

          {/* Top Save & Role Row */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Primary RBAC Role
                  </label>
                  <select
                    disabled={editLocked || isTargetOwner}
                    value={access.role}
                    onChange={(e) => {
                      const nextRole = e.target
                        .value as AccessControlsState["role"];
                      setAccess((prev) =>
                        prev ? { ...prev, role: nextRole } : prev
                      );
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
                  >
                    {isTargetOwner && <option value="owner">Owner (Director)</option>}
                    {(isOwnerViewer || access.role === "admin") && (
                      <option value="admin">Admin (Operations)</option>
                    )}
                    <option value="branch_incharge">Branch Incharge</option>
                    <option value="doctor">Doctor (Consultant)</option>
                    <option value="receptionist">Receptionist (Front Desk)</option>
                  </select>
                </div>

                {!editLocked && !isTargetOwner && (
                  <button
                    type="button"
                    onClick={() => {
                      const defaults = getDefaultAccessForRole(access.role);
                      setAccess({
                        role: access.role,
                        ...defaults,
                      });
                    }}
                    className="mt-5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    Apply Role Defaults
                  </button>
                )}
              </div>

              {!editLocked && (
                <button
                  type="button"
                  onClick={handleSaveAccess}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? "Saving..." : "Save Access & Controls"}
                </button>
              )}
            </div>
          </div>

          {/* Page-Wise Left Navigation Access */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <LayoutGrid className="h-4 w-4 text-blue-600" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Left Navigation Page Access
                  </h2>
                  <p className="text-xs text-slate-500">
                    Toggle which clinic pages appear on this staff member&apos;s left navigation bar
                  </p>
                </div>
              </div>
              {!editLocked && (
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() =>
                      setAccess({
                        ...access,
                        allowedPages: [...ALL_STAFF_PAGE_KEYS],
                      })
                    }
                    className="rounded-md border border-slate-200 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setAccess({
                        ...access,
                        allowedPages: ["dashboard"],
                      })
                    }
                    className="rounded-md border border-slate-200 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Dashboard Only
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {STAFF_PAGE_CATALOG.map((page) => {
                const enabled = access.allowedPages.includes(page.key);
                return (
                  <button
                    key={page.key}
                    type="button"
                    disabled={editLocked}
                    onClick={() => togglePage(page.key)}
                    className={cn(
                      "flex items-start justify-between gap-3 rounded-xl border p-3.5 text-left transition cursor-pointer disabled:cursor-not-allowed",
                      enabled
                        ? "border-blue-200 bg-blue-50/50"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          {page.label}
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">
                          {page.href}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                        {page.description}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition",
                        enabled ? "bg-[#2563EB]" : "bg-slate-200"
                      )}
                    >
                      <span
                        className={cn(
                          "h-4 w-4 rounded-full bg-white shadow-xs transition-transform",
                          enabled ? "translate-x-4" : "translate-x-0"
                        )}
                      />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Data-Wise Clinic & Branch Access */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <Building2 className="h-4 w-4 text-emerald-600" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Data-Wise Clinic &amp; Branch Access
                </h2>
                <p className="text-xs text-slate-500">
                  Control which clinic branches and patient records this staff member can access when logged in
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
              <button
                type="button"
                disabled={editLocked}
                onClick={() =>
                  setAccess({ ...access, dataScopeMode: "ALL_BRANCHES" })
                }
                className={cn(
                  "rounded-xl border p-4 text-left transition cursor-pointer",
                  access.dataScopeMode === "ALL_BRANCHES"
                    ? "border-emerald-300 bg-emerald-50/60"
                    : "border-slate-200 bg-white hover:bg-slate-50"
                )}
              >
                <div className="font-bold text-slate-900">
                  All Clinic Branches
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  Staff member can view and operate across every branch of this clinic.
                </p>
              </button>

              <button
                type="button"
                disabled={editLocked}
                onClick={() =>
                  setAccess({ ...access, dataScopeMode: "ASSIGNED_BRANCHES" })
                }
                className={cn(
                  "rounded-xl border p-4 text-left transition cursor-pointer",
                  access.dataScopeMode === "ASSIGNED_BRANCHES"
                    ? "border-blue-300 bg-blue-50/60"
                    : "border-slate-200 bg-white hover:bg-slate-50"
                )}
              >
                <div className="font-bold text-slate-900">
                  Assigned Branches Only
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  Restrict appointments, queues, and branch data to selected clinic branches below.
                </p>
              </button>
            </div>

            {access.dataScopeMode === "ASSIGNED_BRANCHES" && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-2.5">
                <p className="text-xs font-semibold text-slate-700">
                  Select Permitted Clinic Branches
                </p>
                {branches.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No branches configured yet.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {branches.map((branch) => {
                      const checked = access.allowedBranchIds.includes(branch.id);
                      return (
                        <button
                          key={branch.id}
                          type="button"
                          disabled={editLocked}
                          onClick={() => toggleBranch(branch.id)}
                          className={cn(
                            "flex items-center justify-between rounded-lg border px-3 py-2.5 text-left text-xs transition cursor-pointer",
                            checked
                              ? "border-blue-300 bg-white text-slate-900 shadow-2xs"
                              : "border-slate-200 bg-white/60 text-slate-600"
                          )}
                        >
                          <div className="min-w-0">
                            <div className="truncate font-semibold">
                              {branch.name}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {branch.branchCode}
                              {branch.city ? ` • ${branch.city}` : ""}
                              {branch.isPrimary ? " • Primary" : ""}
                            </div>
                          </div>
                          <input
                            type="checkbox"
                            readOnly
                            checked={checked}
                            className="h-4 w-4 rounded border-slate-300 text-blue-600"
                          />
                        </button>
                      );
                    })}
                  </div>
                )}
                {outOfScopeBranchCount > 0 && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-700">
                    {outOfScopeBranchCount} more branch
                    {outOfScopeBranchCount === 1 ? " is" : "es are"} already assigned
                    to this staff member outside your own branch scope. Those
                    assignments are kept as-is when you save.
                  </p>
                )}
              </div>
            )}

            <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 text-xs">
              <div>
                <div className="font-semibold text-slate-900">
                  Cross-Branch Patient Directory Access
                </div>
                <p className="text-[11px] text-slate-500">
                  Allow searching and viewing patient medical records registered at other branches of this clinic
                </p>
              </div>
              <button
                type="button"
                disabled={editLocked}
                onClick={() =>
                  setAccess({
                    ...access,
                    canAccessAllClinicPatients:
                      !access.canAccessAllClinicPatients,
                  })
                }
                className={cn(
                  "inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition cursor-pointer",
                  access.canAccessAllClinicPatients
                    ? "bg-emerald-600"
                    : "bg-slate-300"
                )}
              >
                <span
                  className={cn(
                    "h-4 w-4 rounded-full bg-white shadow-xs transition-transform",
                    access.canAccessAllClinicPatients
                      ? "translate-x-4"
                      : "translate-x-0"
                  )}
                />
              </button>
            </div>
          </div>

          {/* Operational & Security Controls */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-5">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <Sliders className="h-4 w-4 text-indigo-600" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Important Operational &amp; Security Controls
                </h2>
                <p className="text-xs text-slate-500">
                  Fine-grained action permissions enforced for clinical, billing, and administrative workflows
                </p>
              </div>
            </div>

            <div className="space-y-5">
              {controlCategories.map(([category, items]) => (
                <div key={category} className="space-y-2.5">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    {category}
                  </h3>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {items.map((ctrl) => {
                      const active = access.controls[ctrl.key];
                      const ownerOnlyLock =
                        ctrl.key === "canManageStaff" && !isOwnerViewer;
                      const locked = editLocked || ownerOnlyLock;
                      return (
                        <button
                          key={ctrl.key}
                          type="button"
                          disabled={locked}
                          onClick={() => toggleControl(ctrl.key)}
                          className={cn(
                            "flex items-center justify-between gap-3 rounded-xl border p-3 text-left transition",
                            locked ? "cursor-not-allowed opacity-60" : "cursor-pointer",
                            active
                              ? "border-indigo-200 bg-indigo-50/40"
                              : "border-slate-200 bg-white hover:bg-slate-50"
                          )}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900">
                              {ctrl.label}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {ownerOnlyLock ? "Owner only" : ctrl.description}
                            </div>
                          </div>
                          <span
                            className={cn(
                              "inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition",
                              active ? "bg-indigo-600" : "bg-slate-200"
                            )}
                          >
                            <span
                              className={cn(
                                "h-4 w-4 rounded-full bg-white shadow-xs transition-transform",
                                active ? "translate-x-4" : "translate-x-0"
                              )}
                            />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: LOGIN CREDENTIALS */}
      {activeTab === "credentials" && (
        <form
          onSubmit={handleSaveCredentials}
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-5 max-w-2xl"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Login ID &amp; Password Management
              </h2>
              <p className="text-xs text-slate-500">
                Configure Better Auth email/password credentials and login status for this staff account
              </p>
            </div>
            <span
              className={cn(
                "rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                staff.credentials.hasPasswordAccount
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-amber-50 text-amber-700"
              )}
            >
              {staff.credentials.hasPasswordAccount
                ? "Password Configured"
                : "No Password Set"}
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
            <div>
              <div className="font-bold text-slate-900">Allow Login Access</div>
              <p className="text-[11px] text-slate-500">
                Turn off to immediately suspend this staff member&apos;s login without deleting their profile
              </p>
            </div>
            <button
              type="button"
              disabled={profileLocked || isTargetOwner}
              onClick={() => setLoginEnabled((v) => !v)}
              className={cn(
                "inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition cursor-pointer disabled:opacity-50",
                loginEnabled ? "bg-emerald-600" : "bg-rose-500"
              )}
            >
              <span
                className={cn(
                  "h-5 w-5 rounded-full bg-white shadow-xs transition-transform",
                  loginEnabled ? "translate-x-5" : "translate-x-0"
                )}
              />
            </button>
          </div>

          <div className="space-y-4 text-xs">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Login ID (Email Address) *
              </label>
              <input
                type="email"
                required
                disabled={profileLocked}
                value={loginId}
                onChange={(e) => setLoginId(e.target.value)}
                placeholder="staff.name@clinic.com"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  New Password{" "}
                  <span className="font-normal text-slate-400">
                    (min 8 chars)
                  </span>
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    disabled={profileLocked}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Leave blank to keep existing"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 pr-9 text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Confirm Password
                </label>
                <div className="relative">
                  <input
                    type={showConfirm ? "text" : "password"}
                    disabled={profileLocked}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 pr-9 text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showConfirm ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            {password && confirmPassword && password !== confirmPassword && (
              <p className="text-[11px] font-semibold text-rose-600">
                Password and Confirm Password do not match.
              </p>
            )}

            <div className="flex items-center gap-2 pt-1">
              <input
                id="revoke-sessions-checkbox"
                type="checkbox"
                disabled={profileLocked}
                checked={revokeSessions}
                onChange={(e) => setRevokeSessions(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              <label
                htmlFor="revoke-sessions-checkbox"
                className="text-xs text-slate-700 cursor-pointer"
              >
                Sign out all active sessions for this user after saving
              </label>
            </div>
          </div>

          {!profileLocked && (
            <div className="flex justify-end border-t border-slate-100 pt-4">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? "Saving..." : "Save Login Credentials"}
              </button>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
