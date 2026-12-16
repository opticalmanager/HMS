"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Search, User, LogOut, ChevronDown, Settings, Menu, Download, WifiOff, Building2, Check } from "lucide-react";
import { useSession, signOut, authClient } from "@/lib/auth-client";
import { invalidateSwrCache } from "@/lib/client-swr";
import { BranchSwitcher } from "@/components/layout/BranchSwitcher";
import { usePwaInstall, clearServiceWorkerCaches } from "@/components/pwa/PwaProvider";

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
  const { data: session } = useSession();
  const { canInstall, isOnline, triggerInstall } = usePwaInstall();
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [userOrgs, setUserOrgs] = React.useState<Array<{ id: string; name: string; role: string }>>([]);
  const [switchingOrgId, setSwitchingOrgId] = React.useState<string | null>(null);
  const activeOrgId = (session?.session as { activeOrganizationId?: string | null } | undefined)?.activeOrganizationId ?? null;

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

  return (
    <header
      className="h-12 border-b border-slate-200 bg-white px-2.5 sm:px-4 flex items-center justify-between gap-2 sm:gap-4 sticky top-0 z-30 print:hidden select-none"
      data-topbar
    >
      <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0 max-w-xl">
        {onOpenMobileMenu && (
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="md:hidden p-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 shrink-0 cursor-pointer"
            aria-label="Open navigation menu"
            title="Menu"
          >
            <Menu className="h-4 w-4" />
          </button>
        )}
        <button
          onClick={onOpenCommand}
          className="flex items-center gap-2 w-auto sm:w-full max-w-md px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-lg border border-slate-200 bg-slate-50 text-slate-500 text-xs hover:border-slate-300 transition-colors text-left"
          title="Quick Search (Ctrl+K)"
        >
          <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          <span className="hidden sm:inline flex-1 truncate">Search patient UHID, phone, or doctor...</span>
          <kbd className="hidden md:inline-block px-1.5 py-0.2 rounded bg-white border border-slate-200 text-[10px] font-mono font-medium shadow-2xs">
            Ctrl+K
          </kbd>
        </button>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-3 relative shrink-0">
        {!isOnline && (
          <span
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-semibold"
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
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-semibold transition-colors cursor-pointer"
            title="Install Clinix HMS as a desktop/mobile app"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Install App</span>
          </button>
        )}
        <BranchSwitcher />

        {/* User Mini Profile with Sign Out Toggle */}
        <div className="relative">
          <button
            onClick={() => setMenuOpen(!menuOpen)}
            className="flex items-center gap-2 pl-2 border-l border-slate-200 hover:opacity-80 transition-opacity text-left cursor-pointer"
          >
            <div className="h-7 w-7 rounded-full bg-blue-100 text-[#2563EB] flex items-center justify-center font-bold text-xs">
              <User className="h-3.5 w-3.5" />
            </div>
            <div className="hidden md:block text-left">
              <div className="text-[11px] font-semibold text-slate-900 leading-tight truncate max-w-[120px]">
                {userName}
              </div>
              <div className="text-[9px] text-slate-500 leading-tight">Staff / Consultant</div>
            </div>
            <ChevronDown className="h-3 w-3 text-slate-400 ml-0.5" />
          </button>

          {/* Quick Dropdown Menu */}
          {menuOpen && (
            <div
              className="absolute right-0 top-10 w-48 bg-white border border-slate-200 shadow-lg rounded-lg py-1.5 z-50 text-xs"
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
