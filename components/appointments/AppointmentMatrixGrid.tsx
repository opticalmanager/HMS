"use client";

import * as React from "react";
import type { Appointment, AppointmentStatus } from "@/types/hms";
import { formatSlot12h, getLocalDateStr } from "@/utils/appointment-time";
import {
  APPOINTMENT_STATUS_META,
  getAppointmentStatusMeta,
} from "@/utils/appointment-status";

interface AppointmentMatrixGridProps {
  year: number;
  month: number; // 0 = Jan, 10 = Nov
  selectedDate: string; // "YYYY-MM-DD"
  appointments: Appointment[];
  selectedDoctorId?: string;
  onSelectDate: (dateStr: string) => void;
  onSelectAppointment?: (apt: Appointment) => void;
}

const WEEKDAYS = [
  { short: "Sun", full: "Sunday" },
  { short: "Mon", full: "Monday" },
  { short: "Tue", full: "Tuesday" },
  { short: "Wed", full: "Wednesday" },
  { short: "Thu", full: "Thursday" },
  { short: "Fri", full: "Friday" },
  { short: "Sat", full: "Saturday" },
];

const LEGEND_STATUSES: AppointmentStatus[] = [
  "scheduled",
  "arrived",
  "in_consultation",
  "completed",
  "cancelled",
];

const LEGEND = LEGEND_STATUSES.map((status) => ({
  label: APPOINTMENT_STATUS_META[status].label,
  color: APPOINTMENT_STATUS_META[status].dot,
}));

export function AppointmentMatrixGrid({
  year,
  month,
  selectedDate,
  appointments,
  selectedDoctorId = "all",
  onSelectDate,
  onSelectAppointment,
}: AppointmentMatrixGridProps) {
  const todayStr = getLocalDateStr();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDayIndex = new Date(year, month, 1).getDay(); // 0 = Sunday

  const appointmentsByDate = React.useMemo(() => {
    const map: Record<string, Appointment[]> = {};
    for (const a of appointments) {
      if (selectedDoctorId === "all" || a.doctorId === selectedDoctorId) {
        if (!map[a.appointmentDate]) {
          map[a.appointmentDate] = [];
        }
        map[a.appointmentDate].push(a);
      }
    }
    return map;
  }, [appointments, selectedDoctorId]);

  const totalCells = Math.ceil((firstDayIndex + daysInMonth) / 7) * 7;
  const cells = Array.from({ length: totalCells }, (_, i) => {
    const dayNumber = i - firstDayIndex + 1;
    const isCurrentMonth = dayNumber > 0 && dayNumber <= daysInMonth;
    const dateStr = isCurrentMonth
      ? `${year}-${String(month + 1).padStart(2, "0")}-${String(dayNumber).padStart(2, "0")}`
      : "";
    return { dayNumber, isCurrentMonth, dateStr };
  });

  return (
    <div className="flex-1 flex flex-col bg-white border border-slate-200 rounded-xl overflow-hidden select-none h-full">
      {/* Weekday Header */}
      <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50/80">
        {WEEKDAYS.map((w) => (
          <div
            key={w.full}
            title={w.full}
            className="py-2 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-500"
          >
            <span className="sm:hidden">{w.short.slice(0, 1)}</span>
            <span className="hidden sm:inline">{w.short}</span>
          </div>
        ))}
      </div>

      {/* Status Legend */}
      <div className="flex items-center gap-3 overflow-x-auto border-b border-slate-100 bg-white px-3 py-1.5 text-[10px] font-medium text-slate-500">
        {LEGEND.map((l) => (
          <span key={l.label} className="flex items-center gap-1.5 whitespace-nowrap">
            <span className={`h-2 w-2 rounded-full ${l.color}`} />
            {l.label}
          </span>
        ))}
      </div>

      {/* Matrix Cells Grid */}
      <div className="flex-1 grid grid-cols-7 auto-rows-fr divide-x divide-y divide-slate-200 overflow-y-auto">
        {cells.map((cell, idx) => {
          if (!cell.isCurrentMonth) {
            return <div key={idx} className="bg-slate-50/40 min-h-[118px]" />;
          }

          const dayApts = appointmentsByDate[cell.dateStr] || [];
          const isSelected = cell.dateStr === selectedDate;
          const isToday = cell.dateStr === todayStr;
          const totalCount = dayApts.length;

          const scheduledCount = dayApts.filter(
            (a) => a.status === "scheduled" || a.status === "pending_approval"
          ).length;
          const waitingCount = dayApts.filter((a) => a.status === "arrived").length;
          const engagedCount = dayApts.filter((a) => a.status === "in_consultation").length;
          const completedCount = dayApts.filter((a) => a.status === "completed").length;
          const cancelledCount = dayApts.filter(
            (a) => a.status === "cancelled" || a.status === "no_show"
          ).length;

          const segments = [
            { count: scheduledCount, color: APPOINTMENT_STATUS_META.scheduled.dot },
            { count: waitingCount, color: APPOINTMENT_STATUS_META.arrived.dot },
            { count: engagedCount, color: APPOINTMENT_STATUS_META.in_consultation.dot },
            { count: completedCount, color: APPOINTMENT_STATUS_META.completed.dot },
            { count: cancelledCount, color: APPOINTMENT_STATUS_META.cancelled.dot },
          ].filter((s) => s.count > 0);

          return (
            <div
              key={cell.dateStr}
              onClick={() => onSelectDate(cell.dateStr)}
              className={`group relative flex min-h-[118px] flex-col gap-1 p-1.5 text-left transition-colors ${
                isSelected
                  ? "bg-blue-50/50 ring-2 ring-inset ring-[#2563EB]"
                  : "bg-white hover:bg-slate-50/80"
              }`}
            >
              {/* Cell Header */}
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectDate(cell.dateStr);
                  }}
                  aria-label={`Select ${cell.dateStr}, ${totalCount} appointment${totalCount === 1 ? "" : "s"}`}
                  aria-pressed={isSelected}
                  className={`flex h-6 min-w-6 cursor-pointer items-center justify-center rounded-full px-1 text-xs font-semibold tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                    isToday
                      ? "bg-[#2563EB] text-white shadow-xs"
                      : isSelected
                      ? "text-[#2563EB]"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {cell.dayNumber}
                </button>
                {totalCount > 0 && (
                  <span
                    className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-slate-600"
                    title={`${totalCount} total bookings`}
                  >
                    {totalCount}
                  </span>
                )}
              </div>

              {/* Appointment Strips */}
              <div className="flex-1 space-y-1 overflow-hidden">
                {dayApts.slice(0, 3).map((apt) => {
                  const meta = getAppointmentStatusMeta(apt.status);
                  return (
                    <button
                      key={apt.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectAppointment?.(apt);
                      }}
                      aria-label={`${apt.patientName}, token ${apt.tokenNumber}, ${meta.label}`}
                      className="flex w-full cursor-pointer items-center gap-1.5 rounded-md border border-slate-200/80 bg-white px-1.5 py-1 text-left text-[11px] shadow-2xs transition-colors hover:border-slate-300 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                    >
                      <span className={`h-3.5 w-1 shrink-0 rounded-full ${meta.dot}`} />
                      <span className="font-bold tabular-nums text-slate-900">
                        #{apt.tokenNumber}
                      </span>
                      <span className="truncate font-medium text-slate-700">
                        {apt.patientName}
                      </span>
                      <span className="ml-auto hidden shrink-0 font-mono text-[9px] text-slate-400 xl:inline">
                        {formatSlot12h(apt.timeSlot)}
                      </span>
                    </button>
                  );
                })}
                {dayApts.length > 3 && (
                  <div className="pl-1 text-[10px] font-semibold text-[#2563EB]">
                    +{dayApts.length - 3} more
                  </div>
                )}
              </div>

              {/* Status Distribution Bar */}
              {totalCount > 0 && (
                <div className="flex h-1 w-full overflow-hidden rounded-full bg-slate-100">
                  {segments.map((s, i) => (
                    <span
                      key={i}
                      className={s.color}
                      style={{ flexGrow: s.count, flexBasis: 0 }}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
