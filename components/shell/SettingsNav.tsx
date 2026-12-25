"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Building2,
  MapPin,
  CalendarDays,
  CalendarCheck,
  UserCheck,
  BookOpen,
  Users,
  Printer,
  ChevronRight,
  Settings,
  ArrowLeft,
  Bell,
  Layers,
  FileSignature,
} from "lucide-react";
import { cn } from "@/lib/utils";

export interface SettingsTabItem {
  id: string;
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  description: string;
  badge?: string;
}

export const SETTINGS_TABS: SettingsTabItem[] = [
  {
    id: "clinic",
    label: "Clinic Profile",
    href: "/settings/clinic",
    icon: Building2,
    description: "Timezone, slot durations, WABA ID & webhook secrets",
  },
  {
    id: "billing-entities",
    label: "Billing Entities",
    href: "/settings/billing-entities",
    icon: Layers,
    description: "Sister organizations (e.g. Visual Eyez & Re Vision), logos, prefixes & GST",
  },
  {
    id: "branches",
    label: "Branches",
    href: "/settings/branches",
    icon: MapPin,
    description: "Primary & outstation branches, operating hours & WABA phones",
  },
  {
    id: "practitioners",
    label: "Practitioners",
    href: "/settings/practitioners",
    icon: UserCheck,
    description: "Practitioner branch availability matrix & specialty exclusions",
  },
  {
    id: "appointment-types",
    label: "Appointment Types",
    href: "/settings/appointment-types",
    icon: CalendarCheck,
    description: "Slot durations, post-slot buffers, branch & practitioner rules",
  },
  {
    id: "schedules",
    label: "Doctor Schedules",
    href: "/settings/schedules",
    icon: CalendarDays,
    description: "Weekly consultation shifts & slot block reservations",
  },
  {
    id: "catalog",
    label: "Master Catalog",
    href: "/settings/catalog",
    icon: BookOpen,
    description: "Prescription drug master (pg_trgm) & service tariffs",
  },
  {
    id: "team",
    label: "Staff & RBAC",
    href: "/settings/team",
    icon: Users,
    description: "Team members, roles, invitations & permissions",
  },
  {
    id: "printouts",
    label: "Printout Templates",
    href: "/settings/printouts",
    icon: Printer,
    description: "OPD, IPD, Billing & Thermal print layouts & page setup",
    badge: "Engine",
  },
  {
    id: "forms",
    label: "Consent & Follow-Up Forms",
    href: "/settings/forms",
    icon: FileSignature,
    description: "In-clinic consent templates & WhatsApp follow-up surveys with e-signature",
    badge: "Forms",
  },
  {
    id: "notifications",
    label: "WhatsApp Notifications",
    href: "/settings/notifications",
    icon: Bell,
    description: "Editable WhatsApp templates & smart event notification triggers",
  },
  {
    id: "hub",
    label: "All Settings",
    href: "/settings",
    icon: Settings,
    description: "Clinic configuration, scheduling, catalog, staff RBAC & printouts",
  },
];

interface SettingsNavProps {
  title?: string;
  description?: string;
  action?: React.ReactNode;
}

export function SettingsNav({ title, description, action }: SettingsNavProps) {
  const pathname = usePathname();
  const isHub = pathname === "/settings";

  const activeTab =
    SETTINGS_TABS.find((tab) => {
      if (tab.href === "/settings") {
        return isHub;
      }
      return pathname === tab.href || pathname.startsWith(`${tab.href}/`);
    }) || SETTINGS_TABS[SETTINGS_TABS.length - 1];

  const Icon = activeTab.icon;

  return (
    <div className="pb-4 border-b border-slate-200">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          {/* Upper Navigation Bar */}
          <div className="flex items-center gap-2 flex-wrap">
            {!isHub && (
              <Link
                href="/settings"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 hover:text-[#2563EB] hover:border-blue-300 hover:bg-blue-50/40 transition-colors shadow-2xs"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>All Settings</span>
              </Link>
            )}
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
              <Link
                href="/settings"
                className={cn(
                  "hover:text-[#2563EB] transition-colors flex items-center gap-1",
                  isHub && "text-slate-800 font-semibold"
                )}
              >
                <Settings className="h-3 w-3" />
                <span>Settings</span>
              </Link>
              {!isHub && (
                <>
                  <ChevronRight className="h-3 w-3 text-slate-400" />
                  <span className="text-slate-800 font-semibold">{activeTab.label}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-blue-50 to-indigo-50 border border-blue-200/80 text-[#2563EB] flex items-center justify-center shrink-0 shadow-2xs">
              <Icon className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight truncate">
                {title || activeTab.label}
              </h1>
              {(description || activeTab.description) && (
                <p className="text-xs text-slate-500 max-w-3xl leading-relaxed">
                  {description || activeTab.description}
                </p>
              )}
            </div>
          </div>
        </div>

        {action && <div className="shrink-0 flex items-center gap-2">{action}</div>}
      </div>

      {/* Horizontal Quick-Switch Settings Pill Strip */}
      {!isHub && (
        <div className="mt-3.5 flex items-center gap-1.5 overflow-x-auto pb-1">
          {SETTINGS_TABS.filter((t) => t.id !== "hub").map((tab) => {
            const TabIcon = tab.icon;
            const isActive =
              pathname === tab.href || pathname.startsWith(`${tab.href}/`);
            return (
              <Link
                key={tab.id}
                href={tab.href}
                className={cn(
                  "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-all duration-150 shrink-0 border",
                  isActive
                    ? "bg-[#2563EB] text-white border-[#2563EB] shadow-[0_1px_4px_rgba(37,99,235,0.28)]"
                    : "bg-white text-slate-600 border-slate-200/85 hover:border-blue-200 hover:bg-blue-50/50 hover:text-blue-700"
                )}
              >
                <TabIcon className="h-3.5 w-3.5 shrink-0" />
                <span>{tab.label}</span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
