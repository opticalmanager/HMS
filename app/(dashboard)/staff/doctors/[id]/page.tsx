"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  CalendarClock,
  Clock,
  Building2,
  Phone,
  Stethoscope,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Ban,
  SlidersHorizontal,
  ClipboardList,
  RefreshCw,
  IndianRupee,
  UserCheck,
  ExternalLink,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface BranchAssignment {
  id: string;
  branchId: string;
  assignmentMode: "PRIMARY" | "SCHEDULED_VISITS" | "ON_CALL" | "UNAVAILABLE";
  consultationFeeOverride: string | null;
  minAdvanceNoticeHoursOverride: number | null;
  isActive: boolean;
}

interface DoctorDetail {
  id: string;
  userId: string | null;
  primaryBranchId: string | null;
  fullName: string;
  roleTitle: string | null;
  specialty: string;
  phoneE164: string | null;
  consultationFee: string | number;
  minAdvanceNoticeHours: number;
  isVisitingConsultant: boolean;
  coveredAppointmentTypeCodes: string[];
  blockedAppointmentTypeCodes: string[];
  notes: string | null;
  isActive: boolean;
  agentEnabled: boolean;
  whatsappPhone: string | null;
  branchAssignments: BranchAssignment[];
}

interface BranchRow {
  id: string;
  name: string;
  code: string;
  city: string | null;
  isPrimary: boolean;
}

interface ScheduleRow {
  id: string;
  branchId: string | null;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  slotDurationMinutes: number;
  isActive: boolean;
}

interface SlotBlockRow {
  id: string;
  branchId: string | null;
  startAt: string;
  endAt: string;
  reason: string | null;
}

interface AppointmentRow {
  id: string;
  patientId: string;
  patientName?: string;
  patientPhone?: string;
  patientUhid?: string;
  branchId: string | null;
  branchName?: string | null;
  appointmentDate: string;
  timeSlot: string;
  status: string;
  tokenNumber: number | null;
  chiefComplaints: string | null;
  department: string;
  isWalkIn: boolean;
}

interface AvailableSlot {
  timeSlot: string;
  slotStart: string;
  slotEnd: string;
  status: "AVAILABLE" | "BOOKED" | "BLOCKED" | "PAST";
  block?: {
    id: string;
    reason: string | null;
  } | null;
  appointment?: {
    id: string;
    patientName: string;
    tokenNumber: number | null;
    branchCode: string | null;
  } | null;
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const STATUS_BADGE: Record<string, string> = {
  confirmed: "bg-blue-50 text-blue-700 border-blue-200",
  checked_in: "bg-amber-50 text-amber-700 border-amber-200",
  in_progress: "bg-indigo-50 text-indigo-700 border-indigo-200",
  completed: "bg-emerald-50 text-emerald-700 border-emerald-200",
  cancelled: "bg-rose-50 text-rose-700 border-rose-200",
  no_show: "bg-slate-100 text-slate-600 border-slate-200",
};

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getInitials(name: string): string {
  const cleaned = name.replace(/^Dr\.?\s+/i, "").trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "DR";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function DoctorDetailPage() {
  const params = useParams<{ id: string }>();
  const doctorId = params?.id;

  const [doctor, setDoctor] = useState<DoctorDetail | null>(null);
  const [branches, setBranches] = useState<BranchRow[]>([]);
  const [schedules, setSchedules] = useState<ScheduleRow[]>([]);
  const [blocks, setBlocks] = useState<SlotBlockRow[]>([]);
  const [appointments, setAppointments] = useState<AppointmentRow[]>([]);

  const [selectedDate, setSelectedDate] = useState<string>(getLocalTodayIso());
  const [selectedBranchId, setSelectedBranchId] = useState<string>("");
  const [slots, setSlots] = useState<AvailableSlot[]>([]);
  const [slotsUnavailableReason, setSlotsUnavailableReason] = useState<string | null>(null);
  const [slotDuration, setSlotDuration] = useState<number>(30);
  const [loadingSlots, setLoadingSlots] = useState(false);

  const [apptFilter, setApptFilter] = useState<"upcoming" | "completed" | "all">("upcoming");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDoctor = useCallback(async () => {
    if (!doctorId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/crm/doctors/${doctorId}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || "Failed to load doctor details");
      }
      const data = await res.json();
      setDoctor(data.doctor);
      setBranches(data.branches || []);
      setSchedules(data.schedules || []);
      setBlocks(data.blocks || []);
      setAppointments(data.appointments || []);

      // Pick default branch for live slot check
      const doc: DoctorDetail = data.doctor;
      const availableBranches: BranchRow[] = data.branches || [];
      const activeAssign = doc.branchAssignments?.find(
        (a) => a.isActive && a.assignmentMode !== "UNAVAILABLE"
      );
      const defaultBranch =
        doc.primaryBranchId ||
        activeAssign?.branchId ||
        availableBranches[0]?.id ||
        "";
      setSelectedBranchId((prev) => prev || defaultBranch);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load doctor");
    } finally {
      setLoading(false);
    }
  }, [doctorId]);

  useEffect(() => {
    loadDoctor();
  }, [loadDoctor]);

  const loadAvailableSlots = useCallback(async () => {
    if (!doctorId || !selectedDate) return;
    setLoadingSlots(true);
    try {
      const qs = new URLSearchParams({
        doctorId,
        date: selectedDate,
      });
      if (selectedBranchId) qs.set("branchId", selectedBranchId);

      const res = await fetch(`/api/crm/doctors/${doctorId}/slots?${qs.toString()}`);
      if (!res.ok) {
        setSlots([]);
        setSlotsUnavailableReason("Unable to load slots for this date");
        return;
      }
      const data = await res.json();
      setSlots(data.slots || []);
      setSlotsUnavailableReason(data.unavailableReason || null);
      if (data.effectiveDurationMinutes) {
        setSlotDuration(data.effectiveDurationMinutes);
      }
    } catch {
      setSlots([]);
      setSlotsUnavailableReason("Error loading slots");
    } finally {
      setLoadingSlots(false);
    }
  }, [doctorId, selectedDate, selectedBranchId]);

  useEffect(() => {
    loadAvailableSlots();
  }, [loadAvailableSlots]);

  const branchMap = useMemo(
    () => new Map(branches.map((b) => [b.id, b])),
    [branches]
  );

  const todayIso = getLocalTodayIso();

  const filteredAppointments = useMemo(() => {
    return appointments.filter((a) => {
      if (apptFilter === "upcoming") {
        return (
          a.appointmentDate >= todayIso &&
          a.status !== "completed" &&
          a.status !== "cancelled" &&
          a.status !== "no_show"
        );
      }
      if (apptFilter === "completed") {
        return a.status === "completed";
      }
      return true;
    });
  }, [appointments, apptFilter, todayIso]);

  const upcomingCount = useMemo(
    () =>
      appointments.filter(
        (a) =>
          a.appointmentDate >= todayIso &&
          a.status !== "completed" &&
          a.status !== "cancelled" &&
          a.status !== "no_show"
      ).length,
    [appointments, todayIso]
  );

  const todayCount = useMemo(
    () =>
      appointments.filter(
        (a) =>
          a.appointmentDate === todayIso &&
          a.status !== "cancelled" &&
          a.status !== "no_show"
      ).length,
    [appointments, todayIso]
  );

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-36 animate-pulse rounded-xl border border-slate-200 bg-white" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="h-96 animate-pulse rounded-xl border border-slate-200 bg-white lg:col-span-5" />
          <div className="h-96 animate-pulse rounded-xl border border-slate-200 bg-white lg:col-span-7" />
        </div>
      </div>
    );
  }

  if (error || !doctor) {
    return (
      <div className="space-y-4">
        <Link
          href="/staff"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Doctors &amp; Staff
        </Link>
        <div className="flex items-center gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs font-medium text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error || "Doctor not found"}</span>
        </div>
      </div>
    );
  }

  const feeNum = Number(doctor.consultationFee || 0);

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Top Breadcrumb + Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/staff"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Doctors
          </Link>
          <Link
            href="/staff?tab=staff"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
          >
            Staff Directory
          </Link>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/staff/doctors/${doctorId}/availability`}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700"
          >
            <Clock className="h-3.5 w-3.5" />
            Manage Time Slots &amp; Availability
          </Link>
          <Link
            href="/appointments"
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700"
          >
            <Calendar className="h-3.5 w-3.5" />
            Book Appointment
          </Link>
          <Link
            href="/opd"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <ClipboardList className="h-3.5 w-3.5 text-emerald-600" />
            OPD Queue
          </Link>
          <Link
            href="/settings/schedules"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <CalendarClock className="h-3.5 w-3.5 text-slate-500" />
            Schedule Rules
          </Link>
          <Link
            href="/settings/practitioners"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-slate-500" />
            Edit Profile
          </Link>
        </div>
      </div>

      {/* Doctor Profile Header Card */}
      <div className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-2xs">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-lg font-bold text-white shadow-sm">
              {getInitials(doctor.fullName)}
            </div>
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-slate-900">
                  {doctor.fullName}
                </h1>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                    doctor.isActive
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : "border-slate-200 bg-slate-100 text-slate-600"
                  )}
                >
                  <CheckCircle2 className="h-3 w-3" />
                  {doctor.isActive ? "Active Practitioner" : "Inactive"}
                </span>
                {doctor.isVisitingConsultant && (
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700">
                    Visiting Consultant
                  </span>
                )}
                {doctor.agentEnabled && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                    <Sparkles className="h-3 w-3" />
                    WhatsApp Agent Active
                  </span>
                )}
              </div>

              <p className="text-xs font-semibold text-blue-700">
                {doctor.roleTitle || "Consultant"}
              </p>
              <p className="max-w-3xl text-xs leading-relaxed text-slate-600">
                {doctor.specialty}
              </p>

              {/* Personal & Contact Info Strip */}
              <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <IndianRupee className="h-3.5 w-3.5 text-slate-400" />
                  Fee: <strong className="text-slate-900">₹{feeNum.toLocaleString("en-IN")}</strong>
                </span>
                {doctor.phoneE164 && (
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <Phone className="h-3.5 w-3.5 text-slate-400" />
                    {doctor.phoneE164}
                  </span>
                )}
                {doctor.whatsappPhone && (
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
                    WA: +{doctor.whatsappPhone}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Clock className="h-3.5 w-3.5 text-slate-400" />
                  Min Notice: <strong>{doctor.minAdvanceNoticeHours}h</strong>
                </span>
              </div>
            </div>
          </div>

          {/* KPI Pills */}
          <div className="grid grid-cols-3 gap-2.5 lg:w-72 shrink-0">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-center">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Today
              </p>
              <p className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
                {todayCount}
              </p>
            </div>
            <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-3 text-center">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-blue-700">
                Upcoming
              </p>
              <p className="mt-0.5 text-lg font-bold text-blue-700 tabular-nums">
                {upcomingCount}
              </p>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-center">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
                Open Slots
              </p>
              <p className="mt-0.5 text-lg font-bold text-emerald-700 tabular-nums">
                {slots.filter((s) => s.status === "AVAILABLE").length}
              </p>
            </div>
          </div>
        </div>

        {/* Branch Assignments & Notes */}
        {(doctor.branchAssignments.length > 0 || doctor.notes) && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-slate-500">
                Branches:
              </span>
              {doctor.branchAssignments.map((assign) => {
                const branch = branchMap.get(assign.branchId);
                return (
                  <span
                    key={assign.id}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700"
                  >
                    <Building2 className="h-3 w-3 text-blue-600" />
                    <span className="font-semibold">
                      {branch?.name || "Branch"}
                    </span>
                    <span className="text-slate-400">
                      ({assign.assignmentMode.replace("_", " ")})
                    </span>
                    {assign.consultationFeeOverride && (
                      <span className="font-semibold text-emerald-700 tabular-nums">
                        · ₹{Number(assign.consultationFeeOverride).toLocaleString("en-IN")}
                      </span>
                    )}
                  </span>
                );
              })}
            </div>
            {doctor.notes && (
              <p className="text-[11px] text-slate-500 italic">{doctor.notes}</p>
            )}
          </div>
        )}
      </div>

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* LEFT COLUMN: Live Available Slots + Weekly Schedule + Blocks */}
        <div className="space-y-5 lg:col-span-5">
          {/* Live Available Slots */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Clock className="h-4 w-4 text-emerald-600" />
                  Date-Wise Time Slots
                </h2>
                <p className="text-[11px] text-slate-500">
                  Live slots ({slotDuration}m) — Available, Booked &amp; Not Available
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <Link
                  href={`/staff/doctors/${doctorId}/availability`}
                  className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                >
                  Edit Availability
                </Link>
                <button
                  type="button"
                  onClick={loadAvailableSlots}
                  disabled={loadingSlots}
                  className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50"
                  title="Refresh slots"
                >
                  <RefreshCw className={cn("h-3.5 w-3.5", loadingSlots && "animate-spin")} />
                </button>
              </div>
            </div>

            <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Date
                </label>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
                />
              </div>

              {branches.length > 0 && (
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    Branch
                  </label>
                  <select
                    value={selectedBranchId}
                    onChange={(e) => setSelectedBranchId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code} — {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="mt-4">
              {loadingSlots ? (
                <div className="grid grid-cols-3 gap-2">
                  {[1, 2, 3, 4, 5, 6].map((i) => (
                    <div
                      key={i}
                      className="h-8 animate-pulse rounded-lg bg-slate-100"
                    />
                  ))}
                </div>
              ) : slots.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-4 text-center">
                  <p className="text-xs font-semibold text-slate-700">
                    No open slots on this date
                  </p>
                  {slotsUnavailableReason && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      {slotsUnavailableReason}
                    </p>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {slots.map((slot) => {
                    if (slot.status === "AVAILABLE") {
                      return (
                        <Link
                          key={slot.timeSlot}
                          href={`/staff/doctors/${doctorId}/availability`}
                          className="inline-flex items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50/70 px-2 py-1.5 text-[11px] font-semibold text-emerald-800 tabular-nums transition hover:border-emerald-400 hover:bg-emerald-100"
                          title={`Available at ${slot.timeSlot} — click to manage`}
                        >
                          {slot.timeSlot}
                        </Link>
                      );
                    }
                    if (slot.status === "BOOKED") {
                      return (
                        <div
                          key={slot.timeSlot}
                          className="inline-flex flex-col items-center justify-center rounded-lg border border-blue-200 bg-blue-50/70 px-2 py-1 text-center text-[10px] font-semibold text-blue-800 tabular-nums"
                          title={`Booked: ${slot.appointment?.patientName || "Patient"}`}
                        >
                          <span>{slot.timeSlot}</span>
                          <span className="max-w-full truncate text-[9px] font-normal text-blue-700">
                            {slot.appointment?.patientName || "Booked"}
                          </span>
                        </div>
                      );
                    }
                    if (slot.status === "BLOCKED") {
                      return (
                        <Link
                          key={slot.timeSlot}
                          href={`/staff/doctors/${doctorId}/availability`}
                          className="inline-flex flex-col items-center justify-center rounded-lg border border-rose-200 bg-rose-50/70 px-2 py-1 text-center text-[10px] font-semibold text-rose-700 tabular-nums hover:bg-rose-100"
                          title={`Not Available: ${slot.block?.reason || "Blocked"}`}
                        >
                          <span className="line-through">{slot.timeSlot}</span>
                          <span className="text-[9px] font-normal">Busy</span>
                        </Link>
                      );
                    }
                    return (
                      <div
                        key={slot.timeSlot}
                        className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-medium text-slate-400 tabular-nums"
                        title="Past slot"
                      >
                        {slot.timeSlot}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Weekly Recurring Schedule */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <CalendarClock className="h-4 w-4 text-blue-600" />
                Weekly Schedule
              </h2>
              <Link
                href="/settings/schedules"
                className="text-[11px] font-semibold text-blue-600 hover:underline"
              >
                Edit Hours
              </Link>
            </div>

            {schedules.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">
                No custom weekly schedules configured (uses clinic branch defaults).
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {schedules.map((sch) => {
                  const br = sch.branchId ? branchMap.get(sch.branchId) : null;
                  return (
                    <div
                      key={sch.id}
                      className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="w-9 font-bold text-slate-800">
                          {DAY_NAMES[sch.dayOfWeek] || `D${sch.dayOfWeek}`}
                        </span>
                        <span className="font-medium text-slate-700 tabular-nums">
                          {sch.startTime.slice(0, 5)} – {sch.endTime.slice(0, 5)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-slate-500">
                        {br && (
                          <span className="rounded bg-white px-1.5 py-0.5 font-medium text-slate-600 ring-1 ring-slate-200">
                            {br.code}
                          </span>
                        )}
                        <span className="tabular-nums">{sch.slotDurationMinutes}m</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Active Slot Blocks */}
          {blocks.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4">
              <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-800">
                <Ban className="h-3.5 w-3.5" />
                Upcoming Blocked Slots ({blocks.length})
              </h2>
              <div className="mt-2.5 space-y-2">
                {blocks.map((b) => (
                  <div
                    key={b.id}
                    className="rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs"
                  >
                    <p className="font-semibold text-slate-800 tabular-nums">
                      {new Date(b.startAt).toLocaleString("en-IN", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}{" "}
                      –{" "}
                      {new Date(b.endAt).toLocaleTimeString("en-IN", {
                        timeStyle: "short",
                      })}
                    </p>
                    {b.reason && (
                      <p className="mt-0.5 text-[11px] text-slate-500">{b.reason}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: Booked Slots & Upcoming Appointments */}
        <div className="lg:col-span-7">
          <div className="rounded-xl border border-slate-200 bg-white shadow-2xs">
            <div className="flex flex-col gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <UserCheck className="h-4 w-4 text-blue-600" />
                  Booked Slots &amp; Appointments
                </h2>
                <p className="text-[11px] text-slate-500">
                  Real patient bookings assigned to {doctor.fullName}
                </p>
              </div>

              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-semibold">
                {(["upcoming", "completed", "all"] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setApptFilter(tab)}
                    className={cn(
                      "rounded-md px-2.5 py-1 capitalize transition",
                      apptFilter === tab
                        ? "bg-white text-blue-700 shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    )}
                  >
                    {tab}
                  </button>
                ))}
              </div>
            </div>

            {filteredAppointments.length === 0 ? (
              <div className="p-10 text-center">
                <Stethoscope className="mx-auto h-8 w-8 text-slate-300" />
                <p className="mt-2 text-sm font-semibold text-slate-800">
                  No {apptFilter === "all" ? "" : apptFilter} appointments found
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  New bookings for {doctor.fullName} will appear here immediately.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredAppointments.map((appt) => {
                  const branch = appt.branchId ? branchMap.get(appt.branchId) : null;
                  return (
                    <div
                      key={appt.id}
                      className="flex flex-col gap-3 px-5 py-3.5 transition hover:bg-slate-50/70 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {appt.tokenNumber && (
                            <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                              #{appt.tokenNumber}
                            </span>
                          )}
                          <span className="text-xs font-bold text-slate-900">
                            {appt.patientName || "Patient"}
                          </span>
                          {appt.patientUhid && (
                            <span className="text-[11px] text-slate-500 tabular-nums">
                              ({appt.patientUhid})
                            </span>
                          )}
                          <span
                            className={cn(
                              "rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize",
                              STATUS_BADGE[appt.status] ||
                                "bg-slate-100 text-slate-600 border-slate-200"
                            )}
                          >
                            {appt.status.replace("_", " ")}
                          </span>
                          {appt.isWalkIn && (
                            <span className="rounded bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700">
                              Walk-in
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                          <span className="inline-flex items-center gap-1 font-semibold text-slate-800 tabular-nums">
                            <Calendar className="h-3 w-3 text-blue-600" />
                            {appt.appointmentDate} · {appt.timeSlot}
                          </span>
                          {branch && (
                            <span className="inline-flex items-center gap-1">
                              <Building2 className="h-3 w-3 text-slate-400" />
                              {branch.code}
                            </span>
                          )}
                          {appt.patientPhone && (
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Phone className="h-3 w-3 text-slate-400" />
                              {appt.patientPhone}
                            </span>
                          )}
                        </div>

                        {appt.chiefComplaints && (
                          <p className="text-[11px] text-slate-500">
                            Reason: {appt.chiefComplaints}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <Link
                          href={`/copilot?patientId=${appt.patientId}&appointmentId=${appt.id}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 transition hover:bg-blue-100"
                        >
                          <Sparkles className="h-3 w-3" />
                          Copilot
                        </Link>
                        <Link
                          href="/opd"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-50"
                        >
                          OPD
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
