"use client";

import * as React from "react";
import {
  Plus,
  Pencil,
  Trash2,
  Ban,
  CalendarDays,
  CalendarOff,
  AlertTriangle,
  Send,
  XCircle,
} from "lucide-react";
import { SettingsNav } from "@/components/shell/SettingsNav";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { handleEnterNavigation } from "@/utils/form-navigation";

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

interface ScheduleRecord {
  id: string;
  doctorId: string;
  branchId: string | null;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  slotDurationMins: number;
  isActive: boolean;
}

interface SlotBlockRecord {
  id: string;
  doctorId: string;
  branchId: string | null;
  startAt: string;
  endAt: string;
  reason: string | null;
  createdVia: string;
}

interface MonthlyVisitDateEntry {
  date: string;
  startTime?: string;
  endTime?: string;
  slotDurationMins?: number;
  status: "ACTIVE" | "CANCELLED";
  cancellationReason?: string | null;
}

interface MonthlyVisitCalendarRecord {
  id: string;
  doctorId: string;
  branchId: string;
  calendarMonth: string;
  visitType: "SCHEDULED_VISIT" | "OUTSTATION";
  visitDatesJson: MonthlyVisitDateEntry[];
  status: "DRAFT" | "PUBLISHED" | "CANCELLED";
  publishedAt: string | null;
  cancellationReason: string | null;
  notes: string | null;
}

interface HolidayRecord {
  id: string;
  branchId: string | null;
  holidayDate: string;
  name: string;
  holidayType: "NATIONAL_PUBLIC" | "BRANCH_CLOSURE" | "EMERGENCY_CLOSURE";
  isEmergency: boolean;
  reason: string | null;
  isActive: boolean;
}

interface DoctorLite {
  id: string;
  fullName: string;
  specialty: string;
}

interface BranchLite {
  id: string;
  name: string;
  branchCode: string;
  branchType?: "PRIMARY" | "OUTSTATION";
  visitsPerMonth?: number | null;
}

export default function DoctorSchedulesPage() {
  const [loading, setLoading] = React.useState(true);
  const [schedules, setSchedules] = React.useState<ScheduleRecord[]>([]);
  const [blocks, setBlocks] = React.useState<SlotBlockRecord[]>([]);
  const [visitCalendars, setVisitCalendars] = React.useState<MonthlyVisitCalendarRecord[]>([]);
  const [holidays, setHolidays] = React.useState<HolidayRecord[]>([]);
  const [doctors, setDoctors] = React.useState<DoctorLite[]>([]);
  const [branches, setBranches] = React.useState<BranchLite[]>([]);
  const [activeTab, setActiveTab] = React.useState<
    "schedules" | "calendars" | "holidays" | "blocks"
  >("schedules");
  const [filterBranchId, setFilterBranchId] = React.useState<string>("ALL");

  // Schedule modal state
  const [isAddScheduleOpen, setIsAddScheduleOpen] = React.useState(false);
  const [newDoctorId, setNewDoctorId] = React.useState("");
  const [newBranchId, setNewBranchId] = React.useState("");
  const [newDayOfWeek, setNewDayOfWeek] = React.useState(1);
  const [newStartTime, setNewStartTime] = React.useState("09:30");
  const [newEndTime, setNewEndTime] = React.useState("19:00");
  const [newSlotDuration, setNewSlotDuration] = React.useState(15);
  const [savingSchedule, setSavingSchedule] = React.useState(false);

  // Edit Weekly Schedule state
  const [editingSchedule, setEditingSchedule] = React.useState<ScheduleRecord | null>(null);
  const [editBranchId, setEditBranchId] = React.useState("");
  const [editDayOfWeek, setEditDayOfWeek] = React.useState<number>(1);
  const [editStartTime, setEditStartTime] = React.useState("09:30");
  const [editEndTime, setEditEndTime] = React.useState("19:00");
  const [editSlotDuration, setEditSlotDuration] = React.useState<number>(15);
  const [editIsActive, setEditIsActive] = React.useState<boolean>(true);
  const [savingEditSchedule, setSavingEditSchedule] = React.useState(false);

  const openEditSchedule = (s: ScheduleRecord) => {
    setEditingSchedule(s);
    setEditBranchId(s.branchId || "");
    setEditDayOfWeek(s.dayOfWeek);
    setEditStartTime(s.startTime);
    setEditEndTime(s.endTime);
    setEditSlotDuration(s.slotDurationMins);
    setEditIsActive(s.isActive);
  };

  const handleUpdateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSchedule) return;
    if (editStartTime >= editEndTime) {
      toast.error("Start time must be strictly before end time");
      return;
    }

    try {
      setSavingEditSchedule(true);
      const res = await fetch("/api/crm/schedules", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingSchedule.id,
          branchId: editBranchId || null,
          dayOfWeek: Number(editDayOfWeek),
          startTime: editStartTime,
          endTime: editEndTime,
          slotDurationMins: Number(editSlotDuration),
          isActive: editIsActive,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update schedule");
      }
      toast.success("Doctor schedule updated successfully");
      setEditingSchedule(null);
      void fetchData();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error updating schedule");
    } finally {
      setSavingEditSchedule(false);
    }
  };

  // Block modal state (with 2-step dryRun)
  const [isAddBlockOpen, setIsAddBlockOpen] = React.useState(false);
  const [blockDoctorId, setBlockDoctorId] = React.useState("");
  const [blockBranchId, setBlockBranchId] = React.useState("");
  const [blockStartAt, setBlockStartAt] = React.useState("");
  const [blockEndAt, setBlockEndAt] = React.useState("");
  const [blockReason, setBlockReason] = React.useState("");
  const [blockConflicts, setBlockConflicts] = React.useState<
    Array<{ appointmentId: string; patientName: string; appointmentDate?: string; timeSlot?: string }>
  >([]);
  const [blockNeedsConfirm, setBlockNeedsConfirm] = React.useState(false);
  const [savingBlock, setSavingBlock] = React.useState(false);

  // Monthly Visit Calendar modal state
  const [isCalendarModalOpen, setIsCalendarModalOpen] = React.useState(false);
  const [calDoctorId, setCalDoctorId] = React.useState("");
  const [calBranchId, setCalBranchId] = React.useState("");
  const [calMonth, setCalMonth] = React.useState(() => new Date().toISOString().slice(0, 7));
  const [calVisitType, setCalVisitType] = React.useState<"SCHEDULED_VISIT" | "OUTSTATION">(
    "OUTSTATION"
  );
  const [calDatesText, setCalDatesText] = React.useState("");
  const [calStartTime, setCalStartTime] = React.useState("09:30");
  const [calEndTime, setCalEndTime] = React.useState("19:00");
  const [calPublishNow, setCalPublishNow] = React.useState(true);
  const [calNotes, setCalNotes] = React.useState("");
  const [savingCal, setSavingCal] = React.useState(false);

  // Cancel Visit modal state
  const [cancelTargetCal, setCancelTargetCal] = React.useState<MonthlyVisitCalendarRecord | null>(
    null
  );
  const [cancelVisitDate, setCancelVisitDate] = React.useState("");
  const [cancelReason, setCancelReason] = React.useState("");
  const [cancelAltDates, setCancelAltDates] = React.useState("");
  const [cancellingVisit, setCancellingVisit] = React.useState(false);

  // Holiday / Closure modal state
  const [isHolidayModalOpen, setIsHolidayModalOpen] = React.useState(false);
  const [holBranchId, setHolBranchId] = React.useState("");
  const [holDate, setHolDate] = React.useState(() => new Date().toISOString().split("T")[0]);
  const [holName, setHolName] = React.useState("");
  const [holType, setHolType] = React.useState<
    "NATIONAL_PUBLIC" | "BRANCH_CLOSURE" | "EMERGENCY_CLOSURE"
  >("BRANCH_CLOSURE");
  const [holReason, setHolReason] = React.useState("");
  const [holConflicts, setHolConflicts] = React.useState<
    Array<{ appointmentId: string; patientName: string; timeSlot?: string }>
  >([]);
  const [holNeedsConfirm, setHolNeedsConfirm] = React.useState(false);
  const [savingHoliday, setSavingHoliday] = React.useState(false);

  const fetchData = React.useCallback(async () => {
    try {
      const [schedRes, blockRes, calRes, holRes, docRes, brRes] = await Promise.all([
        fetch("/api/crm/schedules"),
        fetch("/api/crm/schedules/blocks"),
        fetch("/api/crm/schedules/visit-calendars"),
        fetch("/api/crm/schedules/holidays"),
        fetch("/api/crm/doctors"),
        fetch("/api/crm/branches"),
      ]);

      const [schedData, blockData, calData, holData, docData, brData] = await Promise.all([
        schedRes.json(),
        blockRes.json(),
        calRes.json(),
        holRes.json(),
        docRes.json(),
        brRes.json(),
      ]);

      if (schedRes.ok && schedData.success) setSchedules(schedData.schedules || []);
      if (blockRes.ok && blockData.success) setBlocks(blockData.blocks || []);
      if (calRes.ok && calData.success) setVisitCalendars(calData.calendars || []);
      if (holRes.ok && holData.success) setHolidays(holData.holidays || []);

      if (docData.success) {
        const docList = docData.doctors || [];
        setDoctors(docList);
        if (docList.length > 0) {
          setNewDoctorId((prev) => prev || docList[0].id);
          setBlockDoctorId((prev) => prev || docList[0].id);
          setCalDoctorId((prev) => prev || docList[0].id);
        }
      }
      if (brData.success) {
        const brList = brData.branches || [];
        setBranches(brList);
        if (brList.length > 0) {
          setCalBranchId((prev) => prev || brList[0].id);
        }
      }
    } catch {
      toast.error("Failed to load schedule configuration");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const run = async () => {
      await fetchData();
    };
    void run();
  }, [fetchData]);

  const doctorMap = React.useMemo(() => new Map(doctors.map((d) => [d.id, d])), [doctors]);
  const branchMap = React.useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);

  // ---------------------------------------------------------------------------
  // Handlers: Recurring Weekly Schedules
  // ---------------------------------------------------------------------------
  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newStartTime >= newEndTime) {
      toast.error("Start time must be strictly before end time");
      return;
    }

    try {
      setSavingSchedule(true);
      const res = await fetch("/api/crm/schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          doctorId: newDoctorId,
          branchId: newBranchId || null,
          dayOfWeek: Number(newDayOfWeek),
          startTime: newStartTime,
          endTime: newEndTime,
          slotDurationMins: Number(newSlotDuration),
          isActive: true,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to create schedule");
      }

      toast.success("Schedule block created successfully");
      setIsAddScheduleOpen(false);
      void fetchData();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error creating schedule");
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleDeleteSchedule = async (scheduleId: string) => {
    if (!confirm("Are you sure you want to delete this weekly recurring schedule?")) return;

    try {
      const res = await fetch(`/api/crm/schedules?id=${scheduleId}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to delete schedule");
      }
      toast.success("Doctor schedule deleted");
      void fetchData();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error deleting schedule");
    }
  };

  // ---------------------------------------------------------------------------
  // Handlers: Monthly Visit Calendars
  // ---------------------------------------------------------------------------
  const openEditCalendar = (cal: MonthlyVisitCalendarRecord) => {
    setCalDoctorId(cal.doctorId);
    setCalBranchId(cal.branchId);
    setCalMonth(cal.calendarMonth);
    setCalVisitType(cal.visitType);
    const activeDates = (cal.visitDatesJson || []).filter((d) => d.status === "ACTIVE");
    setCalDatesText(activeDates.map((d) => d.date).join(", "));
    if (activeDates[0]?.startTime) setCalStartTime(activeDates[0].startTime);
    if (activeDates[0]?.endTime) setCalEndTime(activeDates[0].endTime);
    setCalPublishNow(cal.status === "PUBLISHED");
    setCalNotes(cal.notes || "");
    setIsCalendarModalOpen(true);
  };

  const handleSaveCalendar = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawDates = calDatesText
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (rawDates.length === 0) {
      toast.error("Enter at least one YYYY-MM-DD visit date");
      return;
    }

    try {
      setSavingCal(true);
      const res = await fetch("/api/crm/schedules/visit-calendars", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          doctorId: calDoctorId,
          branchId: calBranchId,
          calendarMonth: calMonth,
          visitType: calVisitType,
          visitDates: rawDates.map((date) => ({
            date,
            startTime: calStartTime,
            endTime: calEndTime,
            slotDurationMins: 15,
            status: "ACTIVE",
          })),
          publish: calPublishNow,
          notes: calNotes.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to save monthly visit calendar");
      }

      toast.success(
        calPublishNow
          ? "Monthly visit calendar saved & published"
          : "Monthly visit calendar saved as draft"
      );
      setIsCalendarModalOpen(false);
      setCalDatesText("");
      setCalNotes("");
      void fetchData();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error saving calendar");
    } finally {
      setSavingCal(false);
    }
  };

  const handlePublishCalendar = async (calendarId: string) => {
    try {
      const res = await fetch("/api/crm/schedules/visit-calendars", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "PUBLISH", id: calendarId }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to publish calendar");
      }
      toast.success("Visit calendar published — slots are now open for booking");
      void fetchData();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to publish calendar");
    }
  };

  const handleConfirmCancelVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTargetCal) return;

    try {
      setCancellingVisit(true);
      const alternateDates = cancelAltDates
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await fetch("/api/crm/schedules/visit-calendars", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CANCEL_VISIT",
          id: cancelTargetCal.id,
          ...(cancelVisitDate ? { visitDate: cancelVisitDate } : {}),
          reason: cancelReason.trim(),
          ...(alternateDates.length > 0 ? { alternateDates } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to cancel visit");
      }

      toast.success(
        `Visit cancelled (${data.affectedAppointmentsCount ?? 0} booked patient(s) queued for 30-min outbox alert with alternate options)`
      );
      setCancelTargetCal(null);
      setCancelVisitDate("");
      setCancelReason("");
      setCancelAltDates("");
      void fetchData();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to cancel visit");
    } finally {
      setCancellingVisit(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Handlers: Holidays & Closures (7-Day Validation + Emergency 30-Min Alert)
  // ---------------------------------------------------------------------------
  const handleCreateHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingHoliday(true);
      const res = await fetch("/api/crm/schedules/holidays", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branchId: holBranchId || null,
          holidayDate: holDate,
          name: holName.trim(),
          holidayType: holType,
          isEmergency: holType === "EMERGENCY_CLOSURE",
          reason: holReason.trim() || null,
          dryRun: !holNeedsConfirm,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to register holiday/closure");
      }

      if (data.dryRun && data.requiresConfirmation) {
        setHolConflicts(data.affectedAppointments || []);
        setHolNeedsConfirm(true);
        toast.warning(
          `${data.affectedAppointmentsCount} booked appointment(s) found on ${holDate}. Confirm to alert patients.`
        );
        return;
      }

      // If dryRun had 0 conflicts, commit immediately
      if (data.dryRun && !data.requiresConfirmation) {
        const commitRes = await fetch("/api/crm/schedules/holidays", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            branchId: holBranchId || null,
            holidayDate: holDate,
            name: holName.trim(),
            holidayType: holType,
            isEmergency: holType === "EMERGENCY_CLOSURE",
            reason: holReason.trim() || null,
            dryRun: false,
          }),
        });
        const commitData = await commitRes.json();
        if (!commitRes.ok || !commitData.success) {
          throw new Error(commitData.error || "Failed to register holiday/closure");
        }
      }

      toast.success(
        holType === "EMERGENCY_CLOSURE"
          ? "Emergency closure recorded — affected patients queued for 30-min outbox alert"
          : "Holiday / branch closure registered"
      );
      setIsHolidayModalOpen(false);
      setHolName("");
      setHolReason("");
      setHolConflicts([]);
      setHolNeedsConfirm(false);
      void fetchData();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error saving holiday");
    } finally {
      setSavingHoliday(false);
    }
  };

  const handleDeleteHoliday = async (holidayId: string) => {
    if (!confirm("Remove this holiday / closure and reopen slots?")) return;
    try {
      const res = await fetch(`/api/crm/schedules/holidays?id=${holidayId}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to remove holiday");
      }
      toast.success("Holiday / closure removed");
      void fetchData();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error removing holiday");
    }
  };

  // ---------------------------------------------------------------------------
  // Handlers: Slot Blocks (2-step Dry-Run)
  // ---------------------------------------------------------------------------
  const handleCreateBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blockStartAt || !blockEndAt) {
      toast.error("Start and End timestamps are required");
      return;
    }

    const startDate = new Date(blockStartAt);
    const endDate = new Date(blockEndAt);
    if (startDate >= endDate) {
      toast.error("Start timestamp must be strictly before end timestamp");
      return;
    }

    try {
      setSavingBlock(true);
      const res = await fetch("/api/crm/schedules/blocks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          doctorId: blockDoctorId,
          branchId: blockBranchId || null,
          startAt: startDate.toISOString(),
          endAt: endDate.toISOString(),
          reason: blockReason.trim() || undefined,
          createdVia: "WEB",
          dryRun: !blockNeedsConfirm,
          notifyAffectedPatients: true,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to create slot block");
      }

      if (data.dryRun && data.requiresConfirmation) {
        setBlockConflicts(data.conflicts || []);
        setBlockNeedsConfirm(true);
        toast.warning(`${data.conflictCount} overlapping appointment(s) detected.`);
        return;
      }

      if (data.dryRun && !data.requiresConfirmation) {
        const commitRes = await fetch("/api/crm/schedules/blocks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            doctorId: blockDoctorId,
            branchId: blockBranchId || null,
            startAt: startDate.toISOString(),
            endAt: endDate.toISOString(),
            reason: blockReason.trim() || undefined,
            createdVia: "WEB",
            dryRun: false,
            notifyAffectedPatients: true,
          }),
        });
        const commitData = await commitRes.json();
        if (!commitRes.ok || !commitData.success) {
          throw new Error(commitData.error || "Failed to create slot block");
        }
      }

      toast.success("Doctor slot block registered");
      setIsAddBlockOpen(false);
      setBlockReason("");
      setBlockConflicts([]);
      setBlockNeedsConfirm(false);
      void fetchData();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error creating block");
    } finally {
      setSavingBlock(false);
    }
  };

  const handleDeleteBlock = async (blockId: string) => {
    if (!confirm("Are you sure you want to remove this slot block?")) return;
    try {
      const res = await fetch(`/api/crm/schedules/blocks?id=${blockId}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to delete slot block");
      }
      toast.success("Slot block removed");
      void fetchData();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error deleting block");
    }
  };

  // Filtered Views
  const visibleSchedules = React.useMemo(() => {
    if (filterBranchId === "ALL") return schedules;
    return schedules.filter((s) => s.branchId === filterBranchId);
  }, [schedules, filterBranchId]);

  const visibleCalendars = React.useMemo(() => {
    if (filterBranchId === "ALL") return visitCalendars;
    return visitCalendars.filter((c) => c.branchId === filterBranchId);
  }, [visitCalendars, filterBranchId]);

  const visibleHolidays = React.useMemo(() => {
    if (filterBranchId === "ALL") return holidays;
    return holidays.filter((h) => !h.branchId || h.branchId === filterBranchId);
  }, [holidays, filterBranchId]);

  const visibleBlocks = React.useMemo(() => {
    if (filterBranchId === "ALL") return blocks;
    return blocks.filter((b) => !b.branchId || b.branchId === filterBranchId);
  }, [blocks, filterBranchId]);

  return (
    <div className="space-y-4 w-full max-w-6xl mx-auto">
      <SettingsNav
        title="Doctor Schedules, Monthly Visit Calendars & Closures"
        description="Configure weekly branch hours, Dr. Rajeev's scheduled & outstation visit calendars, public holidays, emergency closures, and slot blocks"
      />

      {/* Tab & Action Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0 scrollbar-none">
          <button
            onClick={() => setActiveTab("schedules")}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
              activeTab === "schedules"
                ? "bg-slate-900 text-white shadow-2xs"
                : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
            }`}
          >
            Weekly Schedules ({visibleSchedules.length})
          </button>
          <button
            onClick={() => setActiveTab("calendars")}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
              activeTab === "calendars"
                ? "bg-slate-900 text-white shadow-2xs"
                : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
            }`}
          >
            Monthly Visit Calendars ({visibleCalendars.length})
          </button>
          <button
            onClick={() => setActiveTab("holidays")}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
              activeTab === "holidays"
                ? "bg-slate-900 text-white shadow-2xs"
                : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
            }`}
          >
            Holidays &amp; Closures ({visibleHolidays.length})
          </button>
          <button
            onClick={() => setActiveTab("blocks")}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
              activeTab === "blocks"
                ? "bg-slate-900 text-white shadow-2xs"
                : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
            }`}
          >
            Slot Blocks ({visibleBlocks.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {branches.length > 0 && (
            <select
              value={filterBranchId}
              onChange={(e) => setFilterBranchId(e.target.value)}
              className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
            >
              <option value="ALL">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.branchCode} ({b.name})
                </option>
              ))}
            </select>
          )}

          {activeTab === "schedules" && (
            <Button
              onClick={() => setIsAddScheduleOpen(true)}
              className="h-8 px-3 text-xs bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5 mr-1" />
              Add Weekly Schedule
            </Button>
          )}
          {activeTab === "calendars" && (
            <Button
              onClick={() => {
                setCalDatesText("");
                setCalNotes("");
                setIsCalendarModalOpen(true);
              }}
              className="h-8 px-3 text-xs bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
            >
              <CalendarDays className="h-3.5 w-3.5 mr-1" />
              Add Visit Calendar
            </Button>
          )}
          {activeTab === "holidays" && (
            <Button
              onClick={() => {
                setHolConflicts([]);
                setHolNeedsConfirm(false);
                setIsHolidayModalOpen(true);
              }}
              className="h-8 px-3 text-xs bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
            >
              <CalendarOff className="h-3.5 w-3.5 mr-1" />
              Add Holiday / Closure
            </Button>
          )}
          {activeTab === "blocks" && (
            <Button
              onClick={() => {
                setBlockConflicts([]);
                setBlockNeedsConfirm(false);
                setIsAddBlockOpen(true);
              }}
              className="h-8 px-3 text-xs bg-amber-600 hover:bg-amber-700 text-white cursor-pointer"
            >
              <Ban className="h-3.5 w-3.5 mr-1" />
              Block Doctor Slot
            </Button>
          )}
        </div>
      </div>

      {/* Main Content Card */}
      <Card className="border-slate-200 shadow-2xs overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Loading schedules, visit calendars &amp; holidays...
          </div>
        ) : activeTab === "schedules" ? (
          <>
            <div className="md:hidden divide-y divide-slate-100">
              {visibleSchedules.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  No recurring doctor schedules registered.
                </div>
              ) : (
                visibleSchedules.map((s) => {
                  const doc = doctorMap.get(s.doctorId);
                  const br = s.branchId ? branchMap.get(s.branchId) : null;
                  return (
                    <div key={s.id} className="p-3.5 flex items-center justify-between gap-2 bg-white">
                      <div className="min-w-0 space-y-1">
                        <div className="text-xs font-semibold text-slate-900 truncate">
                          {doc?.fullName || `${s.doctorId.slice(0, 8)}...`}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                          <span className="font-medium">{DAY_NAMES[s.dayOfWeek]}</span>
                          <span>•</span>
                          <span className="font-mono">
                            {s.startTime}–{s.endTime}
                          </span>
                          <span>({s.slotDurationMins}m)</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Badge variant="outline" className="text-[10px] font-mono">
                            {br ? br.branchCode : "All / Global"}
                          </Badge>
                          <Badge
                            className={
                              s.isActive
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]"
                                : "bg-slate-100 text-slate-500 border-slate-200 text-[10px]"
                            }
                          >
                            {s.isActive ? "Active" : "Disabled"}
                          </Badge>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEditSchedule(s)}
                          className="h-9 w-9 p-0 text-blue-600 hover:text-blue-800 hover:bg-blue-50 cursor-pointer"
                          title="Edit schedule timing & slot cadence"
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDeleteSchedule(s.id)}
                          className="h-9 w-9 p-0 text-red-500 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                          title="Delete recurring schedule"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <TableHead className="text-xs font-semibold text-slate-700">Practitioner</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Branch</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Day of Week</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Operating Hours</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Slot Cadence</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Status</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleSchedules.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-8 text-xs text-slate-400">
                        No recurring doctor schedules registered.
                      </TableCell>
                    </TableRow>
                  ) : (
                    visibleSchedules.map((s) => {
                      const doc = doctorMap.get(s.doctorId);
                      const br = s.branchId ? branchMap.get(s.branchId) : null;
                      return (
                        <TableRow key={s.id} className="py-2.5">
                          <TableCell className="text-xs font-semibold text-slate-900">
                            {doc?.fullName || `${s.doctorId.slice(0, 8)}...`}
                          </TableCell>
                          <TableCell className="text-xs">
                            {br ? (
                              <Badge variant="outline" className="text-[10px] font-mono">
                                {br.branchCode}
                              </Badge>
                            ) : (
                              <span className="text-slate-400">All / Global</span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs font-medium text-slate-700">
                            {DAY_NAMES[s.dayOfWeek]}
                          </TableCell>
                          <TableCell className="text-xs font-mono text-slate-800">
                            {s.startTime} — {s.endTime}
                          </TableCell>
                          <TableCell className="text-xs text-slate-600">
                            {s.slotDurationMins} minutes
                          </TableCell>
                          <TableCell>
                            {s.isActive ? (
                              <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]">
                                Active
                              </Badge>
                            ) : (
                              <Badge className="bg-slate-100 text-slate-500 border-slate-200 text-[10px]">
                                Disabled
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="inline-flex items-center justify-end gap-1">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => openEditSchedule(s)}
                                className="h-7 w-7 p-0 text-blue-600 hover:text-blue-800 hover:bg-blue-50 cursor-pointer"
                                title="Edit schedule timing & slot cadence"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleDeleteSchedule(s.id)}
                                className="h-7 w-7 p-0 text-red-500 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                                title="Delete recurring schedule"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </>
        ) : activeTab === "calendars" ? (
          <>
            <div className="md:hidden divide-y divide-slate-100">
              {visibleCalendars.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  No monthly visit calendars configured.
                </div>
              ) : (
                visibleCalendars.map((c) => {
                  const doc = doctorMap.get(c.doctorId);
                  const br = branchMap.get(c.branchId);
                  const activeCount = (c.visitDatesJson || []).filter(
                    (d) => d.status === "ACTIVE"
                  ).length;
                  return (
                    <div key={c.id} className="p-3.5 space-y-2 bg-white">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-slate-900">
                            {doc?.fullName || "Practitioner"}
                          </div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                            <Badge variant="outline" className="text-[10px] font-mono">
                              {br?.branchCode || "Branch"}
                            </Badge>
                            <span className="font-mono font-semibold">{c.calendarMonth}</span>
                            <span>({activeCount} active dates)</span>
                          </div>
                        </div>
                        <Badge
                          className={
                            c.status === "PUBLISHED"
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]"
                              : c.status === "CANCELLED"
                              ? "bg-rose-50 text-rose-700 border-rose-200 text-[10px]"
                              : "bg-amber-50 text-amber-700 border-amber-200 text-[10px]"
                          }
                        >
                          {c.status}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {(c.visitDatesJson || []).map((d) => (
                          <Badge
                            key={d.date}
                            variant="outline"
                            className={`text-[10px] font-mono ${
                              d.status === "CANCELLED" ? "line-through text-rose-500" : ""
                            }`}
                          >
                            {d.date}
                          </Badge>
                        ))}
                      </div>
                      <div className="flex items-center gap-2 pt-1">
                        {c.status === "DRAFT" && (
                          <Button
                            size="sm"
                            onClick={() => handlePublishCalendar(c.id)}
                            className="h-7 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white"
                          >
                            Publish
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openEditCalendar(c)}
                          className="h-7 text-[11px]"
                        >
                          Edit Dates
                        </Button>
                        {c.status !== "CANCELLED" && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setCancelTargetCal(c);
                              setCancelVisitDate("");
                              setCancelReason("");
                            }}
                            className="h-7 text-[11px] text-rose-600 border-rose-200"
                          >
                            Cancel Visit
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <TableHead className="text-xs font-semibold text-slate-700">Practitioner</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Branch &amp; Type</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Month</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Scheduled Dates</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Publish Tracking</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleCalendars.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8 text-xs text-slate-400">
                        No monthly visit calendars found. Add Dr. Rajeev&apos;s scheduled or outstation camp dates.
                      </TableCell>
                    </TableRow>
                  ) : (
                    visibleCalendars.map((c) => {
                      const doc = doctorMap.get(c.doctorId);
                      const br = branchMap.get(c.branchId);
                      const activeCount = (c.visitDatesJson || []).filter(
                        (d) => d.status === "ACTIVE"
                      ).length;
                      return (
                        <TableRow key={c.id} className="py-2.5">
                          <TableCell className="text-xs font-semibold text-slate-900">
                            {doc?.fullName || c.doctorId.slice(0, 8)}
                          </TableCell>
                          <TableCell className="text-xs space-y-1">
                            <div>
                              <Badge variant="outline" className="text-[10px] font-mono mr-1.5">
                                {br?.branchCode || "BRANCH"}
                              </Badge>
                              <Badge
                                className={
                                  c.visitType === "OUTSTATION"
                                    ? "bg-amber-50 text-amber-800 border-amber-200 text-[10px]"
                                    : "bg-blue-50 text-blue-700 border-blue-200 text-[10px]"
                                }
                              >
                                {c.visitType === "OUTSTATION" ? "Outstation Camp" : "Scheduled Visit"}
                              </Badge>
                            </div>
                          </TableCell>
                          <TableCell className="text-xs font-mono font-bold text-slate-800">
                            {c.calendarMonth}
                          </TableCell>
                          <TableCell className="text-xs max-w-xs">
                            <div className="flex flex-wrap gap-1">
                              {(c.visitDatesJson || []).slice(0, 6).map((d) => (
                                <Badge
                                  key={d.date}
                                  variant="outline"
                                  className={`text-[10px] font-mono ${
                                    d.status === "CANCELLED"
                                      ? "line-through text-rose-500 bg-rose-50/50"
                                      : "bg-slate-50"
                                  }`}
                                >
                                  {d.date.slice(5)}
                                </Badge>
                              ))}
                              {(c.visitDatesJson || []).length > 6 && (
                                <Badge variant="outline" className="text-[10px]">
                                  +{c.visitDatesJson.length - 6} more ({activeCount} active)
                                </Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs">
                            <div className="space-y-0.5">
                              <Badge
                                className={
                                  c.status === "PUBLISHED"
                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]"
                                    : c.status === "CANCELLED"
                                    ? "bg-rose-50 text-rose-700 border-rose-200 text-[10px]"
                                    : "bg-amber-50 text-amber-700 border-amber-200 text-[10px]"
                                }
                              >
                                {c.status}
                              </Badge>
                              {c.publishedAt && (
                                <div className="text-[10px] text-slate-500">
                                  Published: {new Date(c.publishedAt).toLocaleDateString("en-IN")}
                                </div>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-right space-x-1">
                            {c.status === "DRAFT" && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handlePublishCalendar(c.id)}
                                className="h-7 px-2 text-[11px] text-emerald-700 border-emerald-200 hover:bg-emerald-50 cursor-pointer"
                              >
                                <Send className="h-3 w-3 mr-1" />
                                Publish
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openEditCalendar(c)}
                              className="h-7 px-2 text-[11px] cursor-pointer"
                            >
                              Edit
                            </Button>
                            {c.status !== "CANCELLED" && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setCancelTargetCal(c);
                                  setCancelVisitDate("");
                                  setCancelReason("");
                                }}
                                className="h-7 px-2 text-[11px] text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                <XCircle className="h-3.5 w-3.5 mr-1" />
                                Cancel Visit
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </>
        ) : activeTab === "holidays" ? (
          <>
            <div className="md:hidden divide-y divide-slate-100">
              {visibleHolidays.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  No holidays or branch closures configured.
                </div>
              ) : (
                visibleHolidays.map((h) => {
                  const br = h.branchId ? branchMap.get(h.branchId) : null;
                  return (
                    <div key={h.id} className="p-3.5 flex items-center justify-between gap-2 bg-white">
                      <div className="space-y-1">
                        <div className="text-xs font-semibold text-slate-900">{h.name}</div>
                        <div className="text-[11px] font-mono text-slate-600">{h.holidayDate}</div>
                        <div className="flex flex-wrap gap-1.5">
                          <Badge variant="outline" className="text-[10px] font-mono">
                            {br ? br.branchCode : "ALL BRANCHES"}
                          </Badge>
                          <Badge
                            className={
                              h.isEmergency || h.holidayType === "EMERGENCY_CLOSURE"
                                ? "bg-rose-50 text-rose-700 border-rose-200 text-[10px]"
                                : h.holidayType === "NATIONAL_PUBLIC"
                                ? "bg-indigo-50 text-indigo-700 border-indigo-200 text-[10px]"
                                : "bg-amber-50 text-amber-800 border-amber-200 text-[10px]"
                            }
                          >
                            {h.holidayType}
                          </Badge>
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDeleteHoliday(h.id)}
                        className="h-9 w-9 p-0 text-red-500 hover:bg-red-50 shrink-0"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  );
                })
              )}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <TableHead className="text-xs font-semibold text-slate-700">Date</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Holiday / Closure</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Branch Scope</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Type</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Reason / Notes</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleHolidays.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8 text-xs text-slate-400">
                        No holidays or closures configured. Note: Sundays are closed per branch operating hours.
                      </TableCell>
                    </TableRow>
                  ) : (
                    visibleHolidays.map((h) => {
                      const br = h.branchId ? branchMap.get(h.branchId) : null;
                      return (
                        <TableRow key={h.id} className="py-2.5">
                          <TableCell className="text-xs font-mono font-semibold text-slate-900">
                            {h.holidayDate}
                          </TableCell>
                          <TableCell className="text-xs font-semibold text-slate-800">
                            {h.name}
                          </TableCell>
                          <TableCell className="text-xs">
                            {br ? (
                              <Badge variant="outline" className="text-[10px] font-mono">
                                {br.branchCode}
                              </Badge>
                            ) : (
                              <Badge className="bg-slate-100 text-slate-700 border-slate-200 text-[10px]">
                                All Branches
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell>
                            <Badge
                              className={
                                h.isEmergency || h.holidayType === "EMERGENCY_CLOSURE"
                                  ? "bg-rose-50 text-rose-700 border-rose-200 text-[10px]"
                                  : h.holidayType === "NATIONAL_PUBLIC"
                                  ? "bg-indigo-50 text-indigo-700 border-indigo-200 text-[10px]"
                                  : "bg-amber-50 text-amber-800 border-amber-200 text-[10px]"
                              }
                            >
                              {h.holidayType}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs text-slate-500">
                            {h.reason || "—"}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDeleteHoliday(h.id)}
                              className="h-7 w-7 p-0 text-red-500 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </>
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-100">
              {visibleBlocks.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  No active slot blocks found.
                </div>
              ) : (
                visibleBlocks.map((b) => {
                  const doc = doctorMap.get(b.doctorId);
                  const br = b.branchId ? branchMap.get(b.branchId) : null;
                  return (
                    <div key={b.id} className="p-3.5 flex items-center justify-between gap-2 bg-white">
                      <div className="min-w-0 space-y-1">
                        <div className="text-xs font-semibold text-slate-900 truncate">
                          {doc?.fullName || `${b.doctorId.slice(0, 8)}...`}
                        </div>
                        <div className="text-[11px] font-mono text-slate-700">
                          {new Date(b.startAt).toLocaleString("en-IN")} —{" "}
                          {new Date(b.endAt).toLocaleTimeString("en-IN")}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <Badge variant="outline" className="text-[10px] font-mono">
                            {br ? br.branchCode : "All Branches"}
                          </Badge>
                          <span>{b.reason || "Scheduled Break / Leave"}</span>
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDeleteBlock(b.id)}
                        className="h-9 w-9 p-0 text-red-500 hover:text-red-700 hover:bg-red-50 cursor-pointer shrink-0"
                        title="Delete slot block"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  );
                })
              )}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <TableHead className="text-xs font-semibold text-slate-700">Practitioner</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Branch</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Block Range</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Reason</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Source</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleBlocks.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8 text-xs text-slate-400">
                        No active slot blocks found.
                      </TableCell>
                    </TableRow>
                  ) : (
                    visibleBlocks.map((b) => {
                      const doc = doctorMap.get(b.doctorId);
                      const br = b.branchId ? branchMap.get(b.branchId) : null;
                      return (
                        <TableRow key={b.id} className="py-2.5">
                          <TableCell className="text-xs font-semibold text-slate-900">
                            {doc?.fullName || `${b.doctorId.slice(0, 8)}...`}
                          </TableCell>
                          <TableCell className="text-xs">
                            {br ? (
                              <Badge variant="outline" className="text-[10px] font-mono">
                                {br.branchCode}
                              </Badge>
                            ) : (
                              <span className="text-slate-400">All Branches</span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs font-mono text-slate-800">
                            {new Date(b.startAt).toLocaleString("en-IN")} —{" "}
                            {new Date(b.endAt).toLocaleTimeString("en-IN")}
                          </TableCell>
                          <TableCell className="text-xs text-slate-600">
                            {b.reason || "Scheduled Break / Leave"}
                          </TableCell>
                          <TableCell>
                            <Badge className="bg-slate-100 text-slate-600 border-slate-200 text-[10px]">
                              {b.createdVia}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDeleteBlock(b.id)}
                              className="h-7 w-7 p-0 text-red-500 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </Card>

      {/* 1. Add Schedule Modal */}
      <Dialog open={isAddScheduleOpen} onOpenChange={setIsAddScheduleOpen}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-md max-h-[90vh] overflow-y-auto p-4">
          <DialogHeader className="pb-2">
            <DialogTitle className="text-base font-semibold text-slate-900">
              Add Weekly Recurring Schedule
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Specify weekly consultation window for a practitioner &amp; branch
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateSchedule} onKeyDown={(e) => handleEnterNavigation(e)} className="space-y-3">
            <div>
              <label className="text-xs font-medium text-slate-700 block mb-1">Practitioner</label>
              <select
                value={newDoctorId}
                onChange={(e) => setNewDoctorId(e.target.value)}
                className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-800"
                required
              >
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fullName}
                  </option>
                ))}
              </select>
            </div>

            {branches.length > 0 && (
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Branch</label>
                <select
                  value={newBranchId}
                  onChange={(e) => setNewBranchId(e.target.value)}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-800"
                >
                  <option value="">All Branches (Global)</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.branchCode} — {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Day of Week</label>
                <select
                  value={newDayOfWeek}
                  onChange={(e) => setNewDayOfWeek(Number(e.target.value))}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-800"
                >
                  {DAY_NAMES.map((name, idx) => (
                    <option key={idx} value={idx}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Slot Cadence (Mins)</label>
                <Input
                  type="number"
                  min={5}
                  max={120}
                  value={newSlotDuration}
                  onChange={(e) => setNewSlotDuration(Number(e.target.value))}
                  className="h-9 text-[13px]"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Start Time (24h)</label>
                <Input
                  type="time"
                  value={newStartTime}
                  onChange={(e) => setNewStartTime(e.target.value)}
                  className="h-9 text-[13px] font-mono"
                  required
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">End Time (24h)</label>
                <Input
                  type="time"
                  value={newEndTime}
                  onChange={(e) => setNewEndTime(e.target.value)}
                  className="h-9 text-[13px] font-mono"
                  required
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setIsAddScheduleOpen(false)} className="h-8 text-xs">
                Cancel
              </Button>
              <Button type="submit" disabled={savingSchedule} className="h-8 text-xs bg-blue-600 hover:bg-blue-700 text-white">
                {savingSchedule ? "Saving..." : "Create Schedule"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* 1b. Edit Schedule Modal */}
      <Dialog
        open={Boolean(editingSchedule)}
        onOpenChange={(open) => {
          if (!open) setEditingSchedule(null);
        }}
      >
        <DialogContent className="w-[calc(100vw-1rem)] max-w-md max-h-[90vh] overflow-y-auto p-4">
          <DialogHeader className="pb-2">
            <DialogTitle className="text-base font-semibold text-slate-900">
              Edit Weekly Schedule Timing
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              {editingSchedule
                ? `Update hours, slot cadence, or status for ${
                    doctorMap.get(editingSchedule.doctorId)?.fullName || "Practitioner"
                  }`
                : "Update weekly schedule"}
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={handleUpdateSchedule}
            onKeyDown={(e) => handleEnterNavigation(e)}
            className="space-y-3"
          >
            {branches.length > 0 && (
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">
                  Branch
                </label>
                <select
                  value={editBranchId}
                  onChange={(e) => setEditBranchId(e.target.value)}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-800"
                >
                  <option value="">All Branches (Global)</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.branchCode} — {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">
                  Day of Week
                </label>
                <select
                  value={editDayOfWeek}
                  onChange={(e) => setEditDayOfWeek(Number(e.target.value))}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-800"
                >
                  {DAY_NAMES.map((name, idx) => (
                    <option key={idx} value={idx}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">
                  Slot Cadence (Mins)
                </label>
                <Input
                  type="number"
                  min={5}
                  max={120}
                  value={editSlotDuration}
                  onChange={(e) => setEditSlotDuration(Number(e.target.value))}
                  className="h-9 text-[13px]"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">
                  Start Time (24h)
                </label>
                <Input
                  type="time"
                  value={editStartTime}
                  onChange={(e) => setEditStartTime(e.target.value)}
                  className="h-9 text-[13px] font-mono"
                  required
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">
                  End Time (24h)
                </label>
                <Input
                  type="time"
                  value={editEndTime}
                  onChange={(e) => setEditEndTime(e.target.value)}
                  className="h-9 text-[13px] font-mono"
                  required
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={editIsActive}
                onChange={(e) => setEditIsActive(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              Schedule Active (visible for live slot booking)
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingSchedule(null)}
                className="h-8 text-xs"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={savingEditSchedule}
                className="h-8 text-xs bg-blue-600 hover:bg-blue-700 text-white"
              >
                {savingEditSchedule ? "Saving..." : "Save Changes"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* 2. Monthly Visit Calendar Modal */}
      <Dialog open={isCalendarModalOpen} onOpenChange={setIsCalendarModalOpen}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-lg max-h-[90vh] overflow-y-auto p-4">
          <DialogHeader className="pb-2">
            <DialogTitle className="text-base font-semibold text-slate-900">
              Configure Monthly Visit Calendar
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Publish scheduled or 2x/month outstation camp dates (tracked on 1st of month)
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveCalendar} onKeyDown={(e) => handleEnterNavigation(e)} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Practitioner</label>
                <select
                  value={calDoctorId}
                  onChange={(e) => setCalDoctorId(e.target.value)}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-[13px]"
                  required
                >
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Branch</label>
                <select
                  value={calBranchId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setCalBranchId(id);
                    const br = branchMap.get(id);
                    if (br?.branchType === "OUTSTATION") setCalVisitType("OUTSTATION");
                    else setCalVisitType("SCHEDULED_VISIT");
                  }}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-[13px]"
                  required
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.branchCode} — {b.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Calendar Month</label>
                <Input
                  type="month"
                  value={calMonth}
                  onChange={(e) => setCalMonth(e.target.value)}
                  className="h-9 text-[13px] font-mono"
                  required
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Visit Mode</label>
                <select
                  value={calVisitType}
                  onChange={(e) => setCalVisitType(e.target.value as "SCHEDULED_VISIT" | "OUTSTATION")}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-[13px]"
                >
                  <option value="SCHEDULED_VISIT">Scheduled Visit (Primary)</option>
                  <option value="OUTSTATION">Outstation Camp (2x/mo)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-700 block mb-1">
                Visit Dates (comma-separated YYYY-MM-DD)
              </label>
              <Input
                value={calDatesText}
                onChange={(e) => setCalDatesText(e.target.value)}
                placeholder="e.g. 2026-12-12, 2026-12-26"
                className="h-9 text-[13px] font-mono"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Shift Start</label>
                <Input
                  type="time"
                  value={calStartTime}
                  onChange={(e) => setCalStartTime(e.target.value)}
                  className="h-9 text-[13px] font-mono"
                  required
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Shift End</label>
                <Input
                  type="time"
                  value={calEndTime}
                  onChange={(e) => setCalEndTime(e.target.value)}
                  className="h-9 text-[13px] font-mono"
                  required
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-700 block mb-1">Notes</label>
              <Input
                value={calNotes}
                onChange={(e) => setCalNotes(e.target.value)}
                placeholder="e.g. December Patna camp schedule"
                className="h-9 text-[13px]"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={calPublishNow}
                onChange={(e) => setCalPublishNow(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-indigo-600"
              />
              <span className="font-medium">
                Publish immediately (opens booking window for patients)
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setIsCalendarModalOpen(false)} className="h-8 text-xs">
                Cancel
              </Button>
              <Button type="submit" disabled={savingCal} className="h-8 text-xs bg-indigo-600 hover:bg-indigo-700 text-white">
                {savingCal ? "Saving..." : "Save Visit Calendar"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* 3. Cancel Monthly / Outstation Visit Modal */}
      <Dialog open={Boolean(cancelTargetCal)} onOpenChange={(o) => !o && setCancelTargetCal(null)}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-md max-h-[90vh] overflow-y-auto p-4">
          <DialogHeader className="pb-2">
            <DialogTitle className="text-base font-semibold text-rose-700">
              Cancel Visit &amp; Notify Patients (30-Min SLA)
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Booked patients are notified within 30 minutes via WhatsApp outbox with alternate options.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirmCancelVisit} className="space-y-3">
            {cancelTargetCal && (
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">
                  Specific Visit Date (leave blank to cancel entire month)
                </label>
                <select
                  value={cancelVisitDate}
                  onChange={(e) => setCancelVisitDate(e.target.value)}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-[13px]"
                >
                  <option value="">All active dates in {cancelTargetCal.calendarMonth}</option>
                  {(cancelTargetCal.visitDatesJson || [])
                    .filter((d) => d.status === "ACTIVE")
                    .map((d) => (
                      <option key={d.date} value={d.date}>
                        {d.date} ({d.startTime || "09:30"}–{d.endTime || "19:00"})
                      </option>
                    ))}
                </select>
              </div>
            )}

            <div>
              <label className="text-xs font-medium text-slate-700 block mb-1">
                Cancellation Reason *
              </label>
              <Input
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="e.g. Flight disruption / Medical emergency"
                className="h-9 text-[13px]"
                required
              />
            </div>

            <div>
              <label className="text-xs font-medium text-slate-700 block mb-1">
                Proposed Alternate Dates (optional, comma-separated YYYY-MM-DD)
              </label>
              <Input
                value={cancelAltDates}
                onChange={(e) => setCancelAltDates(e.target.value)}
                placeholder="e.g. 2026-12-26, 2027-01-09"
                className="h-9 text-[13px] font-mono"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setCancelTargetCal(null)} className="h-8 text-xs">
                Close
              </Button>
              <Button type="submit" disabled={cancellingVisit} className="h-8 text-xs bg-rose-600 hover:bg-rose-700 text-white">
                {cancellingVisit ? "Cancelling..." : "Cancel Visit & Alert Patients"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* 4. Add Holiday / Branch Closure Modal */}
      <Dialog open={isHolidayModalOpen} onOpenChange={setIsHolidayModalOpen}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-md max-h-[90vh] overflow-y-auto p-4">
          <DialogHeader className="pb-2">
            <DialogTitle className="text-base font-semibold text-slate-900">
              Add Public Holiday or Branch Closure
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Planned branch closures require &ge;7 days notice. Emergency closures trigger 30-min patient alerts.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateHoliday} onKeyDown={(e) => handleEnterNavigation(e)} className="space-y-3">
            <div>
              <label className="text-xs font-medium text-slate-700 block mb-1">Closure Type</label>
              <select
                value={holType}
                onChange={(e) => {
                  setHolType(
                    e.target.value as "NATIONAL_PUBLIC" | "BRANCH_CLOSURE" | "EMERGENCY_CLOSURE"
                  );
                  setHolNeedsConfirm(false);
                  setHolConflicts([]);
                }}
                className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-[13px]"
              >
                <option value="BRANCH_CLOSURE">Planned Branch Closure (&ge;7 days notice)</option>
                <option value="NATIONAL_PUBLIC">National Public Holiday</option>
                <option value="EMERGENCY_CLOSURE">Emergency Same-Day / Short-Notice Closure</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-700 block mb-1">Branch Scope</label>
              <select
                value={holBranchId}
                onChange={(e) => {
                  setHolBranchId(e.target.value);
                  setHolNeedsConfirm(false);
                  setHolConflicts([]);
                }}
                className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-[13px]"
              >
                <option value="">All Branches (Clinic-Wide)</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.branchCode} — {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Date *</label>
                <Input
                  type="date"
                  value={holDate}
                  onChange={(e) => {
                    setHolDate(e.target.value);
                    setHolNeedsConfirm(false);
                    setHolConflicts([]);
                  }}
                  className="h-9 text-[13px]"
                  required
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Name *</label>
                <Input
                  value={holName}
                  onChange={(e) => setHolName(e.target.value)}
                  placeholder="e.g. Republic Day"
                  className="h-9 text-[13px]"
                  required
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-700 block mb-1">Reason / Notice</label>
              <Input
                value={holReason}
                onChange={(e) => setHolReason(e.target.value)}
                placeholder="e.g. Electrical maintenance / Public holiday"
                className="h-9 text-[13px]"
              />
            </div>

            {holNeedsConfirm && holConflicts.length > 0 && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  <span>{holConflicts.length} Booked Appointment(s) Impacted</span>
                </div>
                <p className="text-[11px]">
                  Confirming will queue 30-min outbox alerts for:{" "}
                  {holConflicts.map((c) => `${c.patientName} (${c.timeSlot || ""})`).join(", ")}
                </p>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setIsHolidayModalOpen(false)} className="h-8 text-xs">
                Cancel
              </Button>
              <Button type="submit" disabled={savingHoliday} className="h-8 text-xs bg-rose-600 hover:bg-rose-700 text-white">
                {savingHoliday
                  ? "Saving..."
                  : holNeedsConfirm
                  ? "Confirm Closure & Alert Patients"
                  : "Save Holiday / Closure"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* 5. Add Slot Block Modal (2-Step Dry-Run) */}
      <Dialog open={isAddBlockOpen} onOpenChange={setIsAddBlockOpen}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-md max-h-[90vh] overflow-y-auto p-4">
          <DialogHeader className="pb-2">
            <DialogTitle className="text-base font-semibold text-slate-900">
              Block Doctor Slot / Leave
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Runs conflict detection before preventing appointments in this window
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateBlock} onKeyDown={(e) => handleEnterNavigation(e)} className="space-y-3">
            <div>
              <label className="text-xs font-medium text-slate-700 block mb-1">Practitioner</label>
              <select
                value={blockDoctorId}
                onChange={(e) => {
                  setBlockDoctorId(e.target.value);
                  setBlockNeedsConfirm(false);
                  setBlockConflicts([]);
                }}
                className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-800"
                required
              >
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fullName}
                  </option>
                ))}
              </select>
            </div>

            {branches.length > 0 && (
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Branch Scope</label>
                <select
                  value={blockBranchId}
                  onChange={(e) => {
                    setBlockBranchId(e.target.value);
                    setBlockNeedsConfirm(false);
                    setBlockConflicts([]);
                  }}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-800"
                >
                  <option value="">All Branches (Global Leave)</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.branchCode} — {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Start Date &amp; Time</label>
                <Input
                  type="datetime-local"
                  value={blockStartAt}
                  onChange={(e) => {
                    setBlockStartAt(e.target.value);
                    setBlockNeedsConfirm(false);
                    setBlockConflicts([]);
                  }}
                  className="h-9 text-[13px]"
                  required
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">End Date &amp; Time</label>
                <Input
                  type="datetime-local"
                  value={blockEndAt}
                  onChange={(e) => {
                    setBlockEndAt(e.target.value);
                    setBlockNeedsConfirm(false);
                    setBlockConflicts([]);
                  }}
                  className="h-9 text-[13px]"
                  required
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-700 block mb-1">Reason for Block</label>
              <Input
                value={blockReason}
                onChange={(e) => setBlockReason(e.target.value)}
                placeholder="e.g. Outstation Camp, Conference, Leave"
                className="h-9 text-[13px]"
              />
            </div>

            {blockNeedsConfirm && blockConflicts.length > 0 && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  <span>{blockConflicts.length} Conflicting Appointment(s) Found</span>
                </div>
                <p className="text-[11px]">
                  Patients: {blockConflicts.map((c) => `${c.patientName} (${c.timeSlot || ""})`).join(", ")}
                </p>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setIsAddBlockOpen(false)} className="h-8 text-xs cursor-pointer">
                Cancel
              </Button>
              <Button type="submit" disabled={savingBlock} className="h-8 text-xs bg-amber-600 hover:bg-amber-700 text-white cursor-pointer">
                {savingBlock
                  ? "Blocking..."
                  : blockNeedsConfirm
                  ? "Confirm Block & Notify"
                  : "Check & Block Slot"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
