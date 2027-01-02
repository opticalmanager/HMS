"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BellRing,
  Info,
  Calendar,
  UserCheck,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

// Sub-components & Modals
import { OpdPatientQueueDrawer } from "@/components/opd/OpdPatientQueueDrawer";
import { OpdConsultationWorkspace } from "@/components/opd/OpdConsultationWorkspace";
import { OpdPatientFullProfileModal } from "@/components/opd/OpdPatientFullProfileModal";
import { usePatientAllergies } from "@/hooks/usePatientAllergies";
import {
  OpdPatientActions,
  type OpdPatientActionsHandle,
} from "@/components/opd/OpdPatientActions";
import type { AnyOpdWorkupData, OpdWorkupReason } from "@/lib/validations/opd-workup";
import { useOpdPatientRecords } from "@/hooks/useOpdPatientRecords";
import { useOpdDraftSaving } from "@/hooks/useOpdDraftSaving";
import { useStaffAccess } from "@/hooks/useStaffAccess";
import { useKeepFresh } from "@/hooks/useKeepFresh";
import { useActiveBranch } from "@/hooks/useActiveBranch";
import { readPageState, usePageState, writePageState } from "@/hooks/usePageState";
import { useEvaPageBridge } from "@/components/copilot/EvaAssistantProvider";
import { findVisit } from "@/lib/eva/find-visit";
import { stated } from "@/lib/eva/rx-draft";
import { buildWorkupScopeKey, readCachedRxDraft } from "@/utils/opd-workup-cache";
import { readSwrCache, fetchWithSwr, writeSwrCache, invalidateSwrCache } from "@/lib/client-swr";
import { getLocalDateStr, mapDbAppointmentToUi } from "@/utils/appointment-time";
import type { Appointment, Patient } from "@/types/hms";

export default function OpdPage() {
  const { activeBranchId } = useActiveBranch();
  const [dbAppointments, setDbAppointments] = React.useState<Appointment[]>([]);
  const [dbPatients, setDbPatients] = React.useState<Patient[]>([]);
  const [queueLoaded, setQueueLoaded] = React.useState(false);

  const [selectedDate, setSelectedDate] = usePageState<string>("opd:date", () => getLocalDateStr(), {
    daily: true,
  });

  const opdApptsSeqRef = React.useRef(0);

  const fetchOpdAppointmentRows = React.useCallback(
    async (branchQs: string, dateStr: string): Promise<Appointment[] | null> => {
      const dateQs = dateStr ? `&date=${encodeURIComponent(dateStr)}` : "";
      const [dayRes, recentRes] = await Promise.all([
        fetch(`/api/crm/appointments?limit=200${dateQs}${branchQs}`, { cache: "no-store" }),
        fetch(`/api/crm/appointments?limit=200&sort=recent${branchQs}`, { cache: "no-store" }),
      ]);
      const [dayData, recentData] = await Promise.all([
        dayRes.json().catch(() => ({})),
        recentRes.json().catch(() => ({})),
      ]);
      const dayOk = dayData?.success && Array.isArray(dayData.appointments);
      const recentOk = recentData?.success && Array.isArray(recentData.appointments);
      if (!dayOk && !recentOk) return null;

      const byId = new Map<string, Appointment>();
      if (recentOk) {
        for (const raw of recentData.appointments as Array<Record<string, unknown>>) {
          const mapped = mapDbAppointmentToUi(raw);
          byId.set(mapped.id, mapped);
        }
      }
      // Prefer exact-date query rows so today's arrived/checked-in patients are never pushed out by limit=200
      if (dayOk) {
        for (const raw of dayData.appointments as Array<Record<string, unknown>>) {
          const mapped = mapDbAppointmentToUi(raw);
          byId.set(mapped.id, mapped);
        }
      }
      return Array.from(byId.values());
    },
    []
  );

  const loadOpdAppointments = React.useCallback(async () => {
    const seq = ++opdApptsSeqRef.current;
    try {
      invalidateSwrCache("opd:appts:");
      invalidateSwrCache("appts:list:");
      const branchKey = activeBranchId || "all";
      const branchQs = activeBranchId ? `&branchId=${encodeURIComponent(activeBranchId)}` : "";
      const mapped = await fetchOpdAppointmentRows(branchQs, selectedDate);
      if (seq !== opdApptsSeqRef.current) return;
      if (mapped) {
        setDbAppointments(mapped);
        writeSwrCache(`opd:appts:${branchKey}:${selectedDate}`, mapped);
      }
    } catch (err) {
      console.error("Failed to load OPD DB appointments:", err);
    }
  }, [activeBranchId, selectedDate, fetchOpdAppointmentRows]);

  React.useEffect(() => {
    let active = true;
    const seq = ++opdApptsSeqRef.current;
    const branchKey = activeBranchId || "all";
    const branchQs = activeBranchId ? `&branchId=${encodeURIComponent(activeBranchId)}` : "";
    const apptKey = `opd:appts:${branchKey}:${selectedDate}`;
    const patKey = "opd:patients:compact";

    void Promise.resolve().then(() => {
      if (!active || seq !== opdApptsSeqRef.current) return;
      const cAppts = readSwrCache<Appointment[]>(apptKey);
      if (cAppts) setDbAppointments(cAppts);
      const cPats = readSwrCache<Patient[]>(patKey);
      if (cPats) setDbPatients(cPats);
    });

    void fetchWithSwr<Appointment[]>(
      apptKey,
      () => fetchOpdAppointmentRows(branchQs, selectedDate)
    ).then((rows) => {
      if (active && seq === opdApptsSeqRef.current && rows) {
        setDbAppointments(rows);
      }
      if (active) setQueueLoaded(true);
    });

    void fetchWithSwr<Patient[]>(patKey, async () => {
      const res = await fetch("/api/crm/patients?limit=200&compact=true");
      const data = await res.json().catch(() => ({}));
      return data.success && Array.isArray(data.patients) ? data.patients : null;
    }).then((pats) => {
      if (active && pats) setDbPatients(pats);
    });

    return () => {
      active = false;
    };
  }, [activeBranchId, selectedDate, fetchOpdAppointmentRows]);

  useKeepFresh(loadOpdAppointments, {
    everyMs: 45_000,
    events: ["hms-appointments-updated"],
  });

  const mergedAppointments = dbAppointments;

  const arrivedTodayCount = React.useMemo(
    () =>
      mergedAppointments.filter(
        (a) =>
          a.appointmentDate === selectedDate &&
          (a.status === "arrived" || a.status === "in_consultation")
      ).length,
    [mergedAppointments, selectedDate]
  );

  const defaultAppointment = React.useMemo(() => {
    const activeToday = mergedAppointments.filter(
      (a) =>
        a.appointmentDate === selectedDate &&
        (a.status === "arrived" || a.status === "in_consultation")
    );
    return (
      activeToday.find((a) => a.status === "in_consultation") ||
      activeToday[0] ||
      null
    );
  }, [mergedAppointments, selectedDate]);

  const [manualSelectedAppointment, setManualSelectedAppointment] =
    React.useState<Appointment | null>(null);
  const [fullProfileTarget, setFullProfileTarget] = React.useState<{
    patientId: string;
    appointment: Appointment | null;
  } | null>(null);
  const [deepLinkTarget, setDeepLinkTarget] = React.useState<{
    patientId?: string;
    appointmentId?: string;
  } | null>(null);
  /** The appointment still wanted from a link or the last visit to this page. */
  const wantedAppointmentRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const patientId = params.get("patientId") || undefined;
    const appointmentId = params.get("appointmentId") || undefined;
    // A link names the patient; without one, reopen the patient who was open last
    const target =
      patientId || appointmentId
        ? { patientId, appointmentId }
        : {
            appointmentId:
              readPageState<string | null>("opd:appointment", null, { daily: true }) ?? undefined,
          };
    if (target.patientId || target.appointmentId) {
      wantedAppointmentRef.current = target.appointmentId ?? null;
      void Promise.resolve().then(() => {
        setDeepLinkTarget(target);
      });
    }
  }, []);

  const deepLinkFetchRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!deepLinkTarget) return;
    let cancelled = false;

    const applyMatch = (match: Appointment) => {
      if (cancelled) return;
      setManualSelectedAppointment(match);
      wantedAppointmentRef.current = null;
      if (match.appointmentDate) {
        setSelectedDate(match.appointmentDate);
      }
      setDeepLinkTarget(null);
    };

    const match =
      (deepLinkTarget.appointmentId
        ? mergedAppointments.find((a) => a.id === deepLinkTarget.appointmentId)
        : undefined) ||
      (deepLinkTarget.patientId
        ? mergedAppointments.find((a) => a.patientId === deepLinkTarget.patientId)
        : undefined);

    if (match) {
      void Promise.resolve().then(() => applyMatch(match));
      return () => {
        cancelled = true;
      };
    }

    // Deep-linked appointment may be older than the latest 200 rows: fetch it directly once
    const targetId = deepLinkTarget.appointmentId;
    if (targetId && deepLinkFetchRef.current !== targetId) {
      deepLinkFetchRef.current = targetId;
      void (async () => {
        try {
          const res = await fetch(`/api/crm/appointments/${encodeURIComponent(targetId)}`);
          const data = await res.json().catch(() => ({}));
          // The queue reloading must not drop this answer, but picking someone else does
          if (wantedAppointmentRef.current !== targetId) return;
          if (data.success && data.appointment) {
            cancelled = false;
            applyMatch(mapDbAppointmentToUi(data.appointment));
          } else {
            setDeepLinkTarget(null);
          }
        } catch {
          // Queue selection remains available
          setDeepLinkTarget(null);
        }
      })();
    }

    return () => {
      cancelled = true;
    };
  }, [deepLinkTarget, mergedAppointments]);

  const selectedAppointment = React.useMemo(() => {
    if (manualSelectedAppointment) {
      const liveMatch = mergedAppointments.find((a) => a.id === manualSelectedAppointment.id);
      return liveMatch || manualSelectedAppointment;
    }
    // Show nobody, not another patient, while the wanted one is still loading
    return deepLinkTarget?.appointmentId ? null : defaultAppointment;
  }, [manualSelectedAppointment, mergedAppointments, defaultAppointment, deepLinkTarget]);

  React.useEffect(() => {
    if (manualSelectedAppointment) {
      writePageState("opd:appointment", manualSelectedAppointment.id);
    }
  }, [manualSelectedAppointment]);
  const { access } = useStaffAccess();
  useOpdDraftSaving(access?.clinicId);

  const [drawerCollapsed, setDrawerCollapsed] = usePageState("opd:drawerCollapsed", false);

  // On tablet/mobile (<lg) the queue renders as an overlay slide-over; keep it closed by default
  React.useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches) {
      const timer = window.setTimeout(() => setDrawerCollapsed(true), 0);
      return () => window.clearTimeout(timer);
    }
  }, []);

  // Smart auto-minimize: when a patient is selected, automatically collapse the left queue drawer
  const handleSelectPatientFromQueue = React.useCallback((apt: Appointment) => {
    wantedAppointmentRef.current = null;
    setDeepLinkTarget(null);
    setManualSelectedAppointment(apt);
    setDrawerCollapsed(true);
  }, [setDrawerCollapsed]);

  const records = useOpdPatientRecords(selectedAppointment?.patientId);
  const patientActionsRef = React.useRef<OpdPatientActionsHandle>(null);
  const [printOpen, setPrintOpen] = React.useState(false);

  // Register live OPD page context & reversible UI actions for Eva AI
  const allergyRecord = usePatientAllergies(selectedAppointment?.patientId);

  useEvaPageBridge("opd-page", {
    pageLabel: "OPD Console",
    activeAppointmentId: selectedAppointment?.id ?? null,
    activePatientId: selectedAppointment?.patientId ?? null,
    activePatientName: selectedAppointment?.patientName ?? null,
    activeDoctorId: selectedAppointment?.doctorId || null,
    activeBranchId: activeBranchId ?? null,
    queueReady: queueLoaded,
    openModal: printOpen ? "print" : null,
    onSelectPatient: async ({ appointmentId, patientId, query, patientName }) => {
      const spoken = (query || patientName || "").trim();
      const open = (apt: Appointment) => {
        setDbAppointments((prev) => (prev.some((a) => a.id === apt.id) ? prev : [apt, ...prev]));
        handleSelectPatientFromQueue(apt);
        if (apt.appointmentDate) setSelectedDate(apt.appointmentDate);
        return { ok: true, appointmentId: apt.id, patientName: apt.patientName || spoken };
      };

      // The day on screen comes first, then the most recent visit.
      const found = await findVisit(
        { appointmentId, patientId, query: spoken },
        [
          mergedAppointments.filter((a) => a.appointmentDate === selectedDate),
          mergedAppointments
            .filter((a) => a.appointmentDate !== selectedDate)
            .sort((a, b) => (a.appointmentDate < b.appointmentDate ? 1 : -1)),
        ]
      );
      if ("visit" in found) return open(found.visit);
      if ("patient" in found) {
        return {
          ok: false,
          error: `${found.patient.fullName || spoken || "This patient"} is registered but has no appointment. Book one first, then open OPD.`,
        };
      }
      return { ok: false, ...found };
    },
    onOpenModal: (modal) => {
      if (!selectedAppointment) return false;
      const actions = patientActionsRef.current;
      if (modal === "print") actions?.print("opd_treatment");
      if (modal === "allergy") actions?.addAllergy();
      if (modal === "report") actions?.openReport();
      if (modal === "upload") actions?.openUpload();
      return true;
    },
    getRxValues: () => {
      const draft = selectedAppointment
        ? readCachedRxDraft(
            buildWorkupScopeKey(selectedAppointment.organizationId, selectedAppointment.id)
          )
        : null;
      if (!draft) return {};
      const { chiefComplaint, diagnosis, symptoms, clinicalAdvice, items, therapies } = draft;
      return {
        ...stated({ chiefComplaint, diagnosis, clinicalAdvice }),
        ...stated({
          followUpDays: draft.followUpDays,
          followUpInstructions: draft.followUpInstructions,
        }),
        ...(symptoms?.length ? { symptoms } : {}),
        ...(items?.length
          ? {
              medicines: items.map((i) =>
                stated({
                  brandName: i.spokenName,
                  dosage: i.dosage,
                  frequency: i.frequency,
                  durationDays: i.durationDays,
                  instructions: i.instructions,
                })
              ),
            }
          : {}),
        ...(therapies?.length
          ? {
              therapies: therapies.map((t) =>
                stated({
                  therapyName: t.therapyName,
                  frequency: t.frequency,
                  duration: t.duration,
                  instructions: t.instructions,
                })
              ),
            }
          : {}),
      };
    },
  });

  const router = useRouter();
  const [activeWorkupReason, setActiveWorkupReason] =
    React.useState<OpdWorkupReason>("GENERAL_OPD");
  const [liveWorkupsSnapshot, setLiveWorkupsSnapshot] = React.useState<{
    appointmentId: string;
    workups: Record<OpdWorkupReason, AnyOpdWorkupData>;
  } | null>(null);
  const handleActiveWorkupReasonChange = React.useCallback(
    (reason: OpdWorkupReason) => setActiveWorkupReason(reason),
    [setActiveWorkupReason]
  );
  const handleWorkupsSnapshotChange = React.useCallback(
    (appointmentId: string, workups: Record<OpdWorkupReason, AnyOpdWorkupData>) => {
      setLiveWorkupsSnapshot({ appointmentId, workups });
    },
    [setLiveWorkupsSnapshot]
  );
  const [infoPopoverOpen, setInfoPopoverOpen] = React.useState(false);

  const currentPatient = React.useMemo<Patient | null>(() => {
    if (!selectedAppointment) return null;
    const found = dbPatients.find((p) => p.id === selectedAppointment.patientId);
    if (found) return found;
    const nowIso = new Date().toISOString();
    return {
      id: selectedAppointment.patientId,
      organizationId: selectedAppointment.organizationId || "",
      branchId: selectedAppointment.branchId || "",
      uhid: selectedAppointment.patientUhid || "",
      fullName: selectedAppointment.patientName || "Patient",
      phone: selectedAppointment.patientPhone || "",
      gender: "other",
      age: 0,
      allergies: [],
      createdAt: selectedAppointment.createdAt || nowIso,
      updatedAt: selectedAppointment.updatedAt || nowIso,
    };
  }, [dbPatients, selectedAppointment]);

  const fetchedFullPatientIdsRef = React.useRef<Set<string>>(new Set());

  // Always hydrate full patient profile (address, permanentAddress, referringDoctorName, allergies, etc.)
  React.useEffect(() => {
    const patId = selectedAppointment?.patientId;
    if (!patId) return;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(patId);
    if (!isUuid || fetchedFullPatientIdsRef.current.has(patId)) return;

    let active = true;
    fetchedFullPatientIdsRef.current.add(patId);
    fetch(`/api/crm/patients/${encodeURIComponent(patId)}`)
      .then((res) => res.json())
      .then((data) => {
        if (!active || !data?.success || !data.patient) return;
        const fullPatient = data.patient as Patient;
        setDbPatients((prev) => {
          const exists = prev.some((p) => p.id === fullPatient.id);
          return exists
            ? prev.map((p) => (p.id === fullPatient.id ? fullPatient : p))
            : [fullPatient, ...prev];
        });
      })
      .catch(() => {
        fetchedFullPatientIdsRef.current.delete(patId);
      });

    return () => {
      active = false;
    };
  }, [selectedAppointment?.patientId]);

  const [callingToCabin, setCallingToCabin] = React.useState(false);

  const [callingToCabinId, setCallingToCabinId] = React.useState<string | null>(null);
  const handleCallToCabin = React.useCallback(async (target?: Appointment) => {
    const apt = target || selectedAppointment;
    if (!apt || callingToCabinId) return;
    setCallingToCabinId(apt.id);
    setCallingToCabin(true);
    try {
      const res = await fetch(
        `/api/crm/appointments/${encodeURIComponent(apt.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: "in_consultation",
            callToCabin: true,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        toast.error(data.error || "Could not notify reception to call patient to cabin");
        return;
      }
      toast.success(
        `Reception notified to send ${apt.patientName || "patient"} to Doctor Cabin.`
      );
      setDbAppointments((prev) =>
        prev.map((a) =>
          a.id === apt.id ? { ...a, status: "in_consultation" } : a
        )
      );
      invalidateSwrCache("opd:appts:");
      invalidateSwrCache("appts:list:");
      invalidateSwrCache("dashboard:appts:");
      window.dispatchEvent(new Event("hms-appointments-updated"));
      void loadOpdAppointments();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to notify reception");
    } finally {
      setCallingToCabinId(null);
      setCallingToCabin(false);
    }
  }, [selectedAppointment, callingToCabinId, loadOpdAppointments]);

  const cleanName = (selectedAppointment?.patientName || "Patient")
    .replace(/^(MR\.|MS\.|MRS\.|MASTER)\s+/i, "")
    .trim();
  const initial = cleanName.charAt(0).toUpperCase() || "P";

  const demographicsLabel = [
    currentPatient?.gender ? currentPatient.gender.toUpperCase() : null,
    currentPatient?.age ? `${currentPatient.age}Y` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="flex flex-col h-full max-h-full gap-2 overflow-hidden min-w-0">
      {/* Clean Single-Row Clinical Patient Header */}
      <header className="min-h-10 bg-white border border-slate-300/85 rounded-xl shadow-xs ring-1 ring-slate-900/[0.03] px-2.5 py-1 flex flex-nowrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setDrawerCollapsed((v) => !v)}
            className="h-7 px-1.5 rounded-md border border-slate-300/90 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 text-slate-700 hover:text-blue-700 font-semibold text-[11px] flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
            title={drawerCollapsed ? "Show patient queue" : "Minimize patient queue"}
            aria-label={drawerCollapsed ? "Show patient queue" : "Minimize patient queue"}
          >
            <Users className="h-3.5 w-3.5 text-blue-600" />
            <span className="hidden lg:inline">Queue</span>
            <span className="px-1 py-0.2 rounded bg-blue-100 text-blue-800 text-[10px] font-mono font-bold">
              {arrivedTodayCount}
            </span>
          </button>

          <div className="h-4 w-px bg-slate-200 shrink-0" />

          {selectedAppointment ? (
            <>
              <div className="h-6 w-6 rounded-full bg-blue-600 text-white font-bold flex items-center justify-center text-[11px] shrink-0">
                {initial}
              </div>

              <span className="font-bold text-blue-700 font-mono text-xs shrink-0">
                #{selectedAppointment.tokenNumber}
              </span>

              <div className="font-bold text-slate-900 text-xs tracking-tight uppercase truncate min-w-0 max-w-[120px] sm:max-w-[180px] lg:max-w-[240px]">
                {selectedAppointment.patientName}
              </div>

              {demographicsLabel && (
                <Badge
                  variant="outline"
                  className="text-[10px] font-semibold bg-slate-50 text-slate-700 border-slate-200 shrink-0 hidden sm:inline-flex"
                >
                  {demographicsLabel}
                </Badge>
              )}

              {selectedAppointment.patientUhid && (
                <span className="text-[11px] font-mono text-slate-500 hidden lg:inline shrink-0">
                  {selectedAppointment.patientUhid}
                </span>
              )}

              <div className="hidden xl:flex items-center gap-2 text-[11px] text-slate-500 pl-2 border-l border-slate-200 shrink-0">
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3 w-3 text-slate-400" />
                  {selectedAppointment.appointmentDate} · {selectedAppointment.timeSlot}
                </span>
                {selectedAppointment.doctorName && (
                  <span className="inline-flex items-center gap-1 text-slate-700 font-medium">
                    <UserCheck className="h-3 w-3 text-slate-400" />
                    {selectedAppointment.doctorName}
                  </span>
                )}
              </div>

              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setInfoPopoverOpen((v) => !v)}
                  className="h-7 w-7 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                  title="Patient details"
                  aria-label="Patient details"
                >
                  <Info className="h-3.5 w-3.5" />
                </button>

                {infoPopoverOpen && (
                  <div
                    className="absolute left-0 mt-1 w-64 bg-white rounded-lg shadow-xl border border-slate-200 p-3 z-50 text-[11px] text-slate-700 space-y-1.5"
                    onClick={() => setInfoPopoverOpen(false)}
                  >
                    <div className="font-bold text-slate-900 border-b pb-1">
                      {selectedAppointment.patientName}
                    </div>
                    <div>
                      <span className="text-slate-400">MRD:</span>{" "}
                      {selectedAppointment.patientUhid || "N/A"}
                    </div>
                    <div>
                      <span className="text-slate-400">Phone:</span>{" "}
                      {selectedAppointment.patientPhone || currentPatient?.phone || "N/A"}
                    </div>
                    <div>
                      <span className="text-slate-400">Department:</span>{" "}
                      {selectedAppointment.department || "Ophthalmology"}
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="text-xs font-medium text-slate-500">
              OPD Consultation Desk — {selectedDate} (Arrived Queue)
            </div>
          )}
        </div>

        {/* Right: Focused Clinical Actions (compact icon buttons) */}
        {selectedAppointment ? (
          <div className="flex items-center gap-1.5 shrink-0">
            {(selectedAppointment.status === "arrived" ||
              selectedAppointment.status === "in_consultation") && (
              <Button
                type="button"
                size="xs"
                disabled={callingToCabin}
                onClick={() => void handleCallToCabin()}
                className={
                  selectedAppointment.status === "in_consultation"
                    ? "h-7 px-2 text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100 gap-1 cursor-pointer"
                    : "h-7 px-2.5 text-[11px] font-semibold bg-blue-600 text-white hover:bg-blue-700 gap-1 cursor-pointer shadow-2xs"
                }
                title="Notify Reception to send patient to Doctor Cabin"
              >
                <BellRing className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  {callingToCabin
                    ? "Calling..."
                    : selectedAppointment.status === "in_consultation"
                    ? "Recall to Cabin"
                    : "Call to Cabin"}
                </span>
              </Button>
            )}
            <OpdPatientActions
              ref={patientActionsRef}
              appointment={selectedAppointment}
              patient={currentPatient}
              records={records}
              allergyRecord={allergyRecord}
              activeWorkupReason={activeWorkupReason}
              workups={
                liveWorkupsSnapshot?.appointmentId === selectedAppointment.id
                  ? liveWorkupsSnapshot.workups
                  : null
              }
              onPrintOpenChange={setPrintOpen}
              showEvaLink
            />
          </div>
        ) : (
          <Button variant="tonal" size="xs" asChild>
            <Link href="/appointments">
              Check In Patient in Appointments
            </Link>
          </Button>
        )}
      </header>

      {/* Main Workspace: Left Queue Drawer + Right Reason-Driven Workup Form */}
      <div className="flex-1 min-h-0 flex items-stretch gap-2 w-full overflow-hidden">
        <OpdPatientQueueDrawer
          queue={mergedAppointments}
          activeAppointmentId={selectedAppointment?.id}
          onSelectAppointment={handleSelectPatientFromQueue}
          onCallToCabin={(apt) => void handleCallToCabin(apt)}
          callingAppointmentId={callingToCabinId}
          onViewFullProfile={(patientId, apt) =>
            setFullProfileTarget({ patientId, appointment: apt })
          }
          collapsed={drawerCollapsed}
          onToggleCollapse={() => setDrawerCollapsed((v) => !v)}
          selectedDate={selectedDate}
          onDateChange={(d) => setSelectedDate(d)}
        />

        {selectedAppointment ? (
          <OpdConsultationWorkspace
            appointment={selectedAppointment}
            patient={currentPatient}
            onOpenPrescriptionModal={(ctx) => {
              const qs = new URLSearchParams({
                patientId: selectedAppointment.patientId,
                appointmentId: selectedAppointment.id,
                ...(selectedAppointment.doctorId
                  ? { doctorId: selectedAppointment.doctorId }
                  : {}),
                ...(ctx?.chiefComplaint ? { chiefComplaint: ctx.chiefComplaint } : {}),
                ...(ctx?.diagnosis ? { diagnosis: ctx.diagnosis } : {}),
              });
              router.push(`/opd/prescription?${qs.toString()}`);
            }}
            onOpenBillingModal={() => {
              const qs = new URLSearchParams({
                patientId: selectedAppointment.patientId,
                appointmentId: selectedAppointment.id,
                ...(selectedAppointment.doctorId
                  ? { doctorId: selectedAppointment.doctorId }
                  : {}),
              });
              router.push(`/billing?${qs.toString()}`);
            }}
            onOpenPrintModal={(reason) =>
              patientActionsRef.current?.print("opd_case_paper", reason)
            }
            onOpenPrintRx={(reason) => patientActionsRef.current?.print("opd_treatment", reason)}
            onOpenPrintBill={() => patientActionsRef.current?.print("opd_billing")}
            onActiveReasonChange={handleActiveWorkupReasonChange}
            onWorkupsSnapshotChange={handleWorkupsSnapshotChange}
            onAppointmentUpdated={() => void loadOpdAppointments()}
            rxCount={records.rxItems.length}
            billCount={records.invoices.length}
          />
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center rounded-xl border border-slate-300/80 bg-white p-8 text-center gap-2">
            <Users className="h-8 w-8 text-slate-300" />
            <div className="text-sm font-bold text-slate-800">
              No arrived patients in queue for {selectedDate}
            </div>
            <p className="text-xs text-slate-500 max-w-md">
              Patients appear here automatically once their appointment for today is marked as{" "}
              <span className="font-semibold text-amber-700">Arrived</span>. You can also inspect{" "}
              <span className="font-semibold text-slate-700">Day All</span> /{" "}
              <span className="font-semibold text-slate-700">All</span> in the queue drawer.
            </p>
            <Link
              href="/appointments"
              className="mt-2 px-3.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
            >
              Open Appointments Queue
            </Link>
          </div>
        )}
      </div>

      <OpdPatientFullProfileModal
        open={Boolean(fullProfileTarget)}
        onOpenChange={(open) => {
          if (!open) setFullProfileTarget(null);
        }}
        patientId={fullProfileTarget?.patientId || null}
        initialPatient={
          fullProfileTarget?.patientId === currentPatient?.id ? currentPatient : null
        }
        initialAppointment={fullProfileTarget?.appointment || null}
      />
    </div>
  );
}
