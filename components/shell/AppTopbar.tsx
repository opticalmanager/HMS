"use client";

import * as React from "react";
import { sendBeforeSignOut } from "@/lib/drafts/opd-drafts";
import { clearSavedDrafts } from "@/utils/opd-workup-cache";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Search,
  LogOut,
  ChevronDown,
  ChevronRight,
  Settings,
  Menu,
  Download,
  WifiOff,
  Building2,
  Check,
} from "lucide-react";
import { useSession, signOut, authClient } from "@/lib/auth-client";
import { clearPageState } from "@/hooks/usePageState";
import { evaConversations } from "@/lib/eva/conversations";
import { invalidateSwrCache } from "@/lib/client-swr";
import { BranchSwitcher } from "@/components/layout/BranchSwitcher";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { usePwaInstall, clearServiceWorkerCaches } from "@/components/pwa/PwaProvider";
import { EvaAvatar } from "@/components/copilot/EvaAvatar";

interface RouteMeta {
  label: string;
  dotColor: string;
  parent?: { label: string; href: string };
}

function getRouteMeta(pathname: string | null): RouteMeta {
  const p = pathname || "/dashboard";
  if (p === "/dashboard" || p === "/") return { label: "Executive Dashboard", dotColor: "bg-blue-500" };
  if (p.startsWith("/dashboard/copilot") || p.startsWith("/copilot")) {
    return { label: "Eva AI", dotColor: "bg-sky-500", parent: { label: "Dashboard", href: "/dashboard" } };
  }
  if (p.startsWith("/appointments")) return { label: "Appointments & Queue", dotColor: "bg-blue-600" };
  if (p.startsWith("/opd/prescription")) {
    return { label: "Prescription Pad", dotColor: "bg-teal-500", parent: { label: "OPD Console", href: "/opd" } };
  }
  if (p.startsWith("/opd")) return { label: "OPD Clinical Console", dotColor: "bg-teal-500" };
  if (p.startsWith("/historical-entry")) return { label: "Historical Entry & AI Scan", dotColor: "bg-blue-600" };
  if (p.startsWith("/patients/")) {
    return { label: "Patient Chart", dotColor: "bg-emerald-500", parent: { label: "Patients", href: "/patients" } };
  }
  if (p.startsWith("/patients")) return { label: "Patients Directory", dotColor: "bg-emerald-500" };
  if (p.startsWith("/billing/invoices/")) {
    return { label: "Invoice Details", dotColor: "bg-indigo-500", parent: { label: "Billing", href: "/billing" } };
  }
  if (p.startsWith("/billing")) return { label: "Billing & Invoices", dotColor: "bg-indigo-500" };
  if (p.startsWith("/inventory")) return { label: "Optical & Pharmacy Stock", dotColor: "bg-amber-500" };
  if (p.startsWith("/reports")) return { label: "Analytics & Reports", dotColor: "bg-sky-500" };
  if (p.startsWith("/whatsapp")) return { label: "WhatsApp Outbox", dotColor: "bg-emerald-500" };
  if (p.startsWith("/notifications")) return { label: "Notifications", dotColor: "bg-rose-500" };
  if (p.startsWith("/staff/doctors")) {
    return { label: "Doctor Availability", dotColor: "bg-teal-500", parent: { label: "Staff", href: "/staff" } };
  }
  if (p.startsWith("/staff/")) {
    return { label: "Staff Profile", dotColor: "bg-blue-500", parent: { label: "Staff", href: "/staff" } };
  }
  if (p.startsWith("/staff")) return { label: "Staff & Doctors", dotColor: "bg-blue-500" };
  if (p.startsWith("/audit-logs")) return { label: "Audit Logs", dotColor: "bg-slate-500" };
  if (p.startsWith("/settings/")) {
    const sub = p.replace("/settings/", "").split("/")[0];
    const subLabels: Record<string, string> = {
      clinic: "Clinic Profile",
      branches: "Branches",
      practitioners: "Practitioners",
      "appointment-types": "Appointment Types",
      schedules: "Doctor Schedules",
      catalog: "Master Catalog",
      team: "Staff & RBAC",
      printouts: "Printout Templates",
      print: "Printout Templates",
      notifications: "WhatsApp Notifications",
    };
    return {
      label: subLabels[sub] || "Settings",
      dotColor: "bg-slate-500",
      parent: { label: "Settings", href: "/settings" },
    };
  }
  if (p.startsWith("/settings")) return { label: "Clinic Settings", dotColor: "bg-slate-500" };
  return { label: "Clinic CRM", dotColor: "bg-blue-500" };
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "ST";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

interface AppTopbarProps {
  displayName?: string | null;
  onOpenCommand?: () => void;
  onOpenMobileMenu?: () => void;
  isOffline?: boolean;
  sidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
}

export function AppTopbar({ displayName, onOpenCommand, onOpenMobileMenu }: AppTopbarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { data: session } = useSession();
  const { canInstall, isOnline, triggerInstall } = usePwaInstall();
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [userOrgs, setUserOrgs] = React.useState<Array<{ id: string; name: string; role: string }>>([]);
  const [switchingOrgId, setSwitchingOrgId] = React.useState<string | null>(null);
  const menuRef = React.useRef<HTMLDivElement | null>(null);
  const activeOrgId = (session?.session as { activeOrganizationId?: string | null } | undefined)?.activeOrganizationId ?? null;
  const routeMeta = React.useMemo(() => getRouteMeta(pathname), [pathname]);

  React.useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [menuOpen]);

  React.useEffect(() => {
    if (!session?.user?.id) return;
    let active = true;
    fetch("/api/crm/me/organizations")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d?.success || !Array.isArray(d.organizations)) return;
        setUserOrgs(d.organizations);
        if (activeOrgId && typeof window !== "undefined") {
          window.localStorage.setItem("hms_last_active_org_id", activeOrgId);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [session?.user?.id, activeOrgId]);

  const clearClientTenantState = () => {
    invalidateSwrCache();
    clearServiceWorkerCaches();
    clearSavedDrafts();
    clearPageState();
    if (typeof window !== "undefined") {
      try {
        for (let i = window.localStorage.length - 1; i >= 0; i--) {
          const k = window.localStorage.key(i);
          if (k && (k.startsWith("hms_clinical_store") || k.startsWith("hms_patients_") || k.startsWith("hms_billing_"))) {
            window.localStorage.removeItem(k);
          }
        }
      } catch {
        // Ignore
      }
    }
  };

  const handleSwitchClinic = async (targetOrgId: string) => {
    if (targetOrgId === activeOrgId || switchingOrgId) return;
    setSwitchingOrgId(targetOrgId);
    try {
      await Promise.all([sendBeforeSignOut(), evaConversations.forget()]);
      await authClient.organization.setActive({ organizationId: targetOrgId });
      clearClientTenantState();
      if (typeof window !== "undefined") {
        window.localStorage.setItem("hms_last_active_org_id", targetOrgId);
        window.location.reload();
      }
    } catch {
      setSwitchingOrgId(null);
    }
  };

  const handleSignOut = async () => {
    await Promise.all([sendBeforeSignOut(), evaConversations.forget()]);
    clearClientTenantState();
    if (typeof window !== "undefined") {
      window.localStorage.removeItem("hms_last_active_user_id");
      window.localStorage.removeItem("hms_last_active_org_id");
    }
    try {
      await signOut();
    } catch {
      // Fallback
    }
    router.push("/login");
  };

  const userName = displayName || session?.user?.name || "Staff User";
  const initials = getInitials(userName);

  return (
    <header
      className="h-13 border-b border-[#C1CCD9] bg-white/95 backdrop-blur-md px-2.5 sm:px-5 flex items-center justify-between gap-2 sm:gap-4 sticky top-0 z-30 print:hidden select-none shadow-[0_1px_2px_rgba(15,23,42,0.05)]"
      data-topbar
    >
      <div className="flex items-center gap-2 sm:gap-3.5 flex-1 min-w-0">
        {onOpenMobileMenu && (
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="md:hidden p-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 shrink-0 cursor-pointer transition-colors"
            aria-label="Open navigation menu"
            title="Menu"
          >
            <Menu className="h-4 w-4" />
          </button>
        )}

        {/* Smart Clinical Route Breadcrumb */}
        <nav aria-label="Breadcrumb" className="hidden lg:flex items-center gap-1.5 text-xs min-w-0 shrink-0 pr-2 border-r border-slate-200/80">
          <span className={`h-2 w-2 rounded-full shrink-0 ${routeMeta.dotColor}`} />
          {routeMeta.parent ? (
            <>
              <Link
                href={routeMeta.parent.href}
                className="text-slate-500 hover:text-slate-900 font-medium transition-colors truncate"
              >
                {routeMeta.parent.label}
              </Link>
              <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 truncate max-w-[180px]">
                {routeMeta.label === "Eva AI" && <EvaAvatar size="xs" state="idle" interactive={false} />}
                {routeMeta.label}
              </span>
            </>
          ) : (
            <span className="font-semibold text-slate-900 truncate max-w-[200px]">
              {routeMeta.label}
            </span>
          )}
        </nav>

        {/* Smart Command Search Trigger */}
        <button
          onClick={onOpenCommand}
          className="group flex items-center gap-2 w-auto sm:w-full max-w-sm px-2.5 sm:px-3 py-1.5 rounded-xl border border-slate-200/90 bg-slate-50/80 hover:bg-white text-slate-500 text-xs hover:border-blue-300/80 hover:shadow-[0_0_0_3px_rgba(37,99,235,0.08)] transition-all duration-150 text-left cursor-pointer"
          title="Quick Search Patients & Modules (Ctrl+K)"
        >
          <Search className="h-3.5 w-3.5 text-slate-400 group-hover:text-blue-600 transition-colors shrink-0" />
          <span className="hidden sm:inline flex-1 truncate group-hover:text-slate-700 transition-colors">
            Search patients, MRD, phone, or modules...
          </span>
          <kbd className="hidden md:inline-flex items-center px-1.5 py-0.5 rounded-md bg-white border border-slate-200/90 text-[10px] font-mono font-semibold text-slate-500 shadow-2xs group-hover:border-blue-200 group-hover:text-blue-600 transition-colors">
            Ctrl+K
          </kbd>
        </button>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2.5 relative shrink-0">
        {!isOnline && (
          <span
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-semibold"
            title="Network disconnected"
          >
            <WifiOff className="h-3 w-3" />
            <span className="hidden sm:inline">Offline</span>
          </span>
        )}
        {canInstall && (
          <button
            type="button"
            onClick={() => void triggerInstall()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50/90 hover:bg-blue-100 text-blue-700 text-[11px] font-semibold transition-all cursor-pointer"
            title="Install Clinix HMS as a desktop/mobile app"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Install App</span>
          </button>
        )}
        <BranchSwitcher />
        <NotificationBell />

        {/* User Mini Profile with Sign Out Toggle */}
        <div className="relative" ref={menuRef}>
          <button
            onClick={() => setMenuOpen(!menuOpen)}
            className="flex items-center gap-2 pl-2.5 py-1 pr-1.5 rounded-xl border-l border-slate-200/80 hover:bg-slate-50 transition-colors text-left cursor-pointer"
          >
            <div className="h-7 w-7 rounded-full bg-gradient-to-br from-[#2563EB] to-indigo-600 text-white flex items-center justify-center font-bold text-[11px] shadow-xs ring-2 ring-blue-100">
              {initials}
            </div>
            <div className="hidden md:block text-left">
              <div className="text-[11px] font-semibold text-slate-900 leading-tight truncate max-w-[125px]">
                {userName}
              </div>
              <div className="text-[9px] text-slate-500 leading-tight">Staff / Consultant</div>
            </div>
            <ChevronDown className={`h-3.5 w-3.5 text-slate-400 transition-transform duration-150 ${menuOpen ? "rotate-180 text-slate-700" : ""}`} />
          </button>

          {/* Quick Dropdown Menu */}
          {menuOpen && (
            <div
              className="crm-dropdown-enter absolute right-0 top-11 w-56 bg-white border border-slate-200/90 shadow-xl shadow-slate-900/10 rounded-xl py-1.5 z-50 text-xs"
              onClick={() => setMenuOpen(false)}
            >
              <div className="px-3 py-1.5 border-b border-slate-100 text-[11px]">
                <div className="font-semibold text-slate-900 truncate">{userName}</div>
                {session?.user?.email && (
                  <div className="text-slate-400 truncate font-mono text-[10px]">
                    {session.user.email}
                  </div>
                )}
              </div>

              {userOrgs.length > 1 && (
                <>
                  <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Switch Clinic
                  </div>
                  <div className="max-h-36 overflow-y-auto">
                    {userOrgs.map((org) => {
                      const isCurrent = org.id === activeOrgId;
                      return (
                        <button
                          key={org.id}
                          type="button"
                          disabled={isCurrent || Boolean(switchingOrgId)}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleSwitchClinic(org.id);
                          }}
                          className={`w-full text-left px-3 py-1.5 text-xs flex items-center justify-between gap-2 cursor-pointer ${
                            isCurrent
                              ? "bg-blue-50/70 text-blue-700 font-semibold"
                              : "text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <span className="flex items-center gap-1.5 truncate">
                            <Building2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                            <span className="truncate">{org.name}</span>
                          </span>
                          {isCurrent && <Check className="h-3.5 w-3.5 shrink-0 text-blue-600" />}
                        </button>
                      );
                    })}
                  </div>
                  <div className="my-1 border-t border-slate-100" />
                </>
              )}

              <button
                onClick={() => router.push("/settings")}
                className="w-full text-left px-3 py-1.5 text-slate-700 hover:bg-slate-50 text-xs flex items-center gap-2 cursor-pointer"
              >
                <Settings className="h-3.5 w-3.5 text-slate-400" />
                <span>Clinic Settings</span>
              </button>

              <div className="my-1 border-t border-slate-100" />

              <button
                onClick={handleSignOut}
                className="w-full text-left px-3 py-1.5 text-rose-600 hover:bg-rose-50 text-xs flex items-center gap-2 font-medium"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
