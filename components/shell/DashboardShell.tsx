"use client";

import * as React from "react";
import { clearOldClinicData } from "@/lib/legacy-browser-data";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { AppSidebar, type ClinicBranding } from "@/components/shell/AppSidebar";
import { AppTopbar } from "@/components/shell/AppTopbar";
import { CommandPalette } from "@/components/shell/CommandPalette";
import { RouteProgressBar } from "@/components/shell/RouteProgressBar";
import { EvaLayer } from "@/components/copilot/EvaLayer";
import { EvaFloatingLauncher } from "@/components/copilot/EvaFloatingLauncher";
import { EvaAssistantProvider } from "@/components/copilot/EvaAssistantProvider";
import { evaConversations } from "@/lib/eva/conversations";
import { EvaCommandProvider } from "@/components/copilot/EvaCommandProvider";
import { EvaFormHost } from "@/components/copilot/EvaFormHost";
import { EvaVoiceDock } from "@/components/copilot/EvaVoiceDock";
import { EvaFloatingChatCard } from "@/components/copilot/EvaFloatingChatCard";
import { cn } from "@/lib/utils";
import { getPageKeyForPath, STAFF_PAGE_CATALOG } from "@/lib/staff-access";
import { useStaffAccess, type InitialStaffAccess } from "@/hooks/useStaffAccess";

interface DashboardShellProps {
  children: React.ReactNode;
  initialBranding: ClinicBranding;
  initialAccess: InitialStaffAccess | null;
}

export function DashboardShell({
  children,
  initialBranding,
  initialAccess,
}: DashboardShellProps) {
  const pathname = usePathname();
  const isDockedWorkspace =
    pathname === "/opd" ||
    pathname === "/dashboard/copilot" ||
    pathname?.startsWith("/dashboard/copilot") ||
    pathname === "/copilot";
  const [commandOpen, setCommandOpen] = React.useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);

  // Earlier versions kept clinic records in the browser. They live on the server now.
  React.useEffect(() => clearOldClinicData(), []);

  // Global Keyboard Shortcut: Ctrl+B or Cmd+B to smartly toggle navigation sidebar
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "b" || e.key === "B")) {
        const tag = document.activeElement?.tagName?.toLowerCase();
        if (tag === "input" || tag === "textarea") {
          return;
        }
        e.preventDefault();
        setSidebarCollapsed((v) => !v);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const pageKey = getPageKeyForPath(pathname);
  const isRouteAllowed =
    !initialAccess ||
    initialAccess.role === "owner" ||
    !pageKey ||
    pageKey === "notifications" ||
    initialAccess.allowedPages.includes(pageKey);

  const fallbackPage = React.useMemo(() => {
    if (!initialAccess?.allowedPages?.length) return "/dashboard";
    const first = STAFF_PAGE_CATALOG.find((p) =>
      initialAccess.allowedPages.includes(p.key)
    );
    return first?.href || "/dashboard";
  }, [initialAccess]);

  const { access: liveStaffAccess } = useStaffAccess(initialAccess);
  const evaAccess = React.useMemo(
    () =>
      liveStaffAccess
        ? {
            role: liveStaffAccess.role,
            allowedPages: liveStaffAccess.allowedPages,
            controls: liveStaffAccess.controls,
            dataScopeMode: liveStaffAccess.dataScopeMode,
            allowedBranchIds: liveStaffAccess.allowedBranchIds,
            canAccessAllClinicPatients: liveStaffAccess.canAccessAllClinicPatients,
          }
        : initialAccess
        ? {
            role: initialAccess.role,
            allowedPages: initialAccess.allowedPages,
            controls: initialAccess.controls ?? {},
            dataScopeMode: initialAccess.dataScopeMode,
            allowedBranchIds: initialAccess.allowedBranchIds,
            canAccessAllClinicPatients: initialAccess.canAccessAllClinicPatients,
          }
        : null,
    [liveStaffAccess, initialAccess]
  );
  // The server needs both the permission and the Eva AI page, so the icon does too.
  const canUseAiCopilot =
    evaAccess?.role === "owner" ||
    (evaAccess?.controls?.canUseAiCopilot !== false &&
      evaAccess?.allowedPages?.includes("copilot") !== false);

  const evaPerson = initialAccess ? `${initialAccess.clinicId}:${initialAccess.userId}` : undefined;
  // The conversation follows the person from page to page, so it is loaded once, here.
  React.useEffect(() => {
    if (!canUseAiCopilot) return;
    void evaConversations.start(evaPerson);
    return evaConversations.watch();
  }, [canUseAiCopilot, evaPerson]);

  return (
    <EvaAssistantProvider>
      <EvaCommandProvider>
    <div className="flex min-h-screen bg-[#EDF1F6] w-full overflow-x-clip min-w-0">
      <React.Suspense fallback={null}>
        <RouteProgressBar />
      </React.Suspense>
      <AppSidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        initialBranding={initialBranding}
        initialAccess={initialAccess}
      />
      <div className="flex-1 flex flex-col min-w-0 overflow-x-clip">
        <AppTopbar
          displayName={initialAccess?.displayName}
          onOpenCommand={() => setCommandOpen(true)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />
        <main
          className={cn(
            "flex-1 min-w-0 overflow-x-clip",
            isDockedWorkspace
              ? "h-[calc(100vh-3.25rem)] max-h-[calc(100vh-3.25rem)] overflow-hidden p-0 sm:p-2 flex flex-col"
              : "overflow-y-auto p-3.5 sm:p-6"
          )}
        >
          {isRouteAllowed ? (
            isDockedWorkspace ? (
              children
            ) : (
              <div key={pathname} className="crm-page-enter min-w-0">
                {children}
              </div>
            )
          ) : (
            <div className="mx-auto mt-12 max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm space-y-3">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
                <ShieldAlert className="h-6 w-6" />
              </div>
              <h2 className="text-base font-bold text-slate-900">
                Access Restricted
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Your account does not have permission to open this module. Contact your clinic administrator if you need access.
              </p>
              <Link
                href={fallbackPage}
                className="inline-flex items-center justify-center rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors"
              >
                Go to Permitted Workspace
              </Link>
            </div>
          )}
        </main>
      </div>
      <CommandPalette open={commandOpen} onOpenChange={setCommandOpen} />
      {canUseAiCopilot && (
        <>
        <EvaFormHost />
        <EvaLayer>
          <EvaVoiceDock access={evaAccess} />
          <EvaFloatingChatCard access={evaAccess} />
          <EvaFloatingLauncher />
        </EvaLayer>
        </>
      )}
    </div>
      </EvaCommandProvider>
    </EvaAssistantProvider>
  );
}
