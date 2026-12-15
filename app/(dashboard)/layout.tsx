"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { ShieldAlert, ArrowRight } from "lucide-react";
import { AppSidebar } from "@/components/shell/AppSidebar";
import { AppTopbar } from "@/components/shell/AppTopbar";
import { CommandPalette } from "@/components/shell/CommandPalette";
import { useStaffAccess } from "@/hooks/useStaffAccess";
import { getPageKeyForPath, getDefaultHrefForAccess } from "@/lib/staff-access";
import { cn } from "@/lib/utils";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { role, allowedPages, loading: accessLoading } = useStaffAccess();

  const currentPageKey = React.useMemo(() => getPageKeyForPath(pathname), [pathname]);
  const isPageBlocked =
    !accessLoading &&
    role !== null &&
    role !== "owner" &&
    currentPageKey !== null &&
    allowedPages !== null &&
    !allowedPages.includes(currentPageKey);

  const fallbackHref = React.useMemo(
    () => getDefaultHrefForAccess(allowedPages, role),
    [allowedPages, role]
  );

  React.useEffect(() => {
    if (isPageBlocked && fallbackHref && fallbackHref !== pathname) {
      router.replace(fallbackHref);
    }
  }, [isPageBlocked, fallbackHref, pathname, router]);

  const isDockedWorkspace =
    pathname === "/opd" ||
    pathname === "/dashboard/copilot" ||
    pathname?.startsWith("/dashboard/copilot") ||
    pathname === "/copilot";
  const [commandOpen, setCommandOpen] = React.useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);

  // Global Keyboard Shortcut: Ctrl+B or Cmd+B to smartly toggle navigation sidebar
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "b" || e.key === "B")) {
        // Do not intercept if actively typing in an input or textarea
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

  return (
    <div className="flex min-h-screen bg-[#F6F7F9] w-full overflow-x-hidden min-w-0">
      <AppSidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />
      <div className="flex-1 flex flex-col min-w-0 overflow-x-hidden">
        <AppTopbar
          onOpenCommand={() => setCommandOpen(true)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />
        <main
          className={cn(
            "flex-1 min-w-0 overflow-x-hidden",
            isDockedWorkspace
              ? "h-[calc(100vh-3.5rem)] max-h-[calc(100vh-3.5rem)] overflow-hidden p-0 sm:p-2 flex flex-col"
              : "overflow-y-auto p-3 sm:p-6"
          )}
        >
          {isPageBlocked ? (
            <div className="flex items-center justify-center min-h-[60vh] p-6">
              <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 text-center shadow-sm space-y-3">
                <div className="mx-auto h-11 w-11 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center">
                  <ShieldAlert className="h-5 w-5" />
                </div>
                <h2 className="text-base font-bold text-slate-900">Access Restricted</h2>
                <p className="text-xs text-slate-500">
                  Your role does not have permission to view this page. Contact your clinic administrator if you need access.
                </p>
                {fallbackHref && (
                  <button
                    type="button"
                    onClick={() => router.replace(fallbackHref)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2563EB] text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
                  >
                    <span>Go to Permitted Workspace</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ) : (
            children
          )}
        </main>
      </div>
      <CommandPalette open={commandOpen} onOpenChange={setCommandOpen} />
    </div>
  );
}
