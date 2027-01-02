"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Calendar as CalendarIcon,
  Zap,
  Coffee,
  Clock,
  UserPlus,
  MoreVertical,
  ChevronLeft,
  ChevronRight,
  Printer,
  FileSpreadsheet,
  Table as TableIcon,
  LayoutGrid,
  CalendarDays,
  CalendarRange,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { DoctorBreak } from "@/lib/doctor-breaks";
import { useKeepFresh } from "@/hooks/useKeepFresh";
import { formatCurrencyINR } from "@/utils/formatting";
import { formatSlot12h, getLocalDateStr, mapDbAppointmentToUi } from "@/utils/appointment-time";
import {
  APPOINTMENT_STATUS_META,
  getAppointmentStatusMeta,
} from "@/utils/appointment-status";
import { readSwrCache, fetchWithSwr, writeSwrCache, invalidateSwrCache } from "@/lib/client-swr";
import type { Appointment, CalendarViewType, Patient, AppointmentStatus } from "@/types/hms";
import { toast } from "sonner";

// Sub-components
import { AppointmentQueueDrawer } from "@/components/appointments/AppointmentQueueDrawer";
import { AppointmentMatrixGrid } from "@/components/appointments/AppointmentMatrixGrid";
import { AppointmentDayView } from "@/components/appointments/AppointmentDayView";
import { AppointmentWeekView } from "@/components/appointments/AppointmentWeekView";
import { AppointmentMonthView } from "@/components/appointments/AppointmentMonthView";

// Modals
import { DoctorBreakBlockModal } from "@/components/appointments/DoctorBreakBlockModal";
import { DoctorAvailabilityModal } from "@/components/appointments/DoctorAvailabilityModal";
import { QuickPatientRegistrationModal } from "@/components/appointments/QuickPatientRegistrationModal";
import { AppointmentBookingModal } from "@/components/appointments/AppointmentBookingModal";
import { findPatientByQuery } from "@/lib/eva/find-patient";
import { useEvaPageBridge } from "@/components/copilot/EvaAssistantProvider";
import { useActiveBranch } from "@/hooks/useActiveBranch";
import { usePageState } from "@/hooks/usePageState";
import { PrintDayScheduleModal } from "@/components/appointments/PrintDayScheduleModal";
import { AppointmentDetailsPopover } from "@/components/appointments/AppointmentDetailsPopover";
import { EditAppointmentModal } from "@/components/appointments/EditAppointmentModal";
import { CabinCallBanner } from "@/components/appointments/CabinCallBanner";
import {
  EnquiriesWaitlistPanel,
  type EnquiryTicketRow,
} from "@/components/appointments/EnquiriesWaitlistPanel";
import { PatientMergeModal } from "@/components/appointments/PatientMergeModal";
import { TherapySeriesPanel } from "@/components/appointments/TherapySeriesPanel";
import { TherapySlotsBoard } from "@/components/therapy/TherapySlotsBoard";
import type { VisitBookingMode } from "@/components/appointments/RecurringSessionScheduler";

/**
 * Switcher entries. `month` is intentionally absent: `AppointmentMonthView` is a
 * thin alias of `AppointmentMatrixGrid`, so exposing both would show two buttons
 * that render the exact same grid. The `viewMode === "month"` branch below is
 * kept so the `CalendarViewType` union stays fully renderable.
 */
const VIEW_MODES: Array<{
  mode: CalendarViewType;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { mode: "day", label: "Day view (hourly slot grid)", Icon: CalendarDays },
  { mode: "week", label: "Week view (7-day timeline)", Icon: CalendarRange },
  { mode: "matrix", label: "Matrix view (month grid)", Icon: LayoutGrid },
];

const WORKSPACE_TABS: Array<{
  key: "calendar" | "enquiries" | "waitlist" | "therapy";
  label: string;
}> = [
  { key: "calendar", label: "Calendar & Slot Matrix" },
  { key: "therapy", label: "Therapy" },
  { key: "enquiries", label: "Enquiries & Intake SLAs" },
  { key: "waitlist", label: "Waitlist Auto-Cascade & Lifecycle" },
];

export default function AppointmentsPage() {
  const router = useRouter();
  const { activeBranchId } = useActiveBranch();

  const [clinicDoctors, setClinicDoctors] = React.useState<{ id: string; name: string; dept: string }[]>([]);
  const [dbAppointments, setDbAppointments] = React.useState<Appointment[]>([]);
  const [isLoadingAppointments, setIsLoadingAppointments] = React.useState(true);

  // Calendar Navigation State (Default to today's local calendar date)
  const todayStr = React.useMemo(() => getLocalDateStr(), []);
  const [selectedDate, setSelectedDate] = usePageState<string>("appointments:date", todayStr, { daily: true });
  const [currentYear, setCurrentYear] = usePageState<number>("appointments:year", new Date().getFullYear(), { daily: true });
  const [currentMonth, setCurrentMonth] = usePageState<number>("appointments:month", new Date().getMonth(), { daily: true }); // 0-indexed
  const [viewMode, setViewMode] = usePageState<CalendarViewType>("appointments:view", "matrix");
  const [workspaceTab, setWorkspaceTab] = usePageState<
    "calendar" | "enquiries" | "waitlist" | "therapy"
  >("appointments:tab", "calendar");
  const [therapySubView, setTherapySubView] = usePageState<"grid" | "plans">("appointments:therapyView", "grid");
  const [selectedDoctorId, setSelectedDoctorId] = usePageState<string>("appointments:doctor", "all");
  const [drawerCollapsed, setDrawerCollapsed] = usePageState<boolean>("appointments:drawerCollapsed", false);
  const [showTableView, setShowTableView] = usePageState<boolean>("appointments:tableView", false);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get("tab");
    const dateParam = params.get("date");
    const doctorIdParam = params.get("doctorId");
    const patientIdParam = params.get("patientId");
    const timeSlotParam = params.get("timeSlot");
    const openBookingParam = params.get("openBooking") === "1";
    const walkInParam = params.get("walkIn") === "1";
    const visitModeParam = params.get("visitMode");
    const seriesIdParam = params.get("seriesId");

    const timers: number[] = [];

    if (
      tabParam === "enquiries" ||
      tabParam === "waitlist" ||
      tabParam === "calendar" ||
      tabParam === "therapy"
    ) {
      timers.push(window.setTimeout(() => setWorkspaceTab(tabParam), 0));
    }

    if (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      const [yStr, mStr] = dateParam.split("-");
      const yNum = Number(yStr);
      const mNum = Number(mStr);
      timers.push(
        window.setTimeout(() => {
          setSelectedDate(dateParam);
          if (Number.isFinite(yNum) && Number.isFinite(mNum)) {
            setCurrentYear(yNum);
            setCurrentMonth(mNum - 1);
          }
        }, 0)
      );
    }

    if (doctorIdParam) {
      timers.push(window.setTimeout(() => setSelectedDoctorId(doctorIdParam), 0));
    }

    if (seriesIdParam) {
      timers.push(
        window.setTimeout(() => {
          setFocusSeriesId(seriesIdParam);
          setWorkspaceTab("therapy");
        }, 0)
      );
    }

    if (openBookingParam || walkInParam || patientIdParam) {
      timers.push(
        window.setTimeout(() => {
          void (async () => {
            if (patientIdParam) {
              try {
                const res = await fetch(`/api/crm/patients/${encodeURIComponent(patientIdParam)}`);
                const data = await res.json().catch(() => ({}));
                if (data.success && data.patient) {
                  setSelectedPatientForBooking(data.patient as Patient);
                }
              } catch {
                // Ignore patient prefill failures; staff can still search manually
              }
            }
            setSelectedEnquiryForBooking(null);
            setIsQuickWalkIn(walkInParam);
            setInitialDoctorIdForBooking(doctorIdParam || "");
            setInitialTimeSlotForBooking(timeSlotParam || "");
            setInitialVisitModeForBooking(
              visitModeParam === "CARE_PLAN" ? "CARE_PLAN" : "CONSULTATION"
            );
            setBookingModalOpen(true);
          })();
        }, 0)
      );
    }

    if (
      patientIdParam ||
      openBookingParam ||
      walkInParam ||
      dateParam ||
      doctorIdParam ||
      visitModeParam ||
      seriesIdParam
    ) {
      const cleanUrl = `${window.location.pathname}${
        tabParam ? `?tab=${encodeURIComponent(tabParam)}` : ""
      }`;
      window.history.replaceState({}, "", cleanUrl);
    }

    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, []);

  // 1. Fetch real active clinic doctors from PostgreSQL (with instant SWR cache)
  React.useEffect(() => {
    let isCurrent = true;
    const branchKey = activeBranchId || "all";
    const docKey = `appts:doctors:${branchKey}`;
    const docUrl = activeBranchId
      ? `/api/crm/doctors?branchId=${encodeURIComponent(activeBranchId)}`
      : "/api/crm/doctors";

    void Promise.resolve().then(() => {
      if (!isCurrent) return;
      const cached = readSwrCache<{ id: string; name: string; dept: string }[]>(docKey);
      if (cached) setClinicDoctors(cached);
    });

    void fetchWithSwr<{ id: string; name: string; dept: string }[]>(docKey, async () => {
      const res = await fetch(docUrl);
      const data = await res.json().catch(() => ({}));
      if (data.success && Array.isArray(data.doctors)) {
        return data.doctors.map((d: { id: string; fullName: string; specialty?: string }) => ({
          id: d.id,
          name: d.fullName.startsWith("Dr.") ? d.fullName : `Dr. ${d.fullName}`,
          dept: d.specialty || "General Medicine",
        }));
      }
      return null;
    }).then((docs) => {
      if (isCurrent && docs) setClinicDoctors(docs);
    });

    return () => {
      isCurrent = false;
    };
  }, [activeBranchId]);

  // Warm the booking metadata cache on idle so the booking modal's upper section (branch / visit
  // mode / medical type / practitioner) paints instantly on first open instead of waiting for a
  // cold booking-context round-trip. metaOnly=1 skips the heavy per-date slot evaluation.
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    let cancelled = false;
    const warm = () => {
      if (cancelled) return;
      const params = new URLSearchParams({ metaOnly: "1" });
      if (activeBranchId) params.set("branchId", activeBranchId);
      void fetch(`/api/crm/appointments/booking-context?${params.toString()}`)
        .then((res) => res.json())
        .then((data) => {
          if (cancelled || !data?.success || !Array.isArray(data.branches)) return;
          const orgKey = window.localStorage.getItem("hms_last_active_org_id") || "default";
          writeSwrCache("booking:meta:v1", {
            orgKey,
            branches: data.branches,
            allAppointmentTypes: data.allAppointmentTypes,
            allDoctors: data.allDoctors,
            selectedBranchId: data.selectedBranchId,
            selectedTypeId: data.selectedTypeId,
            selectedDoctorId: data.selectedDoctorId,
          });
        })
        .catch(() => {});
    };
    const ric = (window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    }).requestIdleCallback;
    const cic = (window as unknown as { cancelIdleCallback?: (id: number) => void })
      .cancelIdleCallback;
    const id = ric ? ric(warm, { timeout: 2500 }) : window.setTimeout(warm, 1000);
    return () => {
      cancelled = true;
      if (ric && cic) cic(id as number);
      else window.clearTimeout(id as number);
    };
  }, [activeBranchId]);

  const doctorList = React.useMemo(() => {
    const list = [{ id: "all", name: "All Doctors & Clinics" }];
    for (const d of clinicDoctors) {
      list.push({ id: d.id, name: `${d.name} (${d.dept})` });
    }
    return list;
  }, [clinicDoctors]);

  const loadSeqRef = React.useRef(0);

  // 2. Fetch real appointments from PostgreSQL database scoped around active month + selectedDate
  const loadAppointments = React.useCallback(
    async (opts?: {
      overrideDate?: string;
      overrideBranchId?: string | null;
      skipSwrHydrate?: boolean;
    }) => {
      const seq = ++loadSeqRef.current;
      try {
        setIsLoadingAppointments(true);
        const monthFirst = new Date(currentYear, currentMonth, 1);
        monthFirst.setDate(monthFirst.getDate() - 7);
        const monthLast = new Date(currentYear, currentMonth + 1, 0);
        monthLast.setDate(monthLast.getDate() + 7);
        let startDate = getLocalDateStr(monthFirst);
        let endDate = getLocalDateStr(monthLast);
        const target = opts?.overrideDate || selectedDate;
        if (target) {
          if (target < startDate) startDate = target;
          if (target > endDate) endDate = target;
        }

        const effectiveBranchId =
          opts?.overrideBranchId !== undefined ? opts.overrideBranchId : activeBranchId;

        const params = new URLSearchParams({
          startDate,
          endDate,
          limit: "500",
          sort: "recent",
        });
        if (effectiveBranchId) {
          params.set("branchId", effectiveBranchId);
        }
        const cacheKey = `appts:list:${effectiveBranchId || "all"}:${startDate}:${endDate}`;
        if (!opts?.skipSwrHydrate) {
          const cachedAppts = readSwrCache<Appointment[]>(cacheKey);
          if (cachedAppts && seq === loadSeqRef.current) {
            setDbAppointments(cachedAppts);
          }
        }

        const res = await fetch(`/api/crm/appointments?${params.toString()}`);
        const data = await res.json().catch(() => ({}));
        if (seq !== loadSeqRef.current) return;

        if (data.success && Array.isArray(data.appointments)) {
          const mapped = data.appointments.map((a: Record<string, unknown>) =>
            mapDbAppointmentToUi(a)
          );
          setDbAppointments(mapped);
          writeSwrCache(cacheKey, mapped);
        }
      } catch (err) {
        console.error("Failed to load DB appointments:", err);
      } finally {
        if (seq === loadSeqRef.current) {
          setIsLoadingAppointments(false);
        }
      }
    },
    [currentYear, currentMonth, selectedDate, activeBranchId]
  );

  React.useEffect(() => {
    void Promise.resolve().then(() => loadAppointments());
  }, [loadAppointments]);

  const activeAppointments = dbAppointments;

  // Breaks and leave of the month on screen, from the clinic's database
  const [doctorBreaks, setDoctorBreaks] = React.useState<DoctorBreak[]>([]);
  const breakLoadRef = React.useRef(0);
  const loadBreaks = React.useCallback(async () => {
    const seq = ++breakLoadRef.current;
    const monthStart = getLocalDateStr(new Date(currentYear, currentMonth, 1));
    const monthEnd = getLocalDateStr(new Date(currentYear, currentMonth + 1, 0));
    const params = new URLSearchParams({
      from: selectedDate < monthStart ? selectedDate : monthStart,
      to: selectedDate > monthEnd ? selectedDate : monthEnd,
    });
    if (activeBranchId) params.set("branchId", activeBranchId);
    const res = await fetch(`/api/crm/schedules/breaks?${params}`).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (seq === breakLoadRef.current && res?.ok && Array.isArray(data?.breaks)) {
      setDoctorBreaks(data.breaks);
    }
  }, [currentYear, currentMonth, selectedDate, activeBranchId]);
  React.useEffect(() => {
    void Promise.resolve().then(loadBreaks);
  }, [loadBreaks]);

  useKeepFresh(() => Promise.all([loadAppointments({ skipSwrHydrate: true }), loadBreaks()]), {
    everyMs: 45_000,
    events: ["hms-appointments-updated"],
  });

  // Only show real, non-demo, non-walk-in appointments (e.g. WhatsApp / online / phone) awaiting doctor approval
  const pendingApprovalAppointments = React.useMemo(
    () =>
      activeAppointments.filter((a) => {
        if (a.status !== "pending_approval") return false;
        const name = (a.patientName || "").toLowerCase();
        if (name.includes("(demo)") || a.patientId?.startsWith("pat-demo")) return false;
        const channel = (a.bookingChannel || "").toUpperCase();
        if (a.source === "walk_in" || channel === "WALK_IN") return false;
        return true;
      }),
    [activeAppointments]
  );

  // Rows for the optional classic table view (day-scoped + doctor filter)
  const tableRows = React.useMemo(
    () =>
      activeAppointments.filter(
        (a) =>
          a.appointmentDate === selectedDate &&
          (selectedDoctorId === "all" || a.doctorId === selectedDoctorId)
      ),
    [activeAppointments, selectedDate, selectedDoctorId]
  );

  // Modals state
  const [breakBlockModalOpen, setBreakBlockModalOpen] = React.useState(false);
  const [availabilityModalOpen, setAvailabilityModalOpen] = React.useState(false);
  const [addPatientModalOpen, setAddPatientModalOpen] = React.useState(false);
  const [bookingModalOpen, setBookingModalOpen] = React.useState(false);
  const [isQuickWalkIn, setIsQuickWalkIn] = React.useState(false);
  const [selectedPatientForBooking, setSelectedPatientForBooking] = React.useState<Patient | null>(null);
  const [selectedEnquiryForBooking, setSelectedEnquiryForBooking] =
    React.useState<EnquiryTicketRow | null>(null);
  const [initialDoctorIdForBooking, setInitialDoctorIdForBooking] = React.useState<string>("");
  const [initialTimeSlotForBooking, setInitialTimeSlotForBooking] = React.useState<string>("");
  const [initialVisitModeForBooking, setInitialVisitModeForBooking] =
    React.useState<VisitBookingMode>("CONSULTATION");
  const [focusSeriesId, setFocusSeriesId] = React.useState<string | null>(null);
  const [mergeModalOpen, setMergeModalOpen] = React.useState(false);
  const [printModalOpen, setPrintModalOpen] = React.useState(false);
  const [selectedAppointment, setSelectedAppointment] = React.useState<Appointment | null>(null);
  const [detailsPopoverOpen, setDetailsPopoverOpen] = React.useState(false);
  const [editingAppointment, setEditingAppointment] = React.useState<Appointment | null>(null);
  const [editModalOpen, setEditModalOpen] = React.useState(false);

  useEvaPageBridge("appointments-page", {
    pageLabel: "Appointments",
    activeBranchId: activeBranchId ?? null,
    moduleState: {
      workspaceTab,
      therapySubView,
      selectedDate,
      selectedDoctorId,
    },
    onAppointmentsControl: async (payload) => {
      if (payload.workspaceTab) setWorkspaceTab(payload.workspaceTab);
      if (payload.therapySubView) setTherapySubView(payload.therapySubView);
      if (payload.selectedDate) setSelectedDate(payload.selectedDate);
      if (payload.doctorId) setSelectedDoctorId(payload.doctorId);

      if (payload.openBooking) {
        const ob = payload.openBooking;
        if (ob.date) setSelectedDate(ob.date);
        // Clear what an earlier booking left behind, so it cannot carry over to this patient.
        setInitialDoctorIdForBooking(ob.doctorId || "");
        setInitialTimeSlotForBooking(ob.timeSlot || "");
        setSelectedPatientForBooking(null);
        const lookup = ob.patientQuery?.trim() ? await findPatientByQuery(ob.patientQuery) : null;
        if (lookup && "patient" in lookup) setSelectedPatientForBooking(lookup.patient);
        setBookingModalOpen(true);
        return lookup && "error" in lookup
          ? { ok: true, label: "Opened booking", error: lookup.error }
          : { ok: true, label: "Opened booking" };
      }
      return true;
    },
  });
  const [moreMenuOpen, setMoreMenuOpen] = React.useState(false);

  // Format header strings
  const formattedSelectedDate = React.useMemo(() => {
    try {
      const parts = selectedDate.split("-");
      const d = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
      return new Intl.DateTimeFormat("en-IN", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      }).format(d);
    } catch {
      return selectedDate;
    }
  }, [selectedDate]);

  const formattedMonthYear = React.useMemo(() => {
    const d = new Date(currentYear, currentMonth, 1);
    return new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric" }).format(d);
  }, [currentYear, currentMonth]);

  // Month navigation handlers
  const handlePrevMonth = () => {
    if (currentMonth === 0) {
      setCurrentMonth(11);
      setCurrentYear((y) => y - 1);
    } else {
      setCurrentMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (currentMonth === 11) {
      setCurrentMonth(0);
      setCurrentYear((y) => y + 1);
    } else {
      setCurrentMonth((m) => m + 1);
    }
  };

  const handleGoToday = () => {
    const today = new Date();
    const y = today.getFullYear();
    const m = today.getMonth();
    const d = String(today.getDate()).padStart(2, "0");
    setCurrentYear(y);
    setCurrentMonth(m);
    setSelectedDate(`${y}-${String(m + 1).padStart(2, "0")}-${d}`);
  };

  // Quick action openers
  const handleOpenWalkIn = () => {
    setSelectedPatientForBooking(null);
    setInitialDoctorIdForBooking("");
    setInitialTimeSlotForBooking("");
    setInitialVisitModeForBooking(workspaceTab === "therapy" ? "CARE_PLAN" : "CONSULTATION");
    setIsQuickWalkIn(true);
    setBookingModalOpen(true);
  };

  const handleOpenNewBooking = () => {
    setSelectedPatientForBooking(null);
    setInitialDoctorIdForBooking("");
    setInitialTimeSlotForBooking("");
    setInitialVisitModeForBooking("CONSULTATION");
    setIsQuickWalkIn(false);
    setBookingModalOpen(true);
  };

  const handleOpenTherapyPlanBooking = () => {
    setSelectedPatientForBooking(null);
    setSelectedEnquiryForBooking(null);
    setInitialDoctorIdForBooking("");
    setInitialTimeSlotForBooking("");
    setInitialVisitModeForBooking("CARE_PLAN");
    setIsQuickWalkIn(false);
    setBookingModalOpen(true);
  };

  const handlePatientCreatedForBooking = (patient: Patient) => {
    setAddPatientModalOpen(false);
    setSelectedPatientForBooking(patient);
    setInitialDoctorIdForBooking("");
    setInitialTimeSlotForBooking("");
    setInitialVisitModeForBooking("CONSULTATION");
    setIsQuickWalkIn(false);
    setBookingModalOpen(true);
  };

  const handleSlotClickToBook = (docId: string, _docName: string, timeSlot: string) => {
    setSelectedDoctorId(docId);
    setSelectedPatientForBooking(null);
    setInitialDoctorIdForBooking(docId);
    setInitialTimeSlotForBooking(timeSlot || "");
    setInitialVisitModeForBooking("CONSULTATION");
    setIsQuickWalkIn(false);
    setBookingModalOpen(true);
  };

  const handleAppointmentClick = (apt: Appointment) => {
    setSelectedAppointment(apt);
    setDetailsPopoverOpen(true);
  };

  const handleStatusTransition = async (aptId: string, newStatus: AppointmentStatus) => {
    const previousApt = dbAppointments.find((a) => a.id === aptId);
    setDbAppointments((prev) =>
      prev.map((a) => (a.id === aptId ? { ...a, status: newStatus } : a))
    );

    try {
      const res = await fetch(`/api/crm/appointments/${aptId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        if (previousApt) {
          setDbAppointments((prev) =>
            prev.map((a) => (a.id === aptId ? previousApt : a))
          );
        }
        toast.error(data.error || "Could not update appointment status");
        return;
      }
      invalidateSwrCache("appts:list:");
      invalidateSwrCache("opd:appts:");
      invalidateSwrCache("dashboard:appts:");
      invalidateSwrCache("staff:directory:");
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("hms-appointments-updated"));
      }
      if (newStatus === "arrived" && previousApt?.patientIsFrequentRescheduler) {
        toast.warning(
          `Checked in. Note: Patient has Frequent Reschedule tag (${previousApt.patientRescheduleCount90d ?? 3}x in 90d).`
        );
      } else if (newStatus === "cancelled") {
        toast.success("Appointment cancelled & freed slot cascaded to waitlist.");
      }
    } catch (e) {
      if (previousApt) {
        setDbAppointments((prev) =>
          prev.map((a) => (a.id === aptId ? previousApt : a))
        );
      }
      toast.error(e instanceof Error ? e.message : "Failed to update appointment status");
    }
  };

  const handleReferToOpd = async (apt: Appointment) => {
    if (
      apt.status === "pending_approval" ||
      apt.status === "cancelled" ||
      apt.status === "no_show"
    ) {
      toast.error(
        "Only scheduled, arrived, or in-consultation appointments can be referred to OPD."
      );
      return;
    }
    const today = getLocalDateStr();
    if (apt.appointmentDate === today && apt.status === "scheduled") {
      await handleStatusTransition(apt.id, "arrived");
    }
    setDetailsPopoverOpen(false);
    router.push(
      `/opd?patientId=${encodeURIComponent(apt.patientId)}&appointmentId=${encodeURIComponent(
        apt.id
      )}`
    );
  };

  const handleExportCsv = () => {
    const list = activeAppointments.filter(
      (a) => a.appointmentDate === selectedDate && (selectedDoctorId === "all" || a.doctorId === selectedDoctorId)
    );
    if (list.length === 0) {
      toast.info("No appointments found for the selected date and doctor.");
      return;
    }
    const headers = "Token,MRD,Patient Name,Phone,Doctor,Department,Date,Time,Priority,Status,Fee,Source\n";
    const rows = list
      .map(
        (a) =>
          `"${a.tokenNumber}","${a.patientUhid}","${a.patientName}","${a.patientPhone}","${a.doctorName}","${a.department}","${a.appointmentDate}","${a.timeSlot}","${a.priority}","${a.status}","${a.consultationFee}","${a.source || "sys"}"`
      )
      .join("\n");
    const blob = new Blob([headers + rows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `Schedule_${selectedDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${list.length} appointment(s) to CSV.`);
    setMoreMenuOpen(false);
  };

  return (
    <div className="flex flex-col min-h-screen bg-slate-50/50 pb-8 space-y-3">
      {/* =========================================================================
          PAGE HEADER: Title + secondary actions + single primary CTA
         ========================================================================= */}
      <header className="rounded-xl border border-slate-200 bg-white shadow-xs px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        {/* Left: Title */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-9 w-9 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center shrink-0">
            <CalendarIcon className="h-5 w-5 text-[#2563EB]" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-bold tracking-tight text-slate-900 truncate">
              Appointments &amp; Queue
            </h1>
            <p className="text-[11px] text-slate-500 truncate">
              Manage bookings, patient queue, and doctor schedules
            </p>
          </div>
        </div>

        {/* Right: Actions (single primary CTA) */}
        <div className="flex items-center flex-wrap gap-1.5 text-xs">
          {/* Break & Block */}
          <button
            type="button"
            onClick={() => setBreakBlockModalOpen(true)}
            className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-medium hover:bg-slate-50 hover:border-slate-300 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
            title="Block doctor hours for lunch, OT surgeries, or leave"
          >
            <Coffee className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            <span className="hidden sm:inline">Break &amp; Block</span>
          </button>

          {/* Doctor Availability */}
          <button
            type="button"
            onClick={() => setAvailabilityModalOpen(true)}
            className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-medium hover:bg-slate-50 hover:border-slate-300 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
            title="Configure weekly doctor shifts and slot durations"
          >
            <Clock className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            <span className="hidden sm:inline">Doctor Availability</span>
          </button>

          {/* AI Copilot Deep-Link */}
          <button
            type="button"
            onClick={() =>
              router.push(
                selectedDoctorId && selectedDoctorId !== "all"
                  ? `/dashboard/copilot?doctorId=${selectedDoctorId}`
                  : "/dashboard/copilot"
              )
            }
            className="h-8 px-2.5 rounded-lg border border-violet-200 bg-violet-50 text-violet-700 font-semibold hover:bg-violet-100 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
            title="Open Doctor AI Copilot workspace"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-violet-500" />
            <span className="hidden sm:inline">AI Copilot</span>
          </button>

          <div className="hidden xl:block h-5 w-px bg-slate-200 mx-0.5 shrink-0" />

          {/* Add Patient */}
          <button
            type="button"
            onClick={() => setAddPatientModalOpen(true)}
            className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-medium hover:bg-slate-50 hover:border-slate-300 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
            title="Fast 30-second patient registration"
          >
            <UserPlus className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            <span className="hidden sm:inline">Add Patient</span>
          </button>

          {/* Add Walk-In Appointment (single primary CTA) */}
          <button
            type="button"
            onClick={handleOpenWalkIn}
            className="h-8 px-3 rounded-lg bg-[#2563EB] text-white font-semibold hover:bg-blue-700 shadow-xs transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
            title="Book immediate walk-in consultation token"
          >
            <Zap className="h-3.5 w-3.5 fill-white shrink-0" />
            <span>Add Walk-In</span>
          </button>

          {/* More Menu (Three Dots) */}
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setMoreMenuOpen((v) => !v)}
              className="h-8 w-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:border-slate-300 transition-colors cursor-pointer flex items-center justify-center"
              title="More actions"
              aria-label="More actions"
              aria-expanded={moreMenuOpen}
            >
              <MoreVertical className="h-4 w-4" />
            </button>

            {moreMenuOpen && (
              <div
                className="absolute right-0 mt-2 w-52 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-50 text-slate-800"
                onClick={() => setMoreMenuOpen(false)}
              >
                <button
                  type="button"
                  onClick={() => setPrintModalOpen(true)}
                  className="w-full text-left px-3.5 py-2 text-xs hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                >
                  <Printer className="h-4 w-4 text-slate-600" />
                  <span>Print Cabin Day Roster</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="w-full text-left px-3.5 py-2 text-xs hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                >
                  <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                  <span>Export to Excel/CSV</span>
                </button>
                <div className="h-px bg-slate-100 my-1" />
                <button
                  type="button"
                  onClick={() => setShowTableView((v) => !v)}
                  className="w-full text-left px-3.5 py-2 text-xs hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                >
                  <TableIcon className="h-4 w-4 text-blue-600" />
                  <span>{showTableView ? "Hide Classic Table" : "Show Classic Table"}</span>
                </button>
                <div className="h-px bg-slate-100 my-1" />
                <button
                  type="button"
                  onClick={() => router.push("/settings/schedules")}
                  className="w-full text-left px-3.5 py-2 text-xs hover:bg-slate-50 flex items-center gap-2 cursor-pointer text-slate-700"
                >
                  <CalendarDays className="h-4 w-4 text-blue-600" />
                  <span>Doctor Schedules & Leaves</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Workspace Tab Strip: Calendar | Enquiries & Intake | Waitlist | Therapy */}
      <div
        role="tablist"
        aria-label="Appointments workspace sections"
        className="flex items-center gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xs"
      >
        {WORKSPACE_TABS.map((tab) => {
          const active = workspaceTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setWorkspaceTab(tab.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer shrink-0 focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1 ${
                active
                  ? "bg-[#2563EB] text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* =========================================================================
          CALENDAR TOOLBAR (Calendar tab only): Date indicator, Month Navigator,
          Doctor Filter, View Switcher
         ========================================================================= */}
      {workspaceTab === "calendar" && (
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs px-3 py-2.5 flex flex-wrap items-center justify-between gap-3">
        {/* Left: Drawer toggle + Selected Date */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setDrawerCollapsed((c) => !c)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0 focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1"
            title={drawerCollapsed ? "Expand queue drawer" : "Collapse queue drawer"}
            aria-label={drawerCollapsed ? "Expand queue drawer" : "Collapse queue drawer"}
          >
            {drawerCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
          <span className="text-sm font-semibold text-slate-800 truncate">{formattedSelectedDate}</span>
        </div>

        {/* Center: Month Navigator & Today */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handlePrevMonth}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1"
            title="Previous month"
            aria-label="Previous month"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="text-sm font-bold text-slate-800 min-w-[130px] text-center select-none tabular-nums">
            {formattedMonthYear}
          </span>
          <button
            type="button"
            onClick={handleNextMonth}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1"
            title="Next month"
            aria-label="Next month"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleGoToday}
            className="text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer ml-1 focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1"
          >
            Today
          </button>
        </div>

        {/* Right: Doctor Filter + View Switcher */}
        <div className="flex items-center gap-2">
          <select
            value={selectedDoctorId}
            onChange={(e) => setSelectedDoctorId(e.target.value)}
            aria-label="Filter by doctor"
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
          >
            {doctorList.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>

          <div
            className="flex items-center border border-slate-200 rounded-lg p-0.5 bg-slate-50/70"
            role="group"
            aria-label="Calendar view"
          >
            {VIEW_MODES.map(({ mode, label, Icon }) => {
              const active = viewMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setViewMode(mode)}
                  aria-label={label}
                  aria-pressed={active}
                  title={label}
                  className={`p-1.5 rounded-md transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                    active
                      ? "bg-white text-[#2563EB] shadow-xs"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </button>
              );
            })}
          </div>
        </div>
      </div>
      )}

      {/* Pending Doctor Approval Queue Banner (real non-walk-in bookings e.g. WhatsApp/Online) */}
      {pendingApprovalAppointments.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-amber-900">
            <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
            <span className="font-bold">
              {pendingApprovalAppointments.length} Appointment(s) Awaiting Doctor Approval
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {pendingApprovalAppointments.slice(0, 4).map((pa) => (
              <button
                key={pa.id}
                type="button"
                onClick={() => handleAppointmentClick(pa)}
                className="px-2.5 py-1 rounded-md bg-white border border-amber-300 text-amber-900 font-medium hover:bg-amber-100 cursor-pointer"
              >
                {pa.patientName} • {pa.appointmentTypeName || pa.department} ({pa.appointmentDate})
              </button>
            ))}
          </div>
        </div>
      )}

      {workspaceTab === "therapy" ? (
        <div className="space-y-2">
          <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-0.5 shadow-2xs">
            <button
              type="button"
              onClick={() => setTherapySubView("grid")}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                therapySubView === "grid"
                  ? "bg-[#2563EB] text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              }`}
            >
              Slot Grid (S1–S6+)
            </button>
            <button
              type="button"
              onClick={() => setTherapySubView("plans")}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                therapySubView === "plans"
                  ? "bg-[#2563EB] text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              }`}
            >
              Therapy Plans &amp; Progress
            </button>
          </div>

          {therapySubView === "grid" ? (
            <TherapySlotsBoard
              branchId={activeBranchId || null}
              onOpenPlanProgress={(seriesId) => {
                setFocusSeriesId(seriesId);
                setTherapySubView("plans");
              }}
            />
          ) : (
            <TherapySeriesPanel
              activeBranchId={activeBranchId}
              focusSeriesId={focusSeriesId}
              onFocusHandled={() => setFocusSeriesId(null)}
              onOpenBooking={handleOpenTherapyPlanBooking}
              onAppointmentsChanged={() => {
                invalidateSwrCache("appts:list:");
                void loadAppointments({ skipSwrHydrate: true });
              }}
            />
          )}
        </div>
      ) : workspaceTab === "enquiries" || workspaceTab === "waitlist" ? (
        <EnquiriesWaitlistPanel
          mode={workspaceTab}
          onBookFromEnquiry={(ticket) => {
            setSelectedPatientForBooking(null);
            setSelectedEnquiryForBooking(ticket);
            setIsQuickWalkIn(ticket.channel === "WALK_IN");
            setBookingModalOpen(true);
          }}
          onOpenMergeModal={() => setMergeModalOpen(true)}
          onAppointmentsChanged={() => {
            loadAppointments();
          }}
        />
      ) : (
        <>
          {/* =========================================================================
              MAIN CALENDAR VIEWPORT: Left Queue Drawer + Right Calendar Surface
             ========================================================================= */}
          <div className="flex flex-col lg:flex-row items-stretch lg:items-start gap-3 w-full">
        {/* Left Drawer Panel */}
        <AppointmentQueueDrawer
          selectedDate={selectedDate}
          appointments={activeAppointments}
          selectedDoctorId={selectedDoctorId}
          collapsed={drawerCollapsed}
          onToggleCollapse={() => setDrawerCollapsed((c) => !c)}
          onOpenBooking={handleOpenNewBooking}
          onStatusTransition={handleStatusTransition}
          onSelectAppointment={handleAppointmentClick}
          onReferToOpd={handleReferToOpd}
          onEditAppointment={(apt) => {
            setEditingAppointment(apt);
            setEditModalOpen(true);
          }}
        />

        {/* Right Calendar Grid Container */}
        <div className="flex-1 w-full min-w-0 transition-all">
          {viewMode === "matrix" && (
            <AppointmentMatrixGrid
              year={currentYear}
              month={currentMonth}
              selectedDate={selectedDate}
              appointments={activeAppointments}
              selectedDoctorId={selectedDoctorId}
              onSelectDate={(newDate) => setSelectedDate(newDate)}
              onSelectAppointment={handleAppointmentClick}
            />
          )}

          {viewMode === "day" && (
            <AppointmentDayView
              selectedDate={selectedDate}
              appointments={activeAppointments}
              breaks={doctorBreaks}
              doctors={clinicDoctors}
              selectedDoctorId={selectedDoctorId}
              onSlotClick={handleSlotClickToBook}
              onSelectAppointment={handleAppointmentClick}
            />
          )}

          {viewMode === "week" && (
            <AppointmentWeekView
              selectedDate={selectedDate}
              appointments={activeAppointments}
              selectedDoctorId={selectedDoctorId}
              onSelectDate={(newDate) => setSelectedDate(newDate)}
              onSelectAppointment={handleAppointmentClick}
            />
          )}

          {viewMode === "month" && (
            <AppointmentMonthView
              year={currentYear}
              month={currentMonth}
              selectedDate={selectedDate}
              appointments={activeAppointments}
              selectedDoctorId={selectedDoctorId}
              onSelectDate={(newDate) => setSelectedDate(newDate)}
              onSelectAppointment={handleAppointmentClick}
            />
          )}
        </div>
      </div>
        </>
      )}

      {/* =========================================================================
          OPTIONAL CLASSIC TABLE VIEW (Toggled from ⋮ More Menu)
         ========================================================================= */}
      {showTableView && (
        <div className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-xs p-4">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100 mb-3">
            <div className="flex items-baseline gap-2 min-w-0">
              <h2 className="text-sm font-bold text-slate-800 shrink-0">Classic Schedule Ledger</h2>
              <span className="text-[11px] text-slate-500 truncate">
                {formattedSelectedDate}
                {tableRows.length > 0 ? ` • ${tableRows.length} booking(s)` : ""}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowTableView(false)}
              aria-label="Close classic table view"
              title="Close classic table view"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0 focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-16 text-center">Token</TableHead>
                <TableHead>Patient Details</TableHead>
                <TableHead>Doctor & Dept</TableHead>
                <TableHead>Slot</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead>Status Transition</TableHead>
                <TableHead className="text-right">Consultation Fee</TableHead>
                <TableHead className="text-right">OPD</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tableRows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-6 text-center text-xs text-slate-500">
                    No appointments for {formattedSelectedDate}.
                  </TableCell>
                </TableRow>
              ) : (
                tableRows.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="text-center font-mono font-bold text-base text-[#1976D2]">
                      #{item.tokenNumber}
                    </TableCell>
                    <TableCell>
                      <div className="font-semibold text-slate-900 text-xs">{item.patientName}</div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {item.patientUhid} • {item.patientPhone}
                      </div>
                      {item.sessionNumber && item.totalSessions && (
                        <div className="text-[10px] font-semibold text-indigo-700 mt-0.5">
                          Session {item.sessionNumber}/{item.totalSessions}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="font-medium text-slate-900 text-xs">{item.doctorName}</div>
                      <div className="text-[11px] text-slate-500">{item.department}</div>
                    </TableCell>
                    <TableCell>
                      {item.visitType === "TELECOMMUNICATION" ? (
                        <div className="space-y-0.5">
                          <div className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700">
                            Teleconsultation
                          </div>
                          <div className="text-[10px] text-slate-500 font-mono tabular-nums">
                            {formatSlot12h(item.timeSlot)}
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-0.5">
                          <div className="text-xs font-semibold text-slate-900 flex items-center gap-1 tabular-nums">
                            <Clock className="h-3 w-3 text-slate-400 shrink-0" />
                            {formatSlot12h(item.timeSlot)}
                          </div>
                          <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.2 text-[9px] font-semibold text-slate-600">
                            On Centre
                          </span>
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          item.priority === "emergency"
                            ? "danger"
                            : item.priority === "urgent"
                            ? "warning"
                            : "outline"
                        }
                      >
                        {item.priority}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <select
                        value={item.status}
                        onChange={(e) =>
                          handleStatusTransition(item.id, e.target.value as AppointmentStatus)
                        }
                        aria-label={`Status for ${item.patientName}`}
                        className={`h-7 px-2 rounded-md text-xs font-semibold border focus-visible:ring-2 focus-visible:ring-[#2563EB] ${getAppointmentStatusMeta(item.status).chip}`}
                      >
                        {(Object.keys(APPOINTMENT_STATUS_META) as AppointmentStatus[]).map(
                          (status) => (
                            <option key={status} value={status}>
                              {APPOINTMENT_STATUS_META[status].label}
                            </option>
                          )
                        )}
                      </select>
                    </TableCell>
                    <TableCell className="text-right font-mono font-bold text-slate-900 text-xs">
                      {formatCurrencyINR(item.consultationFee)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {item.status === "scheduled" && (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => void handleStatusTransition(item.id, "arrived")}
                            className="h-7 text-[11px] bg-amber-600 hover:bg-amber-700 text-white"
                          >
                            Confirm Arrival
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={
                            item.status === "pending_approval" ||
                            item.status === "cancelled" ||
                            item.status === "no_show"
                          }
                          onClick={() => void handleReferToOpd(item)}
                          className="h-7 text-[11px] border-indigo-200 text-indigo-700 hover:bg-indigo-50"
                        >
                          Refer to OPD
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      )}

      {/* =========================================================================
          ALL MODAL DIALOGS
         ========================================================================= */}
      {/* 1. Doctor Break & Slot Block */}
      <DoctorBreakBlockModal
        open={breakBlockModalOpen}
        onOpenChange={setBreakBlockModalOpen}
        selectedDate={selectedDate}
        doctors={clinicDoctors}
        breaks={doctorBreaks}
        branchId={activeBranchId || null}
        onChanged={loadBreaks}
      />

      {/* 2. Doctor Availability Shifts */}
      <DoctorAvailabilityModal
        open={availabilityModalOpen}
        onOpenChange={setAvailabilityModalOpen}
        doctors={clinicDoctors}
      />

      {/* 3. Quick Patient Registration */}
      <QuickPatientRegistrationModal
        open={addPatientModalOpen}
        onOpenChange={setAddPatientModalOpen}
        onPatientCreated={handlePatientCreatedForBooking}
      />

      {/* 5. Appointment Booking Dialog (Walk-in or Slot) */}
      <AppointmentBookingModal
        open={bookingModalOpen}
        onOpenChange={(v) => {
          setBookingModalOpen(v);
          if (!v) {
            setSelectedEnquiryForBooking(null);
            setInitialDoctorIdForBooking("");
            setInitialTimeSlotForBooking("");
          }
        }}
        isQuickWalkIn={isQuickWalkIn}
        initialPatient={selectedPatientForBooking}
        initialDate={selectedDate}
        initialDoctorId={initialDoctorIdForBooking || undefined}
        initialTimeSlot={initialTimeSlotForBooking || undefined}
        initialVisitMode={initialVisitModeForBooking}
        initialEnquiryTicket={selectedEnquiryForBooking}
        onBookSuccess={(booked) => {
          setSelectedPatientForBooking(null);
          setSelectedEnquiryForBooking(null);
          setInitialDoctorIdForBooking("");
          setInitialTimeSlotForBooking("");
          setInitialVisitModeForBooking("CONSULTATION");
          invalidateSwrCache("appts:list:");
          invalidateSwrCache("opd:appts:");
          invalidateSwrCache("dashboard:appts:");
          invalidateSwrCache("staff:directory:");
          if (typeof window !== "undefined") {
            window.dispatchEvent(new Event("hms-appointments-updated"));
          }

          if (booked) {
            setDbAppointments((prev) => [booked, ...prev.filter((a) => a.id !== booked.id)]);
            if (
              (booked as Appointment & { therapyStationNumber?: number | null })
                .therapyStationNumber
            ) {
              setWorkspaceTab("therapy");
              setTherapySubView("grid");
            }
            if (booked.appointmentDate && booked.appointmentDate !== selectedDate) {
              setSelectedDate(booked.appointmentDate);
              const [yStr, mStr] = booked.appointmentDate.split("-");
              const yNum = Number(yStr);
              const mNum = Number(mStr);
              if (Number.isFinite(yNum) && Number.isFinite(mNum)) {
                setCurrentYear(yNum);
                setCurrentMonth(mNum - 1);
              }
            }
            if (
              selectedDoctorId !== "all" &&
              booked.doctorId &&
              booked.doctorId !== selectedDoctorId
            ) {
              setSelectedDoctorId("all");
            }
            const bookedBranchId = booked.branchId || null;
            if (activeBranchId && bookedBranchId !== activeBranchId && typeof window !== "undefined") {
              window.dispatchEvent(
                new CustomEvent("hms-set-branch", {
                  detail: { branchId: bookedBranchId || "all" },
                })
              );
            }
            void loadAppointments({
              overrideDate: booked.appointmentDate,
              overrideBranchId:
                activeBranchId && bookedBranchId !== activeBranchId
                  ? bookedBranchId
                  : undefined,
              skipSwrHydrate: true,
            });
          } else {
            void loadAppointments({ skipSwrHydrate: true });
          }
        }}
      />

      {/* 5b. Duplicate Patient Merge Modal */}
      <PatientMergeModal
        open={mergeModalOpen}
        onOpenChange={setMergeModalOpen}
        onMerged={() => {
          invalidateSwrCache("appts:list:");
          invalidateSwrCache("opd:");
          void loadAppointments({ skipSwrHydrate: true });
        }}
      />

      {/* 6. Printable Cabin Day Schedule Sheet */}
      <PrintDayScheduleModal
        open={printModalOpen}
        onOpenChange={setPrintModalOpen}
        selectedDate={selectedDate}
        selectedDoctorId={selectedDoctorId}
        appointments={activeAppointments}
        activeBranchId={activeBranchId || null}
      />

      {/* 7. Appointment Action / Details Popover */}
      <AppointmentDetailsPopover
        appointment={selectedAppointment}
        open={detailsPopoverOpen}
        onOpenChange={setDetailsPopoverOpen}
        onStatusTransition={handleStatusTransition}
        onReferToOpd={handleReferToOpd}
        onReschedule={(_aptId, _date, _slot) => {
          invalidateSwrCache("appts:list:");
          invalidateSwrCache("opd:appts:");
          void loadAppointments({ skipSwrHydrate: true });
        }}
        onApprovalChanged={() => {
          invalidateSwrCache("appts:list:");
          invalidateSwrCache("opd:appts:");
          void loadAppointments({ skipSwrHydrate: true });
        }}
        onViewSeries={(seriesId) => {
          setDetailsPopoverOpen(false);
          setFocusSeriesId(seriesId);
          setWorkspaceTab("therapy");
        }}
      />

      {/* 8. Quick Edit Appointment & Patient Modal */}
      <EditAppointmentModal
        appointment={editingAppointment}
        open={editModalOpen}
        onOpenChange={setEditModalOpen}
        onSaved={(updated) => {
          setDbAppointments((prev) =>
            prev.map((a) => (a.id === updated.id ? updated : a))
          );
          if (updated.appointmentDate && updated.appointmentDate !== selectedDate) {
            setSelectedDate(updated.appointmentDate);
            const [yStr, mStr] = updated.appointmentDate.split("-");
            const yNum = Number(yStr);
            const mNum = Number(mStr);
            if (Number.isFinite(yNum) && Number.isFinite(mNum)) {
              setCurrentYear(yNum);
              setCurrentMonth(mNum - 1);
            }
          }
          void loadAppointments({
            overrideDate: updated.appointmentDate,
            skipSwrHydrate: true,
          });
        }}
      />

      {/* 9. Real-Time Branch-Scoped "Call to Cabin" Popup */}
      <CabinCallBanner activeBranchId={activeBranchId} />
    </div>
  );
}
