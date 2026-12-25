"use client";

import * as React from "react";
import Link from "next/link";
import {
  Building2,
  Printer,
  CalendarDays,
  CalendarCheck,
  UserCheck,
  MapPin,
  BookOpen,
  Users,
  ArrowUpRight,
  Search,
  LayoutDashboard,
  Bell,
  FileSignature,
  LayoutGrid,
} from "lucide-react";
import { SettingsNav } from "@/components/shell/SettingsNav";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

interface SettingCardItem {
  id: string;
  title: string;
  description: string;
  href: string;
  category: "Clinic & Infrastructure" | "Clinical Operations" | "Catalog & Access";
  tag: string;
  cta: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: {
    iconBg: string;
    iconHoverBg: string;
    titleHover: string;
    ctaText: string;
    borderHover: string;
  };
  badge?: string;
}

const SETTING_CARDS: SettingCardItem[] = [
  {
    id: "clinic",
    title: "Clinic Profile",
    description:
      "Clinic name, branding logo, operating timezone, default slot duration, WhatsApp WABA ID, and webhook secrets.",
    href: "/settings/clinic",
    category: "Clinic & Infrastructure",
    tag: "Operating Profile",
    cta: "Configure",
    icon: Building2,
    accent: {
      iconBg: "bg-blue-50 text-[#2563EB]",
      iconHoverBg: "group-hover:bg-[#2563EB] group-hover:text-white",
      titleHover: "group-hover:text-[#2563EB]",
      ctaText: "text-[#2563EB]",
      borderHover: "hover:border-blue-300",
    },
  },
  {
    id: "branches",
    title: "Branches & Hours",
    description:
      "Primary & outstation clinic centres, branch GSTIN & address details, operating hours, and booking windows.",
    href: "/settings/branches",
    category: "Clinic & Infrastructure",
    tag: "Multi-Branch Setup",
    cta: "Manage",
    icon: MapPin,
    accent: {
      iconBg: "bg-sky-50 text-sky-600",
      iconHoverBg: "group-hover:bg-sky-600 group-hover:text-white",
      titleHover: "group-hover:text-sky-600",
      ctaText: "text-sky-600",
      borderHover: "hover:border-sky-300",
    },
  },
  {
    id: "printouts",
    title: "Printout Templates",
    description:
      "OPD prescriptions, billing invoices, consent forms & thermal receipts with custom margins, headers, and live preview.",
    href: "/settings/printouts",
    category: "Clinic & Infrastructure",
    tag: "Print Studio",
    cta: "Open Studio",
    icon: Printer,
    badge: "Studio",
    accent: {
      iconBg: "bg-indigo-50 text-indigo-600",
      iconHoverBg: "group-hover:bg-indigo-600 group-hover:text-white",
      titleHover: "group-hover:text-indigo-600",
      ctaText: "text-indigo-600",
      borderHover: "hover:border-indigo-300",
    },
  },
  {
    id: "forms",
    title: "Consent & Follow-Up Forms",
    description:
      "Manage 7 in-clinic informed consent forms and 6 post-visit follow-up survey templates (WhatsApp e-sign).",
    href: "/settings/forms",
    category: "Clinic & Infrastructure",
    tag: "Digital Signatures",
    cta: "Manage Forms",
    icon: FileSignature,
    badge: "e-Sign",
    accent: {
      iconBg: "bg-blue-50 text-blue-600",
      iconHoverBg: "group-hover:bg-blue-600 group-hover:text-white",
      titleHover: "group-hover:text-blue-600",
      ctaText: "text-blue-600",
      borderHover: "hover:border-blue-300",
    },
  },
  {
    id: "notifications",
    title: "WhatsApp Notifications",
    description:
      "Customize WhatsApp message templates with dynamic variables and configure smart event triggers for bookings, updates, Rx & billing.",
    href: "/settings/notifications",
    category: "Clinic & Infrastructure",
    tag: "Templates & Triggers",
    cta: "Configure",
    icon: Bell,
    badge: "WhatsApp",
    accent: {
      iconBg: "bg-emerald-50 text-emerald-600",
      iconHoverBg: "group-hover:bg-emerald-600 group-hover:text-white",
      titleHover: "group-hover:text-emerald-600",
      ctaText: "text-emerald-600",
      borderHover: "hover:border-emerald-300",
    },
  },
  {
    id: "practitioners",
    title: "Practitioners Matrix",
    description:
      "Doctor-to-branch location assignments, advance notice windows, and specialty or centre exclusions.",
    href: "/settings/practitioners",
    category: "Clinical Operations",
    tag: "Location Matrix",
    cta: "Configure",
    icon: UserCheck,
    accent: {
      iconBg: "bg-teal-50 text-teal-600",
      iconHoverBg: "group-hover:bg-teal-600 group-hover:text-white",
      titleHover: "group-hover:text-teal-600",
      ctaText: "text-teal-600",
      borderHover: "hover:border-teal-300",
    },
  },
  {
    id: "appointment-types",
    title: "Appointment Types",
    description:
      "Consultancy & follow-up service types, slot durations, post-slot buffers, and referral rules.",
    href: "/settings/appointment-types",
    category: "Clinical Operations",
    tag: "SOP Rule Matrix",
    cta: "Manage",
    icon: CalendarCheck,
    accent: {
      iconBg: "bg-violet-50 text-violet-600",
      iconHoverBg: "group-hover:bg-violet-600 group-hover:text-white",
      titleHover: "group-hover:text-violet-600",
      ctaText: "text-violet-600",
      borderHover: "hover:border-violet-300",
    },
  },
  {
    id: "schedules",
    title: "Doctor Schedules",
    description:
      "Weekly consultation shifts, slot intervals, holiday calendars, and date-wise leave or slot blocks.",
    href: "/settings/schedules",
    category: "Clinical Operations",
    tag: "Shift & Block Rules",
    cta: "Manage",
    icon: CalendarDays,
    accent: {
      iconBg: "bg-emerald-50 text-emerald-600",
      iconHoverBg: "group-hover:bg-emerald-600 group-hover:text-white",
      titleHover: "group-hover:text-emerald-600",
      ctaText: "text-emerald-600",
      borderHover: "hover:border-emerald-300",
    },
  },
  {
    id: "therapy-slots",
    title: "Therapy Slots & Stations",
    description:
      "Daily therapy window (9:40 AM – 6:45 PM), adjustable 45–60 min slots, and parallel S1–S6+ stations per branch.",
    href: "/settings/therapy-slots",
    category: "Clinical Operations",
    tag: "Stations S1–S6+",
    cta: "Configure",
    icon: LayoutGrid,
    accent: {
      iconBg: "bg-cyan-50 text-cyan-600",
      iconHoverBg: "group-hover:bg-cyan-600 group-hover:text-white",
      titleHover: "group-hover:text-cyan-600",
      ctaText: "text-cyan-600",
      borderHover: "hover:border-cyan-300",
    },
  },
  {
    id: "catalog",
    title: "Master Catalog",
    description:
      "Clinic prescription drug formulary, optical/procedure service tariffs, and standard GST billing rates.",
    href: "/settings/catalog",
    category: "Catalog & Access",
    tag: "Formulary & Tariffs",
    cta: "Browse",
    icon: BookOpen,
    accent: {
      iconBg: "bg-purple-50 text-purple-600",
      iconHoverBg: "group-hover:bg-purple-600 group-hover:text-white",
      titleHover: "group-hover:text-purple-600",
      ctaText: "text-purple-600",
      borderHover: "hover:border-purple-300",
    },
  },
  {
    id: "team",
    title: "Staff & Team RBAC",
    description:
      "Staff accounts, role assignments, branch data scope, and page-level access controls.",
    href: "/settings/team",
    category: "Catalog & Access",
    tag: "Access Control",
    cta: "Manage",
    icon: Users,
    accent: {
      iconBg: "bg-amber-50 text-amber-600",
      iconHoverBg: "group-hover:bg-amber-600 group-hover:text-white",
      titleHover: "group-hover:text-amber-600",
      ctaText: "text-amber-600",
      borderHover: "hover:border-amber-300",
    },
  },
];

const CATEGORIES: Array<SettingCardItem["category"]> = [
  "Clinic & Infrastructure",
  "Clinical Operations",
  "Catalog & Access",
];

export default function SettingsPage() {
  const [searchQuery, setSearchQuery] = React.useState("");

  const filteredCards = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return SETTING_CARDS;
    return SETTING_CARDS.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        c.tag.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-8">
      <SettingsNav
        title="Clinic Settings & Configuration"
        description="Select a module below to configure clinic operations, doctor schedules, catalog tariffs, team RBAC, or printout layouts."
        action={
          <div className="flex items-center gap-2">
            <div className="relative w-56 sm:w-64">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter settings..."
                className="h-8 pl-8 text-xs bg-white border-slate-200"
              />
            </div>
            <Link
              href="/dashboard"
              className="hidden sm:inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:text-[#2563EB] hover:border-blue-300 transition-colors shadow-2xs"
            >
              <LayoutDashboard className="h-3.5 w-3.5" />
              <span>Dashboard</span>
            </Link>
          </div>
        }
      />

      {filteredCards.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-800">
            No settings matched &ldquo;{searchQuery}&rdquo;
          </p>
          <p className="text-xs text-slate-500">
            Try searching for clinic, branches, schedules, catalog, staff, or printouts.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {CATEGORIES.map((category) => {
            const items = filteredCards.filter((c) => c.category === category);
            if (items.length === 0) return null;

            return (
              <section key={category} className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    {category}
                  </h2>
                  <span className="text-[11px] text-slate-400 font-medium">
                    {items.length} {items.length === 1 ? "module" : "modules"}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.id}
                        href={item.href}
                        className={cn(
                          "group p-4 rounded-xl border border-slate-200 bg-white hover:shadow-md transition-all text-left flex flex-col justify-between",
                          item.accent.borderHover
                        )}
                      >
                        <div>
                          <div className="flex items-center justify-between mb-3">
                            <div
                              className={cn(
                                "h-9 w-9 rounded-lg flex items-center justify-center transition-colors",
                                item.accent.iconBg,
                                item.accent.iconHoverBg
                              )}
                            >
                              <Icon className="h-4.5 w-4.5" />
                            </div>
                            <ArrowUpRight
                              className={cn(
                                "h-4 w-4 text-slate-400 transition-all group-hover:translate-x-0.5 group-hover:-translate-y-0.5",
                                item.accent.titleHover
                              )}
                            />
                          </div>

                          <div className="flex items-center gap-2">
                            <h3
                              className={cn(
                                "text-sm font-bold text-slate-900 transition-colors",
                                item.accent.titleHover
                              )}
                            >
                              {item.title}
                            </h3>
                            {item.badge && (
                              <Badge
                                variant="outline"
                                className="text-[10px] font-semibold bg-indigo-50 text-indigo-700 border-indigo-200 px-1.5 py-0"
                              >
                                {item.badge}
                              </Badge>
                            )}
                          </div>

                          <p className="text-xs text-slate-500 mt-1.5 leading-relaxed line-clamp-2">
                            {item.description}
                          </p>
                        </div>

                        <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px]">
                          <span className="text-slate-400 font-medium">{item.tag}</span>
                          <span className={cn("font-semibold", item.accent.ctaText)}>
                            {item.cta} &rarr;
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
