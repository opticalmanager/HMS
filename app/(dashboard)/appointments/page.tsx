"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Calendar as CalendarIcon,
  Plus,
  Zap,
  Coffee,
  Clock,
  Users,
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
  Columns,
  Search,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useClinicalStore, clinicalStore } from "@/services/clinical-store";
import { formatCurrencyINR } from "@/utils/formatting";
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
import { QuickPatientDirectoryModal } from "@/components/appointments/QuickPatientDirectoryModal";
import { QuickPatientRegistrationModal } from "@/components/appointments/QuickPatientRegistrationModal";
import { AppointmentBookingModal } from "@/components/appointments/AppointmentBookingModal";
import { PrintDayScheduleModal } from "@/components/appointments/PrintDayScheduleModal";
import { AppointmentDetailsPopover } from "@/components/appointments/AppointmentDetailsPopover";
import {
  EnquiriesWaitlistPanel,
  type EnquiryTicketRow,
} from "@/components/appointments/EnquiriesWaitlistPanel";
import { PatientMergeModal } from "@/components/appointments/PatientMergeModal";

export default function AppointmentsPage() {
  const router = useRouter();
  const store = useClinicalStore();

  const [clinicDoctors, setClinicDoctors] = React.useState<{ id: string; name: string; dept: string }[]>([]);
  const [dbAppointments, setDbAppointments] = React.useState<Appointment[]>([]);
  const [isLoadingAppointments, setIsLoadingAppointments] = React.useState(true);

  // Calendar Navigation State (Default to today's date)
  const todayStr = React.useMemo(() => new Date().toISOString().split("T")[0], []);
  const [selectedDate, setSelectedDate] = React.useState<string>(todayStr);
  const [currentYear, setCurrentYear] = React.useState<number>(new Date().getFullYear());
  const [currentMonth, setCurrentMonth] = React.useState<number>(new Date().getMonth()); // 0-indexed
  const [viewMode, setViewMode] = React.useState<CalendarViewType>("matrix");
  const [workspaceTab, setWorkspaceTab] = React.useState<"calendar" | "enquiries" | "waitlist">(
    "calendar"
  );
  const [selectedDoctorId, setSelectedDoctorId] = React.useState<string>("all");
  const [drawerCollapsed, setDrawerCollapsed] = React.useState<boolean>(false);
  const [showTableView, setShowTableView] = React.useState<boolean>(false);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const tabParam = new URLSearchParams(window.location.search).get("tab");
    if (tabParam === "enquiries" || tabParam === "waitlist" || tabParam === "calendar") {
      const id = window.setTimeout(() => setWorkspaceTab(tabParam), 0);
      return () => window.clearTimeout(id);
    }
  }, []);

  // 1. Fetch real active clinic doctors from PostgreSQL
  React.useEffect(() => {
    let isCurrent = true;
    fetch("/api/crm/doctors")
      .then((res) => res.json())
      .then((data) => {
        if (!isCurrent) return;
        if (data.success && Array.isArray(data.doctors)) {
          setClinicDoctors(
            data.doctors.map((d: any) => ({
              id: d.id,
              name: d.fullName.startsWith("Dr.") ? d.fullName : `Dr. ${d.fullName}`,
              dept: d.specialty || "General Medicine",
            }))
          );
        }
      })
      .catch((e) => console.error("Failed to load clinic doctors:", e));

    return () => {
      isCurrent = false;
    };
  }, []);

  const doctorList = React.useMemo(() => {
    const list = [{ id: "all", name: "All Doctors & Clinics" }];
    if (clinicDoctors.length > 0) {
      for (const d of clinicDoctors) {
        list.push({ id: d.id, name: `${d.name} (${d.dept})` });
      }
    } else {
      const docs = store.staff.filter(
        (s) =>
          s.role === "doctor" ||
          s.role.includes("doctor") ||
          s.role.includes("consultant") ||
          s.role.includes("specialist")
      );
      for (const d of docs) {
        list.push({ id: d.id, name: `${d.name} (${d.department})` });
      }
    }
    return list;
  }, [clinicDoctors, store.staff]);

  // 2. Fetch real appointments from PostgreSQL database
  const loadAppointments = React.useCallback(async () => {
    try {
      setIsLoadingAppointments(true);
      const res = await fetch("/api/crm/appointments?limit=200");
      const data = await res.json().catch(() => ({}));
      if (data.success && Array.isArray(data.appointments)) {
        setDbAppointments(
          data.appointments.map((a: any) => ({
            id: a.id,
            organizationId: a.organizationId,
            branchId: a.branchId || "br-main-001",
            branchName: a.branchName || undefined,
            branchCode: a.branchCode || undefined,
            appointmentTypeId: a.appointmentTypeId || undefined,
            appointmentTypeName: a.appointmentTypeName || undefined,
            appointmentTypeCode: a.appointmentTypeCode || undefined,
            appointmentTypeCategory: a.appointmentTypeCategory || undefined,
            appointmentTypePreRegMode: a.appointmentTypePreRegMode || undefined,
            durationMinutes: a.durationMinutes ?? undefined,
            bufferMinutes: a.bufferMinutes ?? undefined,
            approvalStatus: a.approvalStatus || undefined,
            requiresDoctorApproval: a.requiresDoctorApproval ?? undefined,
            patientId: a.patientId,
            patientName: a.patientName || "Unknown Patient",
            patientPhone: a.patientPhone || "",
            patientUhid: a.patientUhid || "UHID-GEN",
            patientAgeGroup: a.patientAgeGroup || undefined,
            patientIsFrequentRescheduler: Boolean(a.patientIsFrequentRescheduler),
            patientRescheduleCount90d: a.patientRescheduleCount90d ?? 0,
            patientSpecialRequirements: a.patientSpecialRequirements || undefined,
            doctorId: a.doctorId,
            doctorName: a.doctorName || "Assigned Doctor",
            department: a.department || "General",
            tokenNumber: a.tokenNumber || 1,
            appointmentDate: a.appointmentDate,
            timeSlot: a.timeSlot,
            status: a.status as AppointmentStatus,
            priority: a.priority || "normal",
            source: a.source || "sys",
            bookingChannel: a.bookingChannel || undefined,
            hasReferral: Boolean(a.hasReferral),
            referralSource: a.referralSource || undefined,
            referringDoctorName: a.referringDoctorName || undefined,
            confirmedAt: a.confirmedAt || undefined,
            confirmationSentAt: a.confirmationSentAt || undefined,
            preVisitFormStatus: a.preVisitFormStatus || undefined,
            reminder48hSentAt: a.reminder48hSentAt || undefined,
            reminder2hSentAt: a.reminder2hSentAt || undefined,
            checkInWaitMinutes: a.checkInWaitMinutes ?? undefined,
            consultationNotes: a.consultationNotes || undefined,
            diagnosisSummary: a.diagnosisSummary || undefined,
            treatmentPlan: a.treatmentPlan || undefined,
            recommendedFollowUpDate: a.recommendedFollowUpDate || undefined,
            rescheduleCount: a.rescheduleCount ?? 0,
            rescheduleApprovalStatus: a.rescheduleApprovalStatus || undefined,
            pendingRescheduleJson: a.pendingRescheduleJson || null,
            chiefComplaints: a.chiefComplaints || "",
            consultationFee: Number(a.consultationFee) || 500,
            isPaid: Boolean(a.isPaid),
            createdAt: a.createdAt || new Date().toISOString(),
            updatedAt: a.updatedAt || new Date().toISOString(),
          }))
        );
      }
    } catch (err) {
      console.error("Failed to load DB appointments:", err);
    } finally {
      setIsLoadingAppointments(false);
    }
  }, []);

  React.useEffect(() => {
    const run = async () => {
      await loadAppointments();
    };
    void run();
  }, [loadAppointments]);

  // Merge DB appointments with local store for complete backwards compatibility
  const activeAppointments = React.useMemo(() => {
    if (dbAppointments.length > 0) {
      const seen = new Set(dbAppointments.map((a) => a.id));
      const merged = [...dbAppointments];
      for (const a of store.appointments) {
        if (!seen.has(a.id)) {
          merged.push(a);
        }
      }
      return merged;
    }
    return store.appointments;
  }, [dbAppointments, store.appointments]);

  // Modals state
  const [breakBlockModalOpen, setBreakBlockModalOpen] = React.useState(false);
  const [availabilityModalOpen, setAvailabilityModalOpen] = React.useState(false);
  const [patientDirModalOpen, setPatientDirModalOpen] = React.useState(false);
  const [addPatientModalOpen, setAddPatientModalOpen] = React.useState(false);
  const [bookingModalOpen, setBookingModalOpen] = React.useState(false);
  const [isQuickWalkIn, setIsQuickWalkIn] = React.useState(false);
  const [selectedPatientForBooking, setSelectedPatientForBooking] = React.useState<Patient | null>(null);
  const [selectedEnquiryForBooking, setSelectedEnquiryForBooking] =
    React.useState<EnquiryTicketRow | null>(null);
  const [mergeModalOpen, setMergeModalOpen] = React.useState(false);
  const [printModalOpen, setPrintModalOpen] = React.useState(false);
  const [selectedAppointment, setSelectedAppointment] = React.useState<Appointment | null>(null);
  const [detailsPopoverOpen, setDetailsPopoverOpen] = React.useState(false);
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
    setIsQuickWalkIn(true);
    setBookingModalOpen(true);
  };

  const handleOpenNewBooking = () => {
    setSelectedPatientForBooking(null);
    setIsQuickWalkIn(false);
    setBookingModalOpen(true);
  };

  const handlePatientSelectedForBooking = (patient: Patient) => {
    setPatientDirModalOpen(false);
    setSelectedPatientForBooking(patient);
    setIsQuickWalkIn(false);
    setBookingModalOpen(true);
  };

  const handlePatientCreatedForBooking = (patient: Patient) => {
    setAddPatientModalOpen(false);
    setSelectedPatientForBooking(patient);
    setIsQuickWalkIn(false);
    setBookingModalOpen(true);
  };

  const handleSlotClickToBook = (docId: string, _docName: string, _timeSlot: string) => {
    setSelectedDoctorId(docId);
    setSelectedPatientForBooking(null);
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
      clinicalStore.updateAppointmentStatus(aptId, newStatus);
      if (newStatus === "arrived" && previousApt?.patientIsFrequentRescheduler) {
        toast.warning(
          `Checked in. Note: Patient has Frequent Reschedule tag (${previousApt.patientRescheduleCount90d ?? 3}x in 90d).`
        );
      } else if (newStatus === "cancelled") {
        toast.success("Appointment cancelled & freed slot cascaded to waitlist.");
      }
      void loadAppointments();
    } catch (e) {
      if (previousApt) {
        setDbAppointments((prev) =>
          prev.map((a) => (a.id === aptId ? previousApt : a))
        );
      }
      toast.error(e instanceof Error ? e.message : "Failed to update appointment status");
    }
  };

  const handleExportCsv = () => {
    const list = activeAppointments.filter(
      (a) => a.appointmentDate === selectedDate && (selectedDoctorId === "all" || a.doctorId === selectedDoctorId)
    );
    if (list.length === 0) {
      alert("No appointments found for the selected date and doctor.");
      return;
    }
    const headers = "Token,UHID,Patient Name,Phone,Doctor,Department,Date,Time,Priority,Status,Fee,Source\n";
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
    setMoreMenuOpen(false);
  };

  return (
    <div className="flex flex-col min-h-screen bg-slate-50/50 pb-8 space-y-3">
      {/* =========================================================================
          TOP HEALTHRAY BLUE HEADER BAR
          Exact styling matching the screenshot with rounded pill buttons
         ========================================================================= */}
      <header className="bg-[#1976D2] text-white px-4 py-2.5 shadow-sm rounded-lg flex flex-wrap items-center justify-between gap-3">
        {/* Left Branding / Title */}
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-md bg-white/20 flex items-center justify-center border border-white/30 shadow-xs">
            <CalendarIcon className="h-5 w-5 text-white" />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-white select-none">Calendar</h1>
        </div>

        {/* Right Action Button Pills */}
        <div className="flex items-center flex-wrap gap-2 text-xs">
          {/* Break & Block */}
          <button
            onClick={() => setBreakBlockModalOpen(true)}
            className="px-3 py-1.5 rounded-full border border-white/70 bg-transparent text-white font-medium hover:bg-white/15 transition-colors cursor-pointer flex items-center gap-1.5"
            title="Block doctor hours for lunch, OT surgeries, or leave"
          >
            <Coffee className="h-3.5 w-3.5" />
            <span>Break & Block</span>
          </button>

          {/* Doctor Availability */}
          <button
            onClick={() => setAvailabilityModalOpen(true)}
            className="px-3 py-1.5 rounded-full border border-white/70 bg-transparent text-white font-medium hover:bg-white/15 transition-colors cursor-pointer flex items-center gap-1.5"
            title="Configure weekly doctor shifts and slot durations"
          >
            <Clock className="h-3.5 w-3.5" />
            <span>Doctor Availability</span>
          </button>

          {/* Patient Queue */}
          <button
            onClick={() => {
              if (drawerCollapsed) setDrawerCollapsed(false);
            }}
            className="px-3 py-1.5 rounded-full border border-white/70 bg-transparent text-white font-medium hover:bg-white/15 transition-colors cursor-pointer flex items-center gap-1.5"
            title="View waiting queue in the left drawer"
          >
            <Users className="h-3.5 w-3.5" />
            <span>Patient Queue</span>
          </button>

          {/* AI Copilot Deep-Link */}
          <button
            onClick={() =>
              router.push(
                selectedDoctorId && selectedDoctorId !== "all"
                  ? `/dashboard/copilot?doctorId=${selectedDoctorId}`
                  : "/dashboard/copilot"
              )
            }
            className="px-3 py-1.5 rounded-full border border-white/80 bg-white/15 text-white font-semibold hover:bg-white/25 transition-colors cursor-pointer flex items-center gap-1.5 shadow-2xs"
            title="Open Doctor AI Copilot workspace"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-300" />
            <span>AI Copilot</span>
          </button>

          {/* Clinic / Doctor Dropdown */}
          <div className="relative">
            <select
              value={selectedDoctorId}
              onChange={(e) => setSelectedDoctorId(e.target.value)}
              className="appearance-none px-3.5 py-1.5 pr-7 rounded-full border border-white/70 bg-[#1565C0] text-white font-medium text-xs hover:bg-[#0D47A1] transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-white/50"
            >
              {doctorList.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <ChevronRight className="h-3 w-3 text-white absolute right-2.5 top-2.5 rotate-90 pointer-events-none" />
          </div>

          {/* Patients Directory */}
          <button
            onClick={() => setPatientDirModalOpen(true)}
            className="px-3 py-1.5 rounded-full border border-white/70 bg-transparent text-white font-medium hover:bg-white/15 transition-colors cursor-pointer flex items-center gap-1.5"
            title="Quick patient directory"
          >
            <Users className="h-3.5 w-3.5" />
            <span>Patients</span>
          </button>

          {/* Add Patient */}
          <button
            onClick={() => setAddPatientModalOpen(true)}
            className="px-3 py-1.5 rounded-full border border-white/70 bg-transparent text-white font-medium hover:bg-white/15 transition-colors cursor-pointer flex items-center gap-1.5"
            title="Fast 30-second patient registration"
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>Add Patient</span>
          </button>

          {/* Add Walk-In Appointment */}
          <button
            onClick={handleOpenWalkIn}
            className="px-3.5 py-1.5 rounded-full bg-white text-[#1976D2] font-semibold hover:bg-white/90 shadow-xs transition-colors cursor-pointer flex items-center gap-1.5"
            title="Book immediate walk-in consultation token"
          >
            <Zap className="h-3.5 w-3.5 fill-[#1976D2]" />
            <span>Add Walk-In Appointment</span>
          </button>

          {/* More Menu (Three Dots) */}
          <div className="relative">
            <button
              onClick={() => setMoreMenuOpen((v) => !v)}
              className="p-1.5 rounded-full border border-white/70 text-white hover:bg-white/15 transition-colors cursor-pointer"
              title="More actions"
            >
              <MoreVertical className="h-4 w-4" />
            </button>

            {moreMenuOpen && (
              <div
                className="absolute right-0 mt-2 w-52 bg-white rounded-lg shadow-xl border border-slate-200 py-1.5 z-50 text-slate-800"
                onClick={() => setMoreMenuOpen(false)}
              >
                <button
                  onClick={() => setPrintModalOpen(true)}
                  className="w-full text-left px-3.5 py-2 text-xs hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                >
                  <Printer className="h-4 w-4 text-slate-600" />
                  <span>Print Cabin Day Roster</span>
                </button>
                <button
                  onClick={handleExportCsv}
                  className="w-full text-left px-3.5 py-2 text-xs hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                >
                  <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                  <span>Export to Excel/CSV</span>
                </button>
                <div className="h-px bg-slate-100 my-1" />
                <button
                  onClick={() => setShowTableView((v) => !v)}
                  className="w-full text-left px-3.5 py-2 text-xs hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                >
                  <TableIcon className="h-4 w-4 text-blue-600" />
                  <span>{showTableView ? "Hide Classic Table" : "Show Classic Table"}</span>
                </button>
                <div className="h-px bg-slate-100 my-1" />
                <button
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

      {/* =========================================================================
          SUBHEADER ROW: Date indicator, Month Navigator, Doctor Filter, View Switchers
         ========================================================================= */}
      <div className="bg-white border border-slate-200 rounded-lg px-4 py-2.5 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        {/* Left: Selected Date Indicator */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => setDrawerCollapsed((c) => !c)}
            className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            title={drawerCollapsed ? "Expand queue drawer" : "Collapse queue drawer"}
          >
            {drawerCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
          <span className="text-sm font-semibold text-slate-800">{formattedSelectedDate}</span>
        </div>

        {/* Center: Month Navigator (< November 2026 >) & Today */}
        <div className="flex items-center gap-2">
          <button
            onClick={handlePrevMonth}
            className="p-1 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors cursor-pointer"
            title="Previous month"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="text-sm font-bold text-slate-800 min-w-[130px] text-center select-none">
            {formattedMonthYear}
          </span>
          <button
            onClick={handleNextMonth}
            className="p-1 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors cursor-pointer"
            title="Next month"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            onClick={handleGoToday}
            className="text-[11px] font-medium px-2 py-0.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer ml-1"
          >
            Today
          </button>
        </div>

        {/* Right: Doctor Filter Dropdown + 4 View Mode Switchers */}
        <div className="flex items-center gap-3">
          <select
            value={selectedDoctorId}
            onChange={(e) => setSelectedDoctorId(e.target.value)}
            className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700 font-medium focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            {doctorList.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>

          {/* 4 View Switcher Icons: Day, Week, Month, Matrix */}
          <div className="flex items-center border border-slate-200 rounded-md p-0.5 bg-slate-50/70">
            {/* Day */}
            <button
              onClick={() => setViewMode("day")}
              className={`p-1.5 rounded transition-all cursor-pointer ${
                viewMode === "day"
                  ? "bg-white text-blue-600 shadow-2xs font-semibold"
                  : "text-slate-500 hover:text-slate-800"
              }`}
              title="Day view (Hourly slot grid)"
            >
              <CalendarDays className="h-4 w-4" />
            </button>

            {/* Week */}
            <button
              onClick={() => setViewMode("week")}
              className={`p-1.5 rounded transition-all cursor-pointer ${
                viewMode === "week"
                  ? "bg-white text-blue-600 shadow-2xs font-semibold"
                  : "text-slate-500 hover:text-slate-800"
              }`}
              title="Week view (7-day timeline)"
            >
              <CalendarRange className="h-4 w-4" />
            </button>

            {/* Month */}
            <button
              onClick={() => setViewMode("month")}
              className={`p-1.5 rounded transition-all cursor-pointer ${
                viewMode === "month"
                  ? "bg-white text-blue-600 shadow-2xs font-semibold"
                  : "text-slate-500 hover:text-slate-800"
              }`}
              title="Month cards view"
            >
              <Columns className="h-4 w-4 rotate-90" />
            </button>

            {/* Matrix (Active in Screenshot) */}
            <button
              onClick={() => setViewMode("matrix")}
              className={`p-1.5 rounded transition-all cursor-pointer ${
                viewMode === "matrix"
                  ? "bg-white text-blue-600 shadow-2xs font-semibold"
                  : "text-slate-500 hover:text-slate-800"
              }`}
              title="Matrix view (Healthray grid matrix)"
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Phase 3 Workspace Tab Strip: Calendar | Enquiries & Intake | Waitlist Auto-Cascade */}
      <div className="flex items-center gap-1.5 overflow-x-auto bg-white border border-slate-200 rounded-lg p-1.5 shadow-2xs">
        <button
          type="button"
          onClick={() => setWorkspaceTab("calendar")}
          className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
            workspaceTab === "calendar"
              ? "bg-[#2563EB] text-white"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          Calendar &amp; Slot Matrix
        </button>
        <button
          type="button"
          onClick={() => setWorkspaceTab("enquiries")}
          className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
            workspaceTab === "enquiries"
              ? "bg-[#2563EB] text-white"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          Enquiries &amp; Intake SLAs
        </button>
        <button
          type="button"
          onClick={() => setWorkspaceTab("waitlist")}
          className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
            workspaceTab === "waitlist"
              ? "bg-[#2563EB] text-white"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          Waitlist Auto-Cascade &amp; Lifecycle
        </button>
      </div>

      {/* Pending Doctor Approval Queue Banner (e.g., Custom Made Ocular Prosthesis) */}
      {activeAppointments.some((a) => a.status === "pending_approval") && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-amber-900">
            <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
            <span className="font-bold">
              {activeAppointments.filter((a) => a.status === "pending_approval").length} Appointment(s) Awaiting Doctor Approval
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {activeAppointments
              .filter((a) => a.status === "pending_approval")
              .slice(0, 4)
              .map((pa) => (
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

      {workspaceTab === "enquiries" || workspaceTab === "waitlist" ? (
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
              doctorBlocks={store.doctorBlocks}
              selectedDoctorId={selectedDoctorId}
              onSlotClick={handleSlotClickToBook}
              onSelectAppointment={handleAppointmentClick}
            />
          )}

          {viewMode === "week" && (
            <AppointmentWeekView
              selectedDate={selectedDate}
              appointments={activeAppointments}
              doctorBlocks={store.doctorBlocks}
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
        <div className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-xs mt-6 p-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-800">Classic Schedule Ledger View</h2>
              <p className="text-[11px] text-slate-500">
                Detailed table for {formattedSelectedDate}
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowTableView(false)}
              className="text-xs h-7"
            >
              Close Table View
            </Button>
          </div>

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-16 text-center">Token</TableHead>
                <TableHead>Patient Details</TableHead>
                <TableHead>Doctor & Dept</TableHead>
                <TableHead>Date & Slot</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead>Status Transition</TableHead>
                <TableHead className="text-right">Consultation Fee</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {activeAppointments
                .filter(
                  (a) =>
                    a.appointmentDate === selectedDate &&
                    (selectedDoctorId === "all" || a.doctorId === selectedDoctorId)
                )
                .map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="text-center font-mono font-bold text-base text-[#1976D2]">
                      #{item.tokenNumber}
                    </TableCell>
                    <TableCell>
                      <div className="font-semibold text-slate-900 text-xs">{item.patientName}</div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {item.patientUhid} • {item.patientPhone}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="font-medium text-slate-900 text-xs">{item.doctorName}</div>
                      <div className="text-[11px] text-slate-500">{item.department}</div>
                    </TableCell>
                    <TableCell>
                      <div className="text-xs font-semibold text-slate-900">{item.appointmentDate}</div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-1">
                        <Clock className="h-3 w-3 text-slate-400" /> {item.timeSlot}
                      </div>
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
                        className={`h-7 px-2 rounded-md text-xs font-semibold border ${
                          item.status === "in_consultation"
                            ? "bg-purple-50 text-purple-700 border-purple-200"
                            : item.status === "arrived"
                            ? "bg-blue-50 text-[#1976D2] border-blue-200"
                            : item.status === "completed"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-slate-50 text-slate-700 border-slate-200"
                        }`}
                      >
                        <option value="pending_approval">Pending Approval</option>
                        <option value="scheduled">Scheduled</option>
                        <option value="arrived">Arrived (Check-In)</option>
                        <option value="in_consultation">In Consultation</option>
                        <option value="completed">Completed</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                    </TableCell>
                    <TableCell className="text-right font-mono font-bold text-slate-900 text-xs">
                      {formatCurrencyINR(item.consultationFee)}
                    </TableCell>
                  </TableRow>
                ))}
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
      />

      {/* 2. Doctor Availability Shifts */}
      <DoctorAvailabilityModal
        open={availabilityModalOpen}
        onOpenChange={setAvailabilityModalOpen}
      />

      {/* 3. Quick Patient Directory */}
      <QuickPatientDirectoryModal
        open={patientDirModalOpen}
        onOpenChange={setPatientDirModalOpen}
        onBookAppointment={handlePatientSelectedForBooking}
      />

      {/* 4. Quick Patient Registration */}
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
          if (!v) setSelectedEnquiryForBooking(null);
        }}
        isQuickWalkIn={isQuickWalkIn}
        initialPatient={selectedPatientForBooking}
        initialDate={selectedDate}
        initialEnquiryTicket={selectedEnquiryForBooking}
        onBookSuccess={() => {
          setSelectedPatientForBooking(null);
          setSelectedEnquiryForBooking(null);
          loadAppointments();
        }}
      />

      {/* 5b. Duplicate Patient Merge Modal */}
      <PatientMergeModal
        open={mergeModalOpen}
        onOpenChange={setMergeModalOpen}
        onMerged={() => {
          loadAppointments();
        }}
      />

      {/* 6. Printable Cabin Day Schedule Sheet */}
      <PrintDayScheduleModal
        open={printModalOpen}
        onOpenChange={setPrintModalOpen}
        selectedDate={selectedDate}
        selectedDoctorId={selectedDoctorId}
      />

      {/* 7. Appointment Action / Details Popover */}
      <AppointmentDetailsPopover
        appointment={selectedAppointment}
        open={detailsPopoverOpen}
        onOpenChange={setDetailsPopoverOpen}
        onStatusTransition={handleStatusTransition}
        onReschedule={(_aptId, _date, _slot) => {
          loadAppointments();
        }}
        onApprovalChanged={() => {
          loadAppointments();
        }}
      />
    </div>
  );
}
