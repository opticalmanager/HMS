"use client";

import * as React from "react";
import type { Appointment, DoctorBlock } from "@/types/hms";
import {
  WEEK_VIEW_HOUR_BUCKETS,
  formatSessionLabel,
  formatSlot12h,
  getLocalDateStr,
  slotMatchesHourBucket,
} from "@/utils/appointment-time";
import { getAppointmentStatusMeta } from "@/utils/appointment-status";

interface AppointmentWeekViewProps {
  selectedDate: string; // "YYYY-MM-DD"
  appointments: Appointment[];
  doctorBlocks: DoctorBlock[];
  selectedDoctorId?: string;
  onSelectDate: (dateStr: string) => void;
  onSelectAppointment: (apt: Appointment) => void;
}

const HOURS = WEEK_VIEW_HOUR_BUCKETS;

export function AppointmentWeekView({
  selectedDate,
  appointments,
  selectedDoctorId = "all",
  onSelectDate,
  onSelectAppointment,
}: AppointmentWeekViewProps) {
  // Compute start of current week (Sunday) using local calendar date
  const [yPart, mPart, dPart] = selectedDate.split("-").map(Number);
  const current =
    Number.isFinite(yPart) && Number.isFinite(mPart) && Number.isFinite(dPart)
      ? new Date(yPart, mPart - 1, dPart)
      : new Date();
  const dayOfWeek = current.getDay(); // 0 = Sunday
  const startOfWeek = new Date(current);
  startOfWeek.setDate(current.getDate() - dayOfWeek);

  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(startOfWeek);
    d.setDate(startOfWeek.getDate() + i);
    const dateStr = getLocalDateStr(d);
    const dayName = d.toLocaleDateString("en-US", { weekday: "short" });
    const dayNum = d.getDate();
    return { dateStr, dayName, dayNum };
  });

  const todayStr = getLocalDateStr();

  return (
    <div className="flex-1 flex flex-col bg-white border border-slate-200 rounded-xl overflow-hidden select-none h-full">
      <div className="flex-1 overflow-auto">
        <div className="min-w-[760px]">
          {/* 7-Day Header */}
          <div className="grid grid-cols-8 border-b border-slate-200 bg-slate-50/80 sticky top-0 z-10">
            <div className="p-2 border-r border-slate-200 text-center text-[10px] font-semibold uppercase tracking-wider text-slate-500 flex items-center justify-center">
              Time
            </div>
            {weekDays.map((d) => {
              const isSelected = d.dateStr === selectedDate;
              const isToday = d.dateStr === todayStr;
              return (
                <button
                  key={d.dateStr}
                  type="button"
                  onClick={() => onSelectDate(d.dateStr)}
                  className={`p-2 text-center border-r border-slate-200 last:border-r-0 cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2563EB] ${
                    isSelected ? "bg-blue-50/70 border-b-2 border-b-[#2563EB]" : "hover:bg-slate-100"
                  }`}
                >
                  <div className="text-[11px] font-semibold text-slate-500">{d.dayName}</div>
                  <div
                    className={`mx-auto mt-0.5 flex h-6 w-6 items-center justify-center rounded-full text-sm font-bold tabular-nums ${
                      isToday
                        ? "bg-[#2563EB] text-white shadow-xs"
                        : isSelected
                        ? "text-[#2563EB]"
                        : "text-slate-900"
                    }`}
                  >
                    {d.dayNum}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Hourly Grid Rows */}
          <div className="divide-y divide-slate-100">
            {HOURS.map((h, hIdx) => (
              <div key={h} className="grid grid-cols-8 min-h-[56px]">
                <div className="border-r border-slate-200 p-2 text-[11px] font-mono tabular-nums text-slate-400 bg-slate-50/40 flex items-center justify-center">
                  {h}
                </div>

                {weekDays.map((d) => {
                  const apts = appointments.filter((a) => {
                    const matchesDate = a.appointmentDate === d.dateStr;
                    const matchesDoctor = selectedDoctorId === "all" || a.doctorId === selectedDoctorId;
                    const matchesHour = slotMatchesHourBucket(a.timeSlot, h, {
                      isFirstBucket: hIdx === 0,
                      isLastBucket: hIdx === HOURS.length - 1,
                    });
                    return matchesDate && matchesDoctor && matchesHour;
                  });
                  const isToday = d.dateStr === todayStr;

                  return (
                    <div
                      key={d.dateStr}
                      className={`p-1 border-r border-slate-200 last:border-r-0 space-y-1 transition-colors ${
                        isToday ? "bg-blue-50/30" : "hover:bg-slate-50/60"
                      }`}
                    >
                      {apts.map((a) => {
                        const meta = getAppointmentStatusMeta(a.status);
                        return (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => onSelectAppointment(a)}
                            className={`w-full text-left p-1 rounded-md border text-[10px] cursor-pointer transition-colors ${meta.block}`}
                          >
                            <div className="flex items-center gap-1">
                              <span className={`h-2 w-2 shrink-0 rounded-full ${meta.dot}`} />
                              <span className="font-bold tabular-nums">#{a.tokenNumber}</span>
                              <span className="truncate">{a.patientName}</span>
                            </div>
                            <div className="mt-0.5 flex items-center justify-between gap-1 text-[9px] text-slate-500">
                              {a.visitType === "TELECOMMUNICATION" ? (
                                <span className="font-bold text-violet-700 truncate">
                                  Telecommunication
                                </span>
                              ) : (
                                <span className="font-mono">{formatSlot12h(a.timeSlot)}</span>
                              )}
                              {formatSessionLabel(a) && (
                                <span className="font-semibold text-indigo-700">
                                  {formatSessionLabel(a)}
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
