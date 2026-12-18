"use client";

import * as React from "react";
import Link from "next/link";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { clinicalStore } from "@/services/clinical-store";
import type { DoctorWeeklySchedule } from "@/types/hms";
import { CalendarCheck, Save, Loader2, AlertCircle, ExternalLink, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { invalidateSwrCache } from "@/lib/client-swr";
import { useActiveBranch } from "@/hooks/useActiveBranch";

export interface DoctorOption {
  id: string;
  name: string;
  dept: string;
}

interface DoctorAvailabilityModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  doctors?: DoctorOption[];
}

interface DbScheduleRow {
  id: string;
  doctorId: string;
  branchId: string | null;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  slotDurationMins: number;
  isActive: boolean;
}

const DAYS = [
  { index: 1, name: "Monday" },
  { index: 2, name: "Tuesday" },
  { index: 3, name: "Wednesday" },
  { index: 4, name: "Thursday" },
  { index: 5, name: "Friday" },
  { index: 6, name: "Saturday" },
  { index: 0, name: "Sunday" },
];

function createDefaultDays(): DoctorWeeklySchedule["days"] {
  return {
    0: { isActive: false, morningStart: "09:00", morningEnd: "13:00", eveningStart: "", eveningEnd: "" },
    1: { isActive: true, morningStart: "09:00", morningEnd: "13:00", eveningStart: "16:00", eveningEnd: "20:00" },
    2: { isActive: true, morningStart: "09:00", morningEnd: "13:00", eveningStart: "16:00", eveningEnd: "20:00" },
    3: { isActive: true, morningStart: "09:00", morningEnd: "13:00", eveningStart: "16:00", eveningEnd: "20:00" },
    4: { isActive: true, morningStart: "09:00", morningEnd: "13:00", eveningStart: "16:00", eveningEnd: "20:00" },
    5: { isActive: true, morningStart: "09:00", morningEnd: "13:00", eveningStart: "16:00", eveningEnd: "20:00" },
    6: { isActive: true, morningStart: "09:00", morningEnd: "14:00", eveningStart: "", eveningEnd: "" },
  };
}

function buildScheduleFromDb(
  doc: DoctorOption,
  rows: DbScheduleRow[]
): DoctorWeeklySchedule {
  if (rows.length === 0) {
    return {
      doctorId: doc.id,
      doctorName: doc.name,
      department: doc.dept,
      slotDurationMinutes: 15,
      maxOverbookingSlots: 5,
      days: createDefaultDays(),
    };
  }

  const days: DoctorWeeklySchedule["days"] = {};
  for (let dayIdx = 0; dayIdx <= 6; dayIdx++) {
    const dayRows = rows
      .filter((r) => r.dayOfWeek === dayIdx)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
    const activeRows = dayRows.filter((r) => r.isActive);

    if (activeRows.length === 0) {
      days[dayIdx] = {
        isActive: false,
        morningStart: dayRows[0]?.startTime.slice(0, 5) || "09:00",
        morningEnd: dayRows[0]?.endTime.slice(0, 5) || "13:00",
        eveningStart: dayRows[1]?.startTime.slice(0, 5) || "",
        eveningEnd: dayRows[1]?.endTime.slice(0, 5) || "",
      };
    } else if (activeRows.length === 1) {
      const only = activeRows[0];
      const start = only.startTime.slice(0, 5);
      const end = only.endTime.slice(0, 5);
      if (start < "14:00") {
        days[dayIdx] = {
          isActive: true,
          morningStart: start,
          morningEnd: end,
          eveningStart: "",
          eveningEnd: "",
        };
      } else {
        days[dayIdx] = {
          isActive: true,
          morningStart: "",
          morningEnd: "",
          eveningStart: start,
          eveningEnd: end,
        };
      }
    } else {
      days[dayIdx] = {
        isActive: true,
        morningStart: activeRows[0].startTime.slice(0, 5),
        morningEnd: activeRows[0].endTime.slice(0, 5),
        eveningStart: activeRows[1].startTime.slice(0, 5),
        eveningEnd: activeRows[1].endTime.slice(0, 5),
      };
    }
  }

  return {
    doctorId: doc.id,
    doctorName: doc.name,
    department: doc.dept,
    slotDurationMinutes:
      rows.find((r) => r.isActive)?.slotDurationMins || rows[0]?.slotDurationMins || 15,
    maxOverbookingSlots: 5,
    days,
  };
}

interface ScheduleBookingConflictItem {
  appointmentId: string;
  patientName: string;
  appointmentDate: string;
  timeSlot: string;
  reason: string;
}

export function DoctorAvailabilityModal({
  open,
  onOpenChange,
  doctors: initialDoctors = [],
}: DoctorAvailabilityModalProps) {
  const { activeBranchId } = useActiveBranch();
  const [branches, setBranches] = React.useState<Array<{ id: string; name: string; code: string }>>([]);
  const [branchOverrideId, setBranchOverrideId] = React.useState<string | null>(null);
  const selectedBranchId = branchOverrideId !== null ? branchOverrideId : activeBranchId || "";
  const [fetchedDoctors, setFetchedDoctors] = React.useState<DoctorOption[] | null>(null);
  const doctors = React.useMemo(
    () => (fetchedDoctors && fetchedDoctors.length > 0 ? fetchedDoctors : initialDoctors),
    [fetchedDoctors, initialDoctors]
  );
  const loadingDoctors = open && fetchedDoctors === null && initialDoctors.length === 0;

  const [selectedDoctorId, setSelectedDoctorId] = React.useState<string>("");
  const activeDoctorId = React.useMemo(
    () => (doctors.some((d) => d.id === selectedDoctorId) ? selectedDoctorId : doctors[0]?.id || ""),
    [doctors, selectedDoctorId]
  );

  const [schedule, setSchedule] = React.useState<DoctorWeeklySchedule | null>(null);
  const [loadedKey, setLoadedKey] = React.useState<string>("");
  const targetLoadKey = `${activeDoctorId}:${selectedBranchId || "all"}`;
  const loadingSchedule = open && !!activeDoctorId && loadedKey !== targetLoadKey;
  const [hasSavedDbRows, setHasSavedDbRows] = React.useState(true);
  const [isSaving, setIsSaving] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [conflicts, setConflicts] = React.useState<ScheduleBookingConflictItem[]>([]);

  React.useEffect(() => {
    if (!open) return;
    let active = true;
    Promise.all([
      fetch("/api/crm/doctors", { cache: "no-store" }).then((res) => res.json()),
      fetch("/api/crm/branches", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
    ])
      .then(([data, branchData]) => {
        if (!active) return;
        if (branchData?.success && Array.isArray(branchData.branches)) {
          setBranches(
            branchData.branches.map((b: { id: string; name: string; code: string }) => ({
              id: b.id,
              name: b.name,
              code: b.code,
            }))
          );
        }
        if (data?.success && Array.isArray(data.doctors)) {
          setFetchedDoctors(
            data.doctors.map((d: { id: string; fullName: string; specialty?: string }) => ({
              id: d.id,
              name: d.fullName,
              dept: d.specialty || "General",
            }))
          );
        } else {
          setFetchedDoctors([]);
        }
      })
      .catch(() => {
        if (active) {
          setFetchedDoctors([]);
          if (initialDoctors.length === 0) {
            setErrorMsg("Unable to load clinic doctors.");
          }
        }
      });
    return () => {
      active = false;
    };
  }, [open, initialDoctors.length]);

  // Load real recurring schedules from PostgreSQL whenever doctor, branch, or modal open state changes
  React.useEffect(() => {
    if (!open || !activeDoctorId) return;
    const doc = doctors.find((d) => d.id === activeDoctorId);
    if (!doc) return;

    let active = true;
    const branchQs = selectedBranchId ? `&branchId=${encodeURIComponent(selectedBranchId)}` : "";
    fetch(`/api/crm/schedules?doctorId=${encodeURIComponent(activeDoctorId)}${branchQs}`, {
      cache: "no-store",
    })
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        const allRows: DbScheduleRow[] =
          data?.success && Array.isArray(data.schedules) ? data.schedules : [];
        const rows = selectedBranchId
          ? allRows.filter((r) => r.branchId === selectedBranchId)
          : allRows.filter((r) => r.branchId === null);
        const effectiveRows = rows.length > 0 ? rows : allRows;
        setHasSavedDbRows(effectiveRows.length > 0);
        setSchedule(buildScheduleFromDb(doc, effectiveRows));
        setErrorMsg(null);
        setConflicts([]);
        setLoadedKey(targetLoadKey);
      })
      .catch(() => {
        if (!active) return;
        setHasSavedDbRows(false);
        setSchedule(buildScheduleFromDb(doc, []));
        setErrorMsg("Could not load saved schedule from server; showing default template.");
        setLoadedKey(targetLoadKey);
      });

    return () => {
      active = false;
    };
  }, [open, activeDoctorId, selectedBranchId, targetLoadKey, doctors]);

  const handleToggleDay = (dayIndex: number) => {
    setSchedule((prev) => {
      if (!prev) return prev;
      const current = prev.days[dayIndex];
      return {
        ...prev,
        days: {
          ...prev.days,
          [dayIndex]: {
            ...current,
            isActive: !current.isActive,
            morningStart: current.morningStart || "09:00",
            morningEnd: current.morningEnd || "13:00",
          },
        },
      };
    });
  };

  const handleTimeChange = (
    dayIndex: number,
    field: "morningStart" | "morningEnd" | "eveningStart" | "eveningEnd",
    value: string
  ) => {
    setSchedule((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        days: {
          ...prev.days,
          [dayIndex]: {
            ...prev.days[dayIndex],
            [field]: value,
          },
        },
      };
    });
  };

  const handleSave = async (confirmBookingConflicts = false) => {
    if (!schedule || !activeDoctorId) return;
    setErrorMsg(null);

    // Validate shifts before issuing a single atomic write
    const daysPayload: Array<{
      dayOfWeek: number;
      shifts: Array<{ startTime: string; endTime: string }>;
    }> = [];

    for (const day of DAYS) {
      const cfg = schedule.days[day.index];
      const shifts: Array<{ startTime: string; endTime: string }> = [];
      if (cfg?.isActive) {
        if (cfg.morningStart || cfg.morningEnd) {
          if (!cfg.morningStart || !cfg.morningEnd || cfg.morningStart >= cfg.morningEnd) {
            setErrorMsg(`${day.name}: Morning shift start must be earlier than end time.`);
            return;
          }
          shifts.push({ startTime: cfg.morningStart, endTime: cfg.morningEnd });
        }
        if (cfg.eveningStart || cfg.eveningEnd) {
          if (!cfg.eveningStart || !cfg.eveningEnd || cfg.eveningStart >= cfg.eveningEnd) {
            setErrorMsg(`${day.name}: Evening shift start must be earlier than end time.`);
            return;
          }
          shifts.push({ startTime: cfg.eveningStart, endTime: cfg.eveningEnd });
        }
        if (shifts.length === 0) {
          setErrorMsg(`${day.name}: Active day must have at least one shift or be marked Off Duty.`);
          return;
        }
        if (shifts.length === 2 && shifts[0].endTime > shifts[1].startTime) {
          setErrorMsg(`${day.name}: Morning shift cannot overlap Evening shift.`);
          return;
        }
      }
      daysPayload.push({ dayOfWeek: day.index, shifts });
    }

    setIsSaving(true);
    try {
      const res = await fetch("/api/crm/schedules/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "BULK_SYNC_GRID",
          doctorId: activeDoctorId,
          branchId: selectedBranchId || null,
          slotDurationMins: schedule.slotDurationMinutes,
          confirmBookingConflicts,
          days: daysPayload,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to save doctor availability");
      }

      if (data.requiresConfirmation) {
        setConflicts(data.conflicts || []);
        return;
      }

      setConflicts([]);
      clinicalStore.updateDoctorAvailability(schedule);
      invalidateSwrCache("slots:");
      invalidateSwrCache("appts:");
      invalidateSwrCache("doctor:");
      invalidateSwrCache("doctors:");
      invalidateSwrCache("staff:");
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("hms-doctor-schedule-updated"));
      }
      toast.success(
        `Weekly availability saved (${schedule.slotDurationMinutes}m slots) for ${schedule.doctorName}`
      );
      onOpenChange(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save doctor availability";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto p-6">
        <DialogHeader>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-lg bg-blue-50 text-blue-700">
                <CalendarCheck className="h-5 w-5" />
              </div>
              <div>
                <DialogTitle className="text-lg font-bold text-slate-900">
                  Doctor Availability &amp; Weekly Shifts
                </DialogTitle>
                <p className="text-xs text-slate-500">
                  Configure consultation timings, slot duration, and off-days for your clinic doctors.
                </p>
              </div>
            </div>
            <Link
              href="/settings/schedules"
              onClick={() => onOpenChange(false)}
              className="text-xs font-medium text-blue-600 hover:text-blue-700 inline-flex items-center gap-1 shrink-0 mt-1"
            >
              <span>Full Schedule &amp; Leaves</span>
              <ExternalLink className="h-3 w-3" />
            </Link>
          </div>
        </DialogHeader>

        {errorMsg && (
          <div className="mt-2 flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {loadingDoctors && doctors.length === 0 ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
            <span>Loading clinic doctors...</span>
          </div>
        ) : doctors.length === 0 ? (
          <div className="py-10 text-center space-y-2 border border-dashed border-slate-200 rounded-lg bg-slate-50/50 mt-2">
            <p className="text-sm font-medium text-slate-700">No active doctors found in this clinic</p>
            <p className="text-xs text-slate-500">
              Add doctors in Staff &amp; Doctors settings to configure their weekly availability.
            </p>
          </div>
        ) : (
          <div className="space-y-4 py-2">
            {/* Top Settings Row */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 p-3 bg-slate-50 rounded-lg border border-slate-200">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Select Doctor</label>
                <select
                  value={activeDoctorId}
                  onChange={(e) => setSelectedDoctorId(e.target.value)}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-800"
                >
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.dept})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Branch Scope</label>
                <select
                  value={selectedBranchId}
                  onChange={(e) => setBranchOverrideId(e.target.value)}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-800"
                >
                  <option value="">All Branches (Clinic-wide)</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Slot Interval Duration</label>
                <select
                  value={schedule?.slotDurationMinutes ?? 15}
                  disabled={!schedule || loadingSchedule}
                  onChange={(e) =>
                    setSchedule((prev) => prev && { ...prev, slotDurationMinutes: Number(e.target.value) })
                  }
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-800 disabled:opacity-50"
                >
                  <option value={5}>5 minutes</option>
                  <option value={10}>10 minutes</option>
                  <option value={15}>15 minutes (Standard)</option>
                  <option value={20}>20 minutes</option>
                  <option value={30}>30 minutes</option>
                  <option value={45}>45 minutes</option>
                  <option value={60}>60 minutes (Comprehensive)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Max Daily Overbooking</label>
                <Input
                  type="number"
                  min={0}
                  max={20}
                  disabled={!schedule || loadingSchedule}
                  value={schedule?.maxOverbookingSlots ?? 5}
                  onChange={(e) =>
                    setSchedule((prev) => prev && { ...prev, maxOverbookingSlots: Number(e.target.value) })
                  }
                  className="h-9 text-xs"
                />
              </div>
            </div>

            {/* Weekly Days Schedule Matrix */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <div className="text-xs font-bold text-slate-900">Weekly Working Shifts (Mon - Sun)</div>
                {!loadingSchedule && !hasSavedDbRows && (
                  <Badge variant="outline" className="text-[10px] font-medium text-amber-700 border-amber-200 bg-amber-50">
                    Default template — click Save to apply
                  </Badge>
                )}
              </div>

              {loadingSchedule || !schedule ? (
                <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500 border border-slate-200 rounded-lg">
                  <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                  <span>Loading doctor schedule...</span>
                </div>
              ) : (
                <div className="space-y-2">
                  {DAYS.map((d) => {
                    const dayConfig = schedule.days[d.index] || {
                      isActive: false,
                      morningStart: "09:00",
                      morningEnd: "13:00",
                      eveningStart: "",
                      eveningEnd: "",
                    };

                    return (
                      <div
                        key={d.index}
                        className={`p-3 rounded-lg border transition-all ${
                          dayConfig.isActive
                            ? "bg-white border-slate-200"
                            : "bg-slate-50/70 border-slate-200/70 opacity-75"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-3 w-32">
                            <label className="inline-flex items-center cursor-pointer">
                              <input
                                type="checkbox"
                                checked={dayConfig.isActive}
                                onChange={() => handleToggleDay(d.index)}
                                className="sr-only peer"
                              />
                              <div className="w-8 h-4.5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:bg-blue-600 relative" />
                              <span className="ml-2 text-xs font-bold text-slate-800">{d.name}</span>
                            </label>
                          </div>

                          {dayConfig.isActive ? (
                            <div className="flex flex-wrap items-center gap-4 flex-1">
                              {/* Morning Shift */}
                              <div className="flex items-center gap-1.5">
                                <span className="text-[11px] font-semibold text-slate-500">Morning:</span>
                                <Input
                                  type="time"
                                  value={dayConfig.morningStart}
                                  onChange={(e) => handleTimeChange(d.index, "morningStart", e.target.value)}
                                  className="h-7 w-26 text-[11px] px-1.5"
                                />
                                <span className="text-slate-400">to</span>
                                <Input
                                  type="time"
                                  value={dayConfig.morningEnd}
                                  onChange={(e) => handleTimeChange(d.index, "morningEnd", e.target.value)}
                                  className="h-7 w-26 text-[11px] px-1.5"
                                />
                              </div>

                              {/* Evening Shift */}
                              <div className="flex items-center gap-1.5">
                                <span className="text-[11px] font-semibold text-slate-500">Evening:</span>
                                <Input
                                  type="time"
                                  value={dayConfig.eveningStart}
                                  onChange={(e) => handleTimeChange(d.index, "eveningStart", e.target.value)}
                                  className="h-7 w-26 text-[11px] px-1.5"
                                />
                                <span className="text-slate-400">to</span>
                                <Input
                                  type="time"
                                  value={dayConfig.eveningEnd}
                                  onChange={(e) => handleTimeChange(d.index, "eveningEnd", e.target.value)}
                                  className="h-7 w-26 text-[11px] px-1.5"
                                />
                              </div>
                            </div>
                          ) : (
                            <div className="text-[11px] font-semibold text-slate-400 italic">
                              Off Duty / Clinic Closed
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {conflicts.length > 0 && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 space-y-2">
            <div className="flex items-start gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">
                  {conflicts.length} Upcoming Booked Appointment(s) Affected
                </div>
                <p className="text-[11px] text-amber-800">
                  Existing bookings stay protected from double-booking. Confirm to apply the updated slot schedule anyway.
                </p>
              </div>
            </div>
            <ul className="max-h-24 overflow-y-auto space-y-0.5 rounded border border-amber-200 bg-white/80 p-2 text-[11px]">
              {conflicts.map((c) => (
                <li key={c.appointmentId}>• {c.reason}</li>
              ))}
            </ul>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="xs" onClick={() => setConflicts([])}>
                Cancel
              </Button>
              <Button
                type="button"
                size="xs"
                disabled={isSaving}
                onClick={() => void handleSave(true)}
                className="bg-amber-600 hover:bg-amber-700 text-white"
              >
                Apply Anyway (Keep Bookings Protected)
              </Button>
            </div>
          </div>
        )}

        <DialogFooter className="pt-4 border-t border-slate-200 mt-4">
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={isSaving}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => void handleSave(false)}
            disabled={isSaving || loadingSchedule || !schedule || doctors.length === 0}
            className="bg-[#2563EB] hover:bg-blue-700 text-xs gap-1.5"
          >
            {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            <span>{isSaving ? "Saving..." : "Save Weekly Availability"}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
