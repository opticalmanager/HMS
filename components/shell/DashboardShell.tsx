"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { AppSidebar, type ClinicBranding } from "@/components/shell/AppSidebar";
import { AppTopbar } from "@/components/shell/AppTopbar";
import { CommandPalette } from "@/components/shell/CommandPalette";
import { cn } from "@/lib/utils";
import type { InitialStaffAccess } from "@/hooks/useStaffAccess";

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

  return (
    <div className="flex min-h-screen bg-[#F6F7F9] w-full overflow-x-hidden min-w-0">
      <AppSidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        initialBranding={initialBranding}
        initialAccess={initialAccess}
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
          {children}
        </main>
      </div>
      <CommandPalette open={commandOpen} onOpenChange={setCommandOpen} />
    </div>
  );
}
