"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  CalendarDays,
  Contact,
  Stethoscope,
  ReceiptText,
  Glasses,
  BarChart3,
  MessageSquare,
  ShieldAlert,
  Settings,
  Users2,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Bell,
  History,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { BrandLogo } from "@/components/ui/brand-logo";
import { EvaAvatar } from "@/components/copilot/EvaAvatar";
import { useStaffAccess, type InitialStaffAccess } from "@/hooks/useStaffAccess";
import { useStaffNotifications } from "@/hooks/useStaffNotifications";
import { readSwrCache, writeSwrCache } from "@/lib/client-swr";

export interface ClinicBranding {
  clinicName: string;
  clinicLogoUrl: string | null;
}

const CLINIC_BRANDING_CACHE_KEY = "clinic:branding";

const NAV_ITEMS = [
  { key: "dashboard", label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { key: "copilot", label: "Eva AI", href: "/dashboard/copilot", icon: Sparkles, badge: "AI" },
  { key: "notifications", label: "Notifications", href: "/notifications", icon: Bell },
  { key: "appointments", label: "Appointments", href: "/appointments", icon: CalendarDays },
  { key: "patients", label: "Patients", href: "/patients", icon: Contact },
  { key: "opd", label: "OPD Clinical", href: "/opd", icon: Stethoscope },
  { key: "historical_entry", label: "Historical Entry", href: "/historical-entry", icon: History, badge: "AI" },
  { key: "billing", label: "Billing & Invoicing", href: "/billing", icon: ReceiptText },
  { key: "inventory", label: "Optical Stock", href: "/inventory", icon: Glasses },
  { key: "reports", label: "Reports & Analytics", href: "/reports", icon: BarChart3 },
  { key: "whatsapp", label: "WhatsApp Alerts", href: "/whatsapp", icon: MessageSquare },
  { key: "staff", label: "Staff & Doctors", href: "/staff", icon: Users2 },
  { key: "audit_logs", label: "Audit Logs", href: "/audit-logs", icon: ShieldAlert },
  { key: "settings", label: "System Settings", href: "/settings", icon: Settings },
];

interface AppSidebarProps {
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  initialBranding?: ClinicBranding;
  initialAccess?: InitialStaffAccess | null;
}

export function AppSidebar({
  collapsed = false,
  onToggleCollapse,
  mobileOpen = false,
  onCloseMobile,
  initialBranding,
  initialAccess,
}: AppSidebarProps) {
  const pathname = usePathname();
  const { allowedPages, role: userRole, loading: accessLoading } = useStaffAccess(initialAccess);
  const { unreadCount } = useStaffNotifications({ enableStream: true });
  const [clinicName, setClinicName] = React.useState<string>(() => {
    if (initialBranding?.clinicName) return initialBranding.clinicName;
    const cached = readSwrCache<ClinicBranding>(CLINIC_BRANDING_CACHE_KEY, 60 * 60 * 1000);
    return cached?.clinicName || "Clinic EMR";
  });
  const [clinicLogoUrl, setClinicLogoUrl] = React.useState<string | null>(() => {
    if (initialBranding !== undefined) return initialBranding.clinicLogoUrl;
    const cached = readSwrCache<ClinicBranding>(CLINIC_BRANDING_CACHE_KEY, 60 * 60 * 1000);
    return cached?.clinicLogoUrl ?? null;
  });

  const loadBranding = React.useCallback(async () => {
    try {
      const res = await fetch("/api/crm/settings/clinic");
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && data.organization) {
        const nextName = data.organization.name || "Clinic EMR";
        const nextLogo = data.organization.logoUrl || null;
        setClinicName(nextName);
        setClinicLogoUrl(nextLogo);
        writeSwrCache(CLINIC_BRANDING_CACHE_KEY, {
          clinicName: nextName,
          clinicLogoUrl: nextLogo,
        });
      }
    } catch {
      // ignore branding fallback
    }
  }, []);

  React.useEffect(() => {
    if (initialBranding) {
      writeSwrCache(CLINIC_BRANDING_CACHE_KEY, initialBranding);
    } else {
      void Promise.resolve().then(() => loadBranding());
    }
    const handleUpdated = () => {
      void loadBranding();
    };
    window.addEventListener("clinic-branding-updated", handleUpdated);
    return () => {
      window.removeEventListener("clinic-branding-updated", handleUpdated);
    };
  }, [initialBranding, loadBranding]);

  const visibleNavItems = React.useMemo(() => {
    if (userRole === "owner") return NAV_ITEMS;
    if (!allowedPages) return [];
    return NAV_ITEMS.filter(
      (item) => item.key === "notifications" || allowedPages.includes(item.key)
    );
  }, [allowedPages, userRole]);

  React.useEffect(() => {
    if (!mobileOpen || !onCloseMobile) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseMobile();
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [mobileOpen, onCloseMobile]);

  const renderSidebarBody = (isMobileDrawer: boolean) => {
    const isCollapsed = isMobileDrawer ? false : collapsed;
    return (
      <>
        <div
          className={cn(
            "h-14 flex items-center border-b border-[#C1CCD9] px-3",
            isCollapsed ? "justify-center" : "justify-between"
          )}
        >
          <Link
            href="/dashboard"
            onClick={isMobileDrawer ? onCloseMobile : undefined}
            className="flex items-center gap-2.5 overflow-hidden min-w-0"
          >
            {clinicLogoUrl ? (
              <div className="h-9 w-9 rounded-lg border border-slate-200/80 bg-white flex items-center justify-center p-0.5 shrink-0 overflow-hidden shadow-2xs">
                <img
                  src={clinicLogoUrl}
                  alt={clinicName}
                  className="h-full w-full object-contain"
                />
              </div>
            ) : (
              <BrandLogo size="sm" />
            )}
            {!isCollapsed && (
              <div className="min-w-0">
                <span className="font-bold text-slate-900 leading-tight block text-sm truncate">
                  {clinicName}
                </span>
              </div>
            )}
          </Link>
          {isMobileDrawer && onCloseMobile ? (
            <button
              type="button"
              onClick={onCloseMobile}
              className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              aria-label="Close navigation menu"
            >
              <X className="h-4 w-4" />
            </button>
          ) : (
            onToggleCollapse &&
            !isCollapsed && (
              <button
                onClick={onToggleCollapse}
                className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                title="Minimize navigation panel (Ctrl+B)"
                aria-label="Minimize navigation panel"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            )
          )}
        </div>

        <nav className="flex-1 px-2 py-3 space-y-1 overflow-y-auto">
          {isCollapsed && onToggleCollapse && (
            <button
              onClick={onToggleCollapse}
              className="w-full mb-2 py-1.5 flex items-center justify-center rounded-md text-slate-500 hover:text-[#2563EB] hover:bg-blue-50 border border-slate-200 transition-colors cursor-pointer shadow-2xs"
              title="Maximize navigation panel (Ctrl+B)"
              aria-label="Maximize navigation panel"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          )}
          {accessLoading && visibleNavItems.length === 0 ? (
            <div className="space-y-1.5 px-1">
              {[1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  className={cn(
                    "h-8 rounded-lg bg-slate-100 animate-pulse",
                    isCollapsed ? "mx-auto w-8" : "w-full"
                  )}
                />
              ))}
            </div>
          ) : (
            visibleNavItems.map((item) => {
            const isDashboard = item.href === "/dashboard";
            const isSettings = item.href === "/settings";
            const isActive = isDashboard
              ? pathname === "/dashboard"
              : isSettings
              ? pathname?.startsWith("/settings")
              : pathname === item.href ||
                (item.href !== "/dashboard" && pathname?.startsWith(`${item.href}/`));
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={isMobileDrawer ? onCloseMobile : undefined}
                title={isCollapsed ? item.label : undefined}
                className={cn(
                  "flex items-center rounded-md text-xs font-medium transition-colors cursor-pointer",
                  isCollapsed ? "justify-center p-2.5" : "gap-2.5 px-2.5 py-2 sm:py-1.5",
                  isActive
                    ? "bg-[#2563EB] text-white shadow-xs font-semibold"
                    : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                )}
              >
                <div className="relative shrink-0">
                  {item.key === "copilot" ? (
                    <EvaAvatar size="xs" state="idle" interactive={false} />
                  ) : (
                    <Icon className={cn("h-4 w-4 shrink-0", isActive ? "text-white" : "text-slate-500")} />
                  )}
                  {isCollapsed && item.key === "notifications" && unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-white" />
                  )}
                </div>
                {!isCollapsed && (
                  <>
                    <span className="truncate">{item.label}</span>
                    {item.key === "notifications" && unreadCount > 0 ? (
                      <span
                        className={cn(
                          "ml-auto px-1.5 py-0.2 rounded-full text-[10px] font-bold min-w-[18px] text-center",
                          isActive
                            ? "bg-white text-blue-600"
                            : "bg-rose-600 text-white"
                        )}
                      >
                        {unreadCount > 99 ? "99+" : unreadCount}
                      </span>
                    ) : item.badge ? (
                      <span
                        className={cn(
                          "ml-auto px-1.5 py-0.2 rounded text-[10px] font-bold tracking-wider uppercase",
                          isActive
                            ? "bg-white/20 text-white"
                            : "bg-indigo-50 text-indigo-600 border border-indigo-200/60"
                        )}
                      >
                        {item.badge}
                      </span>
                    ) : null}
                  </>
                )}
              </Link>
            );
          })
          )}
        </nav>

        <div className="p-2 border-t border-[#C1CCD9] bg-slate-50/70 flex items-center justify-between">
          {isCollapsed ? (
            <button
              onClick={onToggleCollapse}
              className="w-full py-1.5 flex items-center justify-center text-slate-500 hover:text-slate-800 hover:bg-slate-200/50 rounded transition-colors cursor-pointer"
              title="Expand sidebar"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          ) : (
            <div className="w-full flex items-center justify-between text-[11px] text-slate-500 px-1">
              <span className="truncate font-medium">{clinicName}</span>
              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800 shrink-0">
                Active
              </span>
            </div>
          )}
        </div>
      </>
    );
  };

  return (
    <>
      <aside
        className={cn(
          "hidden md:flex md:sticky md:top-0 md:self-start md:h-dvh border-r border-[#C1CCD9] bg-white flex-col shrink-0 transition-all duration-200 print:hidden select-none z-20",
          collapsed ? "w-16" : "w-64"
        )}
        data-sidebar
      >
        {renderSidebarBody(false)}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex print:hidden" data-sidebar-mobile>
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 w-64 max-w-[82vw] h-full bg-white border-r border-[#C1CCD9] flex flex-col shadow-2xl select-none">
            {renderSidebarBody(true)}
          </aside>
        </div>
      )}
    </>
  );
}
