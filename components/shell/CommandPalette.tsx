"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useActiveBranch } from "@/hooks/useActiveBranch";
import {
  Search,
  User,
  Calendar,
  Stethoscope,
  Receipt,
  Pill,
  Building2,
  CalendarDays,
  CalendarRange,
  BookOpen,
  Users,
  Printer,
  Settings,
  Sparkles,
  MapPin,
  UserCheck,
  CalendarCheck,
  Clock,
  ArrowRight,
  Loader2,
  BarChart3,
  MessageSquare,
  History,
} from "lucide-react";

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface QuickActionItem {
  label: string;
  desc: string;
  href: string;
  category: "Clinical" | "Operations" | "Settings";
  accent: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface PatientHit {
  id: string;
  fullName: string;
  uhid?: string | null;
  phone?: string | null;
  gender?: string | null;
  age?: number | null;
}

const QUICK_ACTIONS: QuickActionItem[] = [
  { label: "Eva AI", desc: "Voice dictation, HITL draft Rx, grounded bill & CRM chat", href: "/dashboard/copilot", category: "Clinical", accent: "bg-sky-50 text-sky-600 group-data-[active=true]:bg-sky-600 group-data-[active=true]:text-white", icon: Sparkles },
  { label: "OPD Clinical Console", desc: "Consultations, vitals, workups & e-prescriptions", href: "/opd", category: "Clinical", accent: "bg-teal-50 text-teal-600 group-data-[active=true]:bg-teal-600 group-data-[active=true]:text-white", icon: Stethoscope },
  { label: "Historical Entry & AI Scan", desc: "Scan physical files with AI & digitize backdated OPD records", href: "/historical-entry", category: "Clinical", accent: "bg-blue-50 text-blue-600 group-data-[active=true]:bg-blue-600 group-data-[active=true]:text-white", icon: History },
  { label: "Patients Directory & Records", desc: "Search all clinic patients, clinical history & WhatsApp", href: "/patients", category: "Clinical", accent: "bg-emerald-50 text-emerald-600 group-data-[active=true]:bg-emerald-600 group-data-[active=true]:text-white", icon: Users },
  { label: "Book Patient Appointment", desc: "Doctor slots, queue board & token allocation", href: "/appointments", category: "Operations", accent: "bg-blue-50 text-blue-600 group-data-[active=true]:bg-blue-600 group-data-[active=true]:text-white", icon: Calendar },
  { label: "Enquiries & Callback SLAs", desc: "Log IVR/WhatsApp/walk-in enquiry tickets & callbacks", href: "/appointments?tab=enquiries", category: "Operations", accent: "bg-blue-50 text-blue-600 group-data-[active=true]:bg-blue-600 group-data-[active=true]:text-white", icon: CalendarCheck },
  { label: "Waitlist Auto-Cascade Queue", desc: "Branch waitlist, 2h YES offers & lifecycle sweep", href: "/appointments?tab=waitlist", category: "Operations", accent: "bg-sky-50 text-sky-600 group-data-[active=true]:bg-sky-600 group-data-[active=true]:text-white", icon: Clock },
  { label: "Therapy Plans & Care Packages", desc: "Multi-session therapy plans, session progress & package billing", href: "/therapy-plans", category: "Operations", accent: "bg-indigo-50 text-indigo-600 group-data-[active=true]:bg-indigo-600 group-data-[active=true]:text-white", icon: CalendarRange },
  { label: "Billing & Cash Counter", desc: "OPD/IPD invoices, payments & thermal receipts", href: "/billing", category: "Operations", accent: "bg-indigo-50 text-indigo-600 group-data-[active=true]:bg-indigo-600 group-data-[active=true]:text-white", icon: Receipt },
  { label: "Optical Stock & Inventory", desc: "Frames, lenses, contact lenses, batches & reorder alerts", href: "/inventory", category: "Operations", accent: "bg-amber-50 text-amber-600 group-data-[active=true]:bg-amber-600 group-data-[active=true]:text-white", icon: Pill },
  { label: "Analytics & Reports", desc: "Revenue, doctor productivity & patient footfall reports", href: "/reports", category: "Operations", accent: "bg-sky-50 text-sky-600 group-data-[active=true]:bg-sky-600 group-data-[active=true]:text-white", icon: BarChart3 },
  { label: "WhatsApp Outbox", desc: "Message delivery status, reminders & manual dispatches", href: "/whatsapp", category: "Operations", accent: "bg-emerald-50 text-emerald-600 group-data-[active=true]:bg-emerald-600 group-data-[active=true]:text-white", icon: MessageSquare },
  { label: "Clinic Profile & AI Settings", desc: "Timezone, slot durations, WABA ID & webhook secrets", href: "/settings/clinic", category: "Settings", accent: "bg-slate-100 text-slate-600 group-data-[active=true]:bg-slate-800 group-data-[active=true]:text-white", icon: Building2 },
  { label: "Branches & Operating Hours", desc: "Primary & outstation branches, WABA phones & windows", href: "/settings/branches", category: "Settings", accent: "bg-slate-100 text-slate-600 group-data-[active=true]:bg-slate-800 group-data-[active=true]:text-white", icon: MapPin },
  { label: "Practitioners & Branch Matrix", desc: "Doctor locations, specialty exclusions & advance rules", href: "/settings/practitioners", category: "Settings", accent: "bg-slate-100 text-slate-600 group-data-[active=true]:bg-slate-800 group-data-[active=true]:text-white", icon: UserCheck },
  { label: "Appointment Types & Durations", desc: "Slot durations, post-slot buffers & eligibility", href: "/settings/appointment-types", category: "Settings", accent: "bg-slate-100 text-slate-600 group-data-[active=true]:bg-slate-800 group-data-[active=true]:text-white", icon: CalendarCheck },
  { label: "Doctor Schedules & Blocks", desc: "Weekly consultation shifts, slot durations & leave blocks", href: "/settings/schedules", category: "Settings", accent: "bg-slate-100 text-slate-600 group-data-[active=true]:bg-slate-800 group-data-[active=true]:text-white", icon: CalendarDays },
  { label: "Master Catalog & Tariffs", desc: "Prescription drug master (pg_trgm) & service pricing", href: "/settings/catalog", category: "Settings", accent: "bg-slate-100 text-slate-600 group-data-[active=true]:bg-slate-800 group-data-[active=true]:text-white", icon: BookOpen },
  { label: "Staff & Team Roles (RBAC)", desc: "Invite members, manage doctor/admin roles & permissions", href: "/settings/team", category: "Settings", accent: "bg-slate-100 text-slate-600 group-data-[active=true]:bg-slate-800 group-data-[active=true]:text-white", icon: Users },
  { label: "Printout Templates & Layouts", desc: "OPD, IPD, Billing & Thermal print settings & live previews", href: "/settings/printouts", category: "Settings", accent: "bg-slate-100 text-slate-600 group-data-[active=true]:bg-slate-800 group-data-[active=true]:text-white", icon: Printer },
  { label: "System Settings & Letterhead", desc: "Hospital branding, letterhead designer & sequences", href: "/settings", category: "Settings", accent: "bg-slate-100 text-slate-600 group-data-[active=true]:bg-slate-800 group-data-[active=true]:text-white", icon: Settings },
];

export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const router = useRouter();
  const { activeBranchId } = useActiveBranch();
  const [query, setQuery] = React.useState("");
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [patientHits, setPatientHits] = React.useState<PatientHit[]>([]);
  const [searchingPatients, setSearchingPatients] = React.useState(false);

  const handleOpenChange = React.useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) {
        setQuery("");
        setActiveIndex(0);
        setPatientHits([]);
        setSearchingPatients(false);
      }
      onOpenChange(nextOpen);
    },
    [onOpenChange]
  );

  const navigate = React.useCallback(
    (href: string) => {
      handleOpenChange(false);
      router.push(href);
    },
    [handleOpenChange, router]
  );

  const handleQueryChange = (nextValue: string) => {
    setQuery(nextValue);
    setActiveIndex(0);
    if (nextValue.trim().length < 2) {
      setPatientHits([]);
      setSearchingPatients(false);
    }
  };

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        handleOpenChange(!open);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, handleOpenChange]);

  // Debounced live patient lookup when query >= 2 chars
  React.useEffect(() => {
    const trimmed = query.trim();
    if (!open || trimmed.length < 2) {
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setSearchingPatients(true);
      const branchQs = activeBranchId ? `&branchId=${encodeURIComponent(activeBranchId)}` : "";
      fetch(`/api/crm/patients?q=${encodeURIComponent(trimmed)}&limit=5${branchQs}`, {
        signal: controller.signal,
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.success && Array.isArray(d.patients)) {
            setPatientHits(
              d.patients.slice(0, 5).map((p: Record<string, unknown>) => ({
                id: String(p.id),
                fullName: String(p.fullName || p.name || "Patient"),
                uhid: p.uhid ? String(p.uhid) : null,
                phone: p.phone ? String(p.phone) : null,
                gender: p.gender ? String(p.gender) : null,
                age: typeof p.age === "number" ? p.age : null,
              }))
            );
          } else {
            setPatientHits([]);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) setPatientHits([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearchingPatients(false);
        });
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, open, activeBranchId]);

  const filteredActions = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return QUICK_ACTIONS;
    return QUICK_ACTIONS.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        a.desc.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
    );
  }, [query]);

  // Unified flat list for ↑/↓/Enter keyboard navigation
  const allItems = React.useMemo(() => {
    const patients = patientHits.map((p) => ({
      key: `patient-${p.id}`,
      href: `/patients/${p.id}`,
      kind: "patient" as const,
      patient: p,
    }));
    const actions = filteredActions.map((a) => ({
      key: `action-${a.href}`,
      href: a.href,
      kind: "action" as const,
      action: a,
    }));
    return [...patients, ...actions];
  }, [patientHits, filteredActions]);

  const safeActiveIndex =
    allItems.length === 0 ? 0 : Math.min(activeIndex, allItems.length - 1);

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (allItems.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % allItems.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + allItems.length) % allItems.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const selected = allItems[safeActiveIndex];
      if (selected) navigate(selected.href);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-xl p-0 gap-0 overflow-hidden rounded-2xl border-slate-200/90 shadow-2xl">
        <DialogHeader className="px-4 py-3 border-b border-slate-100 flex-row items-center gap-3 space-y-0 bg-slate-50/50">
          <DialogTitle className="sr-only">Quick Command Search</DialogTitle>
          {searchingPatients ? (
            <Loader2 className="h-4.5 w-4.5 text-blue-600 animate-spin shrink-0" />
          ) : (
            <Search className="h-4.5 w-4.5 text-blue-600 shrink-0" />
          )}
          <Input
            value={query}
            onChange={(e) => handleQueryChange(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Search patient name, UHID, phone, or jump to any module..."
            className="border-0 bg-transparent shadow-none focus-visible:ring-0 text-sm h-9 px-0 placeholder:text-slate-400"
            autoFocus
          />
          <kbd className="hidden sm:inline-flex px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-mono text-slate-400 shrink-0">
            ESC
          </kbd>
        </DialogHeader>

        <div className="max-h-[380px] overflow-y-auto p-2 space-y-2">
          {/* Live Patient Matches */}
          {patientHits.length > 0 && (
            <div className="space-y-0.5">
              <div className="px-3 py-1 text-[10px] font-bold text-emerald-600 uppercase tracking-wider flex items-center justify-between">
                <span>Matching Patients</span>
                <span className="text-slate-400 font-normal normal-case">{patientHits.length} found</span>
              </div>
              {patientHits.map((p, idx) => {
                const isActive = safeActiveIndex === idx;
                return (
                  <button
                    key={p.id}
                    type="button"
                    data-active={isActive}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => navigate(`/patients/${p.id}`)}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl transition-colors text-left group cursor-pointer ${
                      isActive ? "bg-emerald-50/80 ring-1 ring-emerald-200/80" : "hover:bg-slate-50"
                    }`}
                  >
                    <div className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                      isActive ? "bg-emerald-600 text-white" : "bg-emerald-50 text-emerald-600"
                    }`}>
                      <User className="h-4 w-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-semibold text-slate-900 leading-tight truncate">
                        {p.fullName}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate flex items-center gap-2">
                        {p.uhid && <span className="font-mono text-slate-600">{p.uhid}</span>}
                        {p.phone && <span>{p.phone}</span>}
                        {p.gender && <span>{p.gender}{p.age ? `, ${p.age}y` : ""}</span>}
                      </div>
                    </div>
                    <ArrowRight className={`h-3.5 w-3.5 shrink-0 transition-transform ${isActive ? "text-emerald-600 translate-x-0.5" : "text-slate-300"}`} />
                  </button>
                );
              })}
            </div>
          )}

          {/* Module Quick Navigation */}
          <div className="space-y-0.5">
            <div className="px-3 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              Quick Navigation
            </div>
            {filteredActions.length === 0 && patientHits.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                {searchingPatients ? "Searching patients..." : "No matching clinical modules or patients found."}
              </div>
            ) : (
              filteredActions.map((item, idx) => {
                const flatIdx = patientHits.length + idx;
                const isActive = safeActiveIndex === flatIdx;
                const Icon = item.icon;
                return (
                  <button
                    key={item.href}
                    type="button"
                    data-active={isActive}
                    onMouseEnter={() => setActiveIndex(flatIdx)}
                    onClick={() => navigate(item.href)}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl transition-colors text-left group cursor-pointer ${
                      isActive ? "bg-blue-50/75 ring-1 ring-blue-200/70" : "hover:bg-slate-50"
                    }`}
                  >
                    <div className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${item.accent}`}>
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-semibold text-slate-900 leading-tight flex items-center gap-2">
                        <span className="truncate">{item.label}</span>
                        <span className="text-[9px] font-semibold uppercase tracking-wider px-1.5 py-0.2 rounded bg-slate-100 text-slate-500">
                          {item.category}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 truncate mt-0.5">{item.desc}</div>
                    </div>
                    <ArrowRight className={`h-3.5 w-3.5 shrink-0 transition-transform ${isActive ? "text-blue-600 translate-x-0.5" : "text-slate-300"}`} />
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/80 flex items-center justify-between text-[11px] text-slate-500">
          <span className="flex items-center gap-2">
            <span><kbd className="px-1 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px]">↑</kbd> <kbd className="px-1 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px]">↓</kbd> Navigate</span>
            <span><kbd className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px]">Enter</kbd> Open</span>
          </span>
          <span className="text-[10px] text-slate-400">Live Patient + Module Search</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
