"use client";

import * as React from "react";
import {
  Search,
  X,
  Phone,
  Video,
  User,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Users,
  FileText,
  Pill,
  Activity,
  AlertTriangle,
  BellRing,
  Loader2,
  Maximize2,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { getLocalDateStr } from "@/utils/appointment-time";
import { OPD_WORKUP_META, type OpdWorkupReason } from "@/lib/validations/opd-workup";
import type { Appointment } from "@/types/hms";

interface SidebarHistorySnapshot {
  loaded: boolean;
  error?: string;
  patient?: {
    age?: number | null;
    gender?: string | null;
    address?: string | null;
    city?: string | null;
    bloodGroup?: string | null;
    allergies?: string[] | null;
  } | null;
  consultations: Array<{
    id: string;
    consultationDate: string;
    workupReason: string;
    chiefComplaints?: string[] | null;
    diagnoses?: Array<{ description: string }> | null;
    workupDataJson?: Record<string, unknown> | null;
  }>;
  prescriptions: Array<{
    id: string;
    createdAt: string;
    diagnosis?: string | null;
    itemsJson?: Array<{
      brandName?: string;
      dosage?: string;
      durationDays?: number;
    }> | null;
  }>;
  carePlans: Array<{
    id: string;
    planName?: string | null;
    status: string;
    completedSessions?: number | null;
    totalSessions?: number | null;
    therapiesJson?: Array<{ therapyName?: string }> | null;
  }>;
  appointmentsCount: number;
}

interface OpdPatientQueueDrawerProps {
  queue: Appointment[];
  activeAppointmentId?: string;
  onSelectAppointment: (appointment: Appointment) => void;
  onCallToCabin?: (appointment: Appointment) => void;
  callingAppointmentId?: string | null;
  onViewFullProfile?: (patientId: string, appointment: Appointment) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  selectedDate: string;
  onDateChange: (date: string) => void;
}

export function OpdPatientQueueDrawer({
  queue,
  activeAppointmentId,
  onSelectAppointment,
  onCallToCabin,
  callingAppointmentId,
  onViewFullProfile,
  collapsed,
  onToggleCollapse,
  selectedDate,
  onDateChange,
}: OpdPatientQueueDrawerProps) {
  const [consultMode, setConsultMode] = React.useState<"walk_in" | "teleconsult">("walk_in");
  const [queueFilter, setQueueFilter] = React.useState<"arrived_today" | "today_all" | "all">(
    "arrived_today"
  );
  const [search, setSearch] = React.useState("");
  const [isDesktop, setIsDesktop] = React.useState<boolean | null>(null);
  const [expandedApptId, setExpandedApptId] = React.useState<string | null>(null);
  const [historyByPatient, setHistoryByPatient] = React.useState<
    Record<string, SidebarHistorySnapshot>
  >({});
  const [loadingPatientId, setLoadingPatientId] = React.useState<string | null>(null);

  const loadPatientHistory = React.useCallback(
    async (patientId: string) => {
      if (!patientId) return;
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(patientId)) {
        return;
      }
      if (historyByPatient[patientId]?.loaded) return;
      setLoadingPatientId(patientId);
      try {
        const [patRes, careRes] = await Promise.all([
          fetch(`/api/crm/patients/${encodeURIComponent(patientId)}?include=records`, {
            cache: "no-store",
          }).then((r) => r.json().catch(() => ({}))),
          fetch(`/api/crm/care-plans?patientId=${encodeURIComponent(patientId)}&limit=20`, {
            cache: "no-store",
          }).then((r) => r.json().catch(() => ({}))),
        ]);
        if (!patRes?.success) {
          setHistoryByPatient((prev) => ({
            ...prev,
            [patientId]: {
              loaded: true,
              error: patRes?.error || "History unavailable",
              consultations: [],
              prescriptions: [],
              carePlans: [],
              appointmentsCount: 0,
            },
          }));
          return;
        }
        setHistoryByPatient((prev) => ({
          ...prev,
          [patientId]: {
            loaded: true,
            patient: patRes.patient || null,
            consultations: Array.isArray(patRes.opdConsultations)
              ? patRes.opdConsultations
              : [],
            prescriptions: Array.isArray(patRes.prescriptions) ? patRes.prescriptions : [],
            carePlans:
              careRes?.success && Array.isArray(careRes.carePlans) ? careRes.carePlans : [],
            appointmentsCount: Array.isArray(patRes.appointments)
              ? patRes.appointments.length
              : 0,
          },
        }));
      } catch {
        setHistoryByPatient((prev) => ({
          ...prev,
          [patientId]: {
            loaded: true,
            error: "Could not load history",
            consultations: [],
            prescriptions: [],
            carePlans: [],
            appointmentsCount: 0,
          },
        }));
      } finally {
        setLoadingPatientId((cur) => (cur === patientId ? null : cur));
      }
    },
    [historyByPatient]
  );

  const handleCardClick = (apt: Appointment) => {
    onSelectAppointment(apt);
    setExpandedApptId((prev) => (prev === apt.id ? null : apt.id));
    if (apt.patientId) {
      void loadPatientHistory(apt.patientId);
    }
  };

  React.useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const todayStr = getLocalDateStr();
  const activeDate = selectedDate || todayStr;

  const filteredQueue = React.useMemo(() => {
    const list = queue.filter((a) => {
      const isTelecom = a.visitType === "TELECOMMUNICATION";
      if (consultMode === "teleconsult" && !isTelecom) {
        return false;
      }
      if (consultMode === "walk_in" && isTelecom) {
        return false;
      }

      if (queueFilter === "arrived_today") {
        if (
          a.appointmentDate !== activeDate ||
          (a.status !== "arrived" && a.status !== "in_consultation")
        ) {
          return false;
        }
      } else if (queueFilter === "today_all") {
        if (a.appointmentDate !== activeDate || a.status === "cancelled") {
          return false;
        }
      }

      if (search.trim()) {
        const q = search.toLowerCase();
        const matchesName = a.patientName?.toLowerCase().includes(q);
        const matchesPhone = a.patientPhone?.includes(q);
        const matchesUhid = a.patientUhid?.toLowerCase().includes(q);
        const matchesToken = String(a.tokenNumber).includes(q);
        return matchesName || matchesPhone || matchesUhid || matchesToken;
      }

      return true;
    });

    return list.sort((a, b) => (b.tokenNumber || 0) - (a.tokenNumber || 0));
  }, [queue, consultMode, queueFilter, search, activeDate]);

  const arrivedTodayCount = React.useMemo(() => {
    return queue.filter(
      (a) =>
        a.appointmentDate === activeDate &&
        (a.status === "arrived" || a.status === "in_consultation")
    ).length;
  }, [queue, activeDate]);

  const todayAllCount = React.useMemo(() => {
    return queue.filter(
      (a) => a.appointmentDate === activeDate && a.status !== "cancelled"
    ).length;
  }, [queue, activeDate]);

  const activeTelecomCount = React.useMemo(() => {
    return queue.filter(
      (a) =>
        a.visitType === "TELECOMMUNICATION" &&
        (a.status === "scheduled" ||
          a.status === "arrived" ||
          a.status === "in_consultation")
    ).length;
  }, [queue]);

  const collapsedRail = (
    <div
      onClick={onToggleCollapse}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onToggleCollapse();
        }
      }}
      title="Expand patient queue"
      className="hidden lg:flex w-11 bg-white border border-slate-300/85 hover:border-blue-400 rounded-xl shadow-xs ring-1 ring-slate-900/[0.03] flex-col items-center py-3 select-none h-full shrink-0 cursor-pointer transition-all group"
    >
      <div className="p-1.5 rounded-lg bg-slate-50 border border-slate-200 group-hover:bg-blue-50 group-hover:border-blue-200 text-slate-600 group-hover:text-blue-700 transition-colors">
        <ChevronRight className="h-3.5 w-3.5" />
      </div>
      <span className="mt-2.5 px-1.5 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-[10px] font-bold font-mono">
        {filteredQueue.length}
      </span>
      <div className="mt-4 [writing-mode:vertical-rl] rotate-180 text-[10px] font-bold text-slate-500 group-hover:text-slate-800 tracking-widest uppercase flex items-center gap-1.5">
        <span>Patient Queue</span>
      </div>
    </div>
  );

  const drawerBody = (
    <>
      {/* 1. Queue Header & Collapse Trigger */}
      <div className="px-3 py-2 border-b border-slate-200/90 flex items-center justify-between bg-slate-50/90 shrink-0">
        <div className="flex items-center gap-2">
          <Users className="h-3.5 w-3.5 text-blue-600" />
          <span className="text-xs font-bold text-slate-900">Patient Queue</span>
          <span className="px-1.5 py-0.2 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-[10px] font-bold font-mono">
            {filteredQueue.length}
          </span>
        </div>
        <button
          type="button"
          onClick={onToggleCollapse}
          className="p-1 rounded-md border border-transparent text-slate-500 hover:text-slate-800 hover:bg-white hover:border-slate-200 transition-colors cursor-pointer shrink-0"
          title="Minimize patient queue"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
      </div>

      {/* 2. Mode & Filter Controls */}
      <div className="px-2.5 py-2 border-b border-slate-200/70 space-y-2 shrink-0 bg-white">
        <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200/80">
          <button
            type="button"
            onClick={() => setConsultMode("walk_in")}
            className={`flex-1 py-1 px-2 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer ${
              consultMode === "walk_in"
                ? "bg-white text-blue-700 border border-blue-200 shadow-2xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            <span>On Centre</span>
          </button>

          <button
            type="button"
            onClick={() => setConsultMode("teleconsult")}
            className={`relative flex-1 py-1 px-2 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer ${
              consultMode === "teleconsult"
                ? "bg-violet-600 text-white border border-violet-600 shadow-2xs"
                : "text-violet-700 hover:text-violet-900 hover:bg-violet-50/70"
            }`}
          >
            <Video className="h-3 w-3 shrink-0" />
            <span className="truncate">Teleconsultation</span>
            {activeTelecomCount > 0 && consultMode !== "teleconsult" && (
              <span
                title={`${activeTelecomCount} active Teleconsultation appointment(s)`}
                className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-white"
              />
            )}
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setQueueFilter("arrived_today")}
            className={`flex-1 py-1 px-1.5 rounded-md text-[10px] font-semibold border transition-all cursor-pointer truncate ${
              queueFilter === "arrived_today"
                ? "border-blue-600 bg-blue-600 text-white"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
            title={`Arrived patients for ${activeDate}`}
          >
            Arrived ({arrivedTodayCount})
          </button>
          <button
            type="button"
            onClick={() => setQueueFilter("today_all")}
            className={`flex-1 py-1 px-1.5 rounded-md text-[10px] font-semibold border transition-all cursor-pointer truncate ${
              queueFilter === "today_all"
                ? "border-blue-300 bg-blue-50 text-blue-700"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
            title={`All appointments for ${activeDate}`}
          >
            Day All ({todayAllCount})
          </button>
          <button
            type="button"
            onClick={() => setQueueFilter("all")}
            className={`px-2 py-1 rounded-md text-[10px] font-semibold border transition-all cursor-pointer shrink-0 ${
              queueFilter === "all"
                ? "border-blue-300 bg-blue-50 text-blue-700"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            All
          </button>
          <div className="relative shrink-0">
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => onDateChange(e.target.value)}
              className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
              title="Filter by date"
            />
            <button
              type="button"
              className="h-7 w-7 rounded-md border border-slate-300/90 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-600 transition-colors pointer-events-none"
            >
              <Calendar className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="relative">
          <Input
            placeholder="Search name, MRD, phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 pl-2.5 pr-7 text-xs bg-slate-50/70 border-slate-300/90 focus:bg-white focus:border-blue-600"
          />
          {search ? (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute right-2 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <Search className="h-3.5 w-3.5 text-slate-400 absolute right-2.5 top-2 pointer-events-none" />
          )}
        </div>
      </div>

      {/* 3. Patient Queue Cards List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1.5 bg-slate-50/40">
        {filteredQueue.length === 0 ? (
          <div className="py-12 text-center text-slate-400 space-y-2 px-3">
            <User className="h-7 w-7 mx-auto text-slate-300" />
            <div className="font-medium text-xs text-slate-500">
              {queueFilter === "arrived_today"
                ? "No arrived patients for this date"
                : "No patients found"}
            </div>
            <div className="text-[10px]">No active tokens match your filter</div>
            {queueFilter === "arrived_today" && todayAllCount > 0 && (
              <button
                type="button"
                onClick={() => setQueueFilter("today_all")}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-50 border border-blue-200 text-blue-700 text-[11px] font-semibold hover:bg-blue-100 cursor-pointer"
              >
                View {todayAllCount} Scheduled Today
              </button>
            )}
          </div>
        ) : (
          filteredQueue.map((apt) => {
            const isSelected = activeAppointmentId === apt.id;
            const isExpanded = expandedApptId === apt.id;
            const hist = apt.patientId ? historyByPatient[apt.patientId] : undefined;
            const isHistLoading = Boolean(apt.patientId && loadingPatientId === apt.patientId && !hist?.loaded);

            const allergies = (hist?.patient?.allergies || []).filter(Boolean);
            const medHistoryTags = Array.from(
              new Set(
                (hist?.consultations || []).flatMap((c) => {
                  const json = (c.workupDataJson || {}) as Record<string, unknown>;
                  const list = Array.isArray(json.historyChecklist)
                    ? (json.historyChecklist as string[])
                    : [];
                  return list.filter(Boolean);
                })
              )
            );
            const recentMeds = (hist?.prescriptions || [])
              .flatMap((rx) =>
                (Array.isArray(rx.itemsJson) ? rx.itemsJson : []).map((m) =>
                  [m.brandName, m.dosage, m.durationDays ? `${m.durationDays}d` : ""]
                    .filter(Boolean)
                    .join(" · ")
                )
              )
              .filter(Boolean)
              .slice(0, 4);
            const consultTherapies = (hist?.consultations || []).flatMap((c) => {
              const json = (c.workupDataJson || {}) as Record<string, unknown>;
              return Array.isArray(json.therapies)
                ? (json.therapies as Array<{ therapyName?: string }>)
                    .map((t) => t?.therapyName?.trim())
                    .filter((v): v is string => Boolean(v))
                : [];
            });
            const planSummaries = (hist?.carePlans || []).map(
              (p) =>
                `${p.planName || "Therapy Plan"}${
                  p.totalSessions ? ` (${p.completedSessions ?? 0}/${p.totalSessions})` : ""
                }`
            );
            const allTherapyLabels = Array.from(new Set([...planSummaries, ...consultTherapies])).slice(0, 4);

            return (
              <div
                key={apt.id}
                onClick={() => handleCardClick(apt)}
                className={`p-2.5 rounded-lg border transition-all cursor-pointer ${
                  isSelected
                    ? "border-blue-400 bg-blue-50/70 shadow-2xs border-l-4 border-l-blue-600"
                    : "border-slate-300/80 bg-white hover:border-blue-300 hover:bg-blue-50/20"
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="font-bold text-slate-900 text-xs truncate uppercase flex-1">
                    {apt.patientName}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="font-bold text-blue-700 font-mono text-[10px] bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200">
                      #{apt.tokenNumber}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedApptId((prev) => (prev === apt.id ? null : apt.id));
                        if (apt.patientId) void loadPatientHistory(apt.patientId);
                      }}
                      className="p-0.5 rounded hover:bg-blue-100/70 text-slate-500 cursor-pointer"
                      title={isExpanded ? "Hide patient history" : "Show patient history"}
                      aria-label={isExpanded ? "Hide patient history" : "Show patient history"}
                    >
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${isExpanded ? "rotate-180 text-blue-700" : ""}`}
                      />
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between mt-1 text-[11px] text-slate-500 gap-1">
                  <span className="inline-flex items-center gap-1 font-medium text-slate-600 truncate">
                    {apt.visitType === "TELECOMMUNICATION" ? (
                      <>
                        <Video className="h-3 w-3 text-violet-600 shrink-0" />
                        <span className="font-semibold text-violet-700">Teleconsultation</span>
                      </>
                    ) : (
                      <>
                        <Clock className="h-3 w-3 text-slate-400 shrink-0" />
                        <span>{apt.appointmentDate} · {apt.timeSlot}</span>
                      </>
                    )}
                  </span>
                  <span
                    className={`capitalize text-[10px] font-semibold border px-1.5 py-0.2 rounded shrink-0 ${
                      apt.status === "in_consultation"
                        ? "text-blue-700 bg-blue-50 border-blue-200"
                        : apt.status === "arrived"
                        ? "text-amber-700 bg-amber-50 border-amber-200"
                        : apt.status === "completed"
                        ? "text-emerald-700 bg-emerald-50 border-emerald-200"
                        : "text-slate-600 bg-slate-100 border-slate-200"
                    }`}
                  >
                    {apt.status === "in_consultation"
                      ? "In Consult"
                      : apt.status === "pending_approval"
                      ? "Pending"
                      : apt.status || "Scheduled"}
                  </span>
                </div>

                {(apt.patientPhone || apt.patientUhid) && (
                  <div className="flex items-center justify-between mt-1.5 pt-1.5 border-t border-slate-100 text-[10px] text-slate-500 font-mono">
                    <span className="inline-flex items-center gap-1">
                      <Phone className="h-2.5 w-2.5 text-slate-400" />
                      {apt.patientPhone || "—"}
                    </span>
                    {apt.patientUhid && (
                      <span className="text-slate-400">{apt.patientUhid}</span>
                    )}
                  </div>
                )}

                {onCallToCabin && apt.status === "arrived" && (
                  <div className="mt-1.5 pt-1.5 border-t border-slate-100 flex justify-end">
                    <button
                      type="button"
                      disabled={callingAppointmentId === apt.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        onCallToCabin(apt);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10.5px] font-bold text-blue-700 hover:bg-blue-600 hover:text-white transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {callingAppointmentId === apt.id ? (
                        <Loader2 className="h-2.5 w-2.5 animate-spin" />
                      ) : (
                        <BellRing className="h-2.5 w-2.5" />
                      )}
                      Call to Cabin
                    </button>
                  </div>
                )}

                {isExpanded && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="mt-2 pt-2 border-t border-blue-200/80 bg-white/95 rounded-md p-2 space-y-2 text-[11px] text-slate-700 shadow-2xs"
                  >
                    {isHistLoading ? (
                      <div className="flex items-center gap-1.5 py-2 text-slate-500">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                        <span>Loading patient history...</span>
                      </div>
                    ) : hist?.error ? (
                      <div className="text-[10.5px] text-rose-600">{hist.error}</div>
                    ) : (
                      <>
                        {/* Patient Details */}
                        <div className="space-y-0.5">
                          <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                            Patient Details
                          </div>
                          <div className="text-[10.5px] text-slate-700 flex flex-wrap gap-x-2 gap-y-0.5">
                            {(hist?.patient?.age || apt.patientAge) && (
                              <span>
                                {hist?.patient?.age ?? apt.patientAge}y
                                {hist?.patient?.gender
                                  ? ` / ${hist.patient.gender}`
                                  : ""}
                              </span>
                            )}
                            {hist?.patient?.bloodGroup && (
                              <span className="font-semibold text-rose-700">
                                {hist.patient.bloodGroup}
                              </span>
                            )}
                            {(hist?.patient?.address || hist?.patient?.city) && (
                              <span className="truncate">
                                {hist.patient.address || hist.patient.city}
                              </span>
                            )}
                          </div>
                          {allergies.length > 0 && (
                            <div className="mt-1 inline-flex items-center gap-1 rounded bg-rose-50 border border-rose-200 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800">
                              <AlertTriangle className="h-2.5 w-2.5 text-rose-600 shrink-0" />
                              Allergy: {allergies.join(", ")}
                            </div>
                          )}
                        </div>

                        {/* Medical & Past Forms History */}
                        <div className="space-y-1 border-t border-slate-100 pt-1.5">
                          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wide text-slate-500">
                            <span className="inline-flex items-center gap-1">
                              <FileText className="h-2.5 w-2.5 text-blue-600" />
                              History &amp; Forms ({hist?.consultations.length ?? 0})
                            </span>
                            {hist?.appointmentsCount ? (
                              <span className="font-mono text-slate-400">
                                {hist.appointmentsCount} visits
                              </span>
                            ) : null}
                          </div>
                          {medHistoryTags.length > 0 && (
                            <div className="text-[10.5px] text-slate-800">
                              <span className="font-semibold">H/O:</span>{" "}
                              {medHistoryTags.join(", ")}
                            </div>
                          )}
                          {(hist?.consultations || []).length > 0 ? (
                            <div className="space-y-1">
                              {hist!.consultations.slice(0, 3).map((c) => {
                                const diag = (c.diagnoses || [])
                                  .map((d) => d.description)
                                  .filter(Boolean)
                                  .join(", ");
                                const label =
                                  OPD_WORKUP_META[c.workupReason as OpdWorkupReason]?.shortLabel ||
                                  c.workupReason;
                                return (
                                  <div
                                    key={c.id}
                                    className="rounded bg-slate-50 border border-slate-200/70 px-1.5 py-1 text-[10px]"
                                  >
                                    <div className="flex items-center justify-between font-semibold text-slate-800">
                                      <span>{label}</span>
                                      <span className="font-mono text-slate-500">
                                        {c.consultationDate}
                                      </span>
                                    </div>
                                    {(diag || (c.chiefComplaints && c.chiefComplaints.length > 0)) && (
                                      <div className="text-slate-600 truncate">
                                        {diag || c.chiefComplaints?.join(", ")}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="text-[10px] text-slate-400">No past OPD forms</div>
                          )}
                        </div>

                        {/* Medication History */}
                        <div className="space-y-0.5 border-t border-slate-100 pt-1.5">
                          <div className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                            <Pill className="h-2.5 w-2.5 text-emerald-600" />
                            Medications ({hist?.prescriptions.length ?? 0} Rx)
                          </div>
                          {recentMeds.length > 0 ? (
                            <ul className="space-y-0.5 text-[10px] text-slate-700 list-disc pl-3.5">
                              {recentMeds.map((m, i) => (
                                <li key={i} className="truncate">
                                  {m}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <div className="text-[10px] text-slate-400">No medication history</div>
                          )}
                        </div>

                        {/* Therapy History */}
                        <div className="space-y-0.5 border-t border-slate-100 pt-1.5">
                          <div className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                            <Activity className="h-2.5 w-2.5 text-indigo-600" />
                            Therapy History
                          </div>
                          {allTherapyLabels.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {allTherapyLabels.map((th, i) => (
                                <span
                                  key={i}
                                  className="rounded bg-indigo-50 border border-indigo-200/80 px-1.5 py-0.5 text-[10px] text-indigo-800 font-medium"
                                >
                                  {th}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <div className="text-[10px] text-slate-400">No therapy history</div>
                          )}
                        </div>

                        {apt.patientId && onViewFullProfile && (
                          <button
                            type="button"
                            onClick={() => onViewFullProfile(apt.patientId, apt)}
                            className="w-full mt-1 py-1.5 px-2.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <Maximize2 className="h-3 w-3" />
                            View Full Profile &amp; Past Forms
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </>
  );

  // Mobile / tablet (<lg): overlay slide-over so the queue never squeezes the form
  if (isDesktop === false) {
    if (collapsed) return null;
    return (
      <>
        <div
          className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden"
          onClick={onToggleCollapse}
          aria-hidden="true"
        />
        <aside className="fixed inset-y-0 left-0 z-40 w-[280px] max-w-[85vw] bg-white border-r border-slate-300/85 shadow-2xl flex flex-col overflow-hidden text-xs">
          {drawerBody}
        </aside>
      </>
    );
  }

  if (collapsed) {
    return collapsedRail;
  }

  return (
    <aside className="hidden lg:flex w-[264px] xl:w-[288px] bg-white border border-slate-300/85 rounded-xl shadow-xs ring-1 ring-slate-900/[0.03] flex-col h-full shrink-0 overflow-hidden text-xs transition-all">
      {drawerBody}
    </aside>
  );
}
