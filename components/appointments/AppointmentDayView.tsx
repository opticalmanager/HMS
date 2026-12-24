"use client";

import * as React from "react";
import type { Appointment, DoctorBlock } from "@/types/hms";
import { Plus, Coffee } from "lucide-react";
import {
  DAY_VIEW_SLOT_BUCKETS,
  formatSessionLabel,
  formatSlot12h,
  getLocalDateStr,
  parseSlotMinutes,
  slotMatches30MinBucket,
} from "@/utils/appointment-time";
import { getAppointmentStatusMeta } from "@/utils/appointment-status";

interface AppointmentDayViewProps {
  selectedDate: string;
  appointments: Appointment[];
  doctorBlocks: DoctorBlock[];
  doctors?: Array<{ id: string; name: string; dept: string }>;
  selectedDoctorId?: string;
  onSlotClick: (doctorId: string, doctorName: string, timeSlot: string) => void;
  onSelectAppointment: (apt: Appointment) => void;
}

const HOURS = DAY_VIEW_SLOT_BUCKETS;

export function AppointmentDayView({
  selectedDate,
  appointments,
  doctorBlocks,
  doctors,
  selectedDoctorId = "all",
  onSlotClick,
  onSelectAppointment,
}: AppointmentDayViewProps) {
  const doctorsList = React.useMemo(() => {
    const baseDocs = doctors && doctors.length > 0 ? [...doctors] : [];

    const result = [...baseDocs];
    const seenIds = new Set(result.map((d) => d.id));
    const seenNames = new Set(result.map((d) => d.name.toLowerCase()));

    for (const a of appointments) {
      if (a.appointmentDate !== selectedDate || !a.doctorId) continue;
      const dName = a.doctorName || "Assigned Doctor";
      if (!seenIds.has(a.doctorId) && !seenNames.has(dName.toLowerCase())) {
        seenIds.add(a.doctorId);
        seenNames.add(dName.toLowerCase());
        result.push({
          id: a.doctorId,
          name: dName,
          dept: a.department || "General",
        });
      }
    }

    return result;
  }, [doctors, appointments, selectedDate]);

  const visibleDoctors = React.useMemo(() => {
    if (selectedDoctorId === "all") return doctorsList;
    return doctorsList.filter((d) => d.id === selectedDoctorId);
  }, [selectedDoctorId, doctorsList]);

  const todayStr = getLocalDateStr();
  const nowMins = React.useMemo(() => {
    const n = new Date();
    return n.getHours() * 60 + n.getMinutes();
  }, []);

  return (
    <div className="flex-1 flex flex-col bg-white border border-slate-200 rounded-xl overflow-hidden select-none h-full">
      {/* Doctor Columns Header */}
      <div className="flex border-b border-slate-200 bg-slate-50/80">
        <div className="w-20 shrink-0 border-r border-slate-200 p-2 text-center text-[10px] font-semibold uppercase tracking-wider text-slate-500 flex items-center justify-center">
          Time
        </div>
        <div
          className="flex-1 grid"
          style={{ gridTemplateColumns: `repeat(${Math.max(visibleDoctors.length, 1)}, minmax(0, 1fr))` }}
        >
          {visibleDoctors.map((doc) => (
            <div key={doc.id} className="p-2.5 text-center border-r border-slate-200 last:border-r-0">
              <div className="font-bold text-xs text-slate-900 truncate">{doc.name}</div>
              <div className="text-[10px] text-slate-500 font-medium truncate">{doc.dept}</div>
            </div>
          ))}
          {visibleDoctors.length === 0 && (
            <div className="p-2.5 text-center text-xs text-slate-400">No doctors configured</div>
          )}
        </div>
      </div>

      {/* Hourly Grid Rows */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
        {HOURS.map((slotTime, slotIdx) => {
          const slotMins = parseSlotMinutes(slotTime);
          const isNowBucket =
            selectedDate === todayStr &&
            slotMins !== null &&
            nowMins >= slotMins &&
            nowMins < slotMins + 30;
          return (
            <div key={slotTime} className="flex min-h-[52px]">
              {/* Time Axis Column */}
              <div
                className={`w-20 shrink-0 border-r border-slate-200 px-2 py-2 text-[11px] font-mono tabular-nums flex items-center justify-center gap-1 ${
                  isNowBucket
                    ? "bg-blue-50 text-[#2563EB] font-bold"
                    : "bg-slate-50/40 text-slate-400"
                }`}
              >
                {isNowBucket && (
                  <span className="h-1.5 w-1.5 rounded-full bg-[#2563EB] animate-pulse" />
                )}
                {slotTime}
              </div>

              {/* Doctor Columns Grid */}
              <div
                className="flex-1 grid divide-x divide-slate-200"
                style={{ gridTemplateColumns: `repeat(${Math.max(visibleDoctors.length, 1)}, minmax(0, 1fr))` }}
              >
              {visibleDoctors.map((doc) => {
                // Match all DB & local appointments in this 30-minute bucket (handles 24h & 12h + :15/:45 slots)
                const apts = appointments.filter(
                  (a) =>
                    a.appointmentDate === selectedDate &&
                    (a.doctorId === doc.id ||
                      a.doctorName?.toLowerCase() === doc.name.toLowerCase()) &&
                    slotMatches30MinBucket(a.timeSlot, slotTime, {
                      isFirstBucket: slotIdx === 0,
                      isLastBucket: slotIdx === HOURS.length - 1,
                    })
                );

                // Check if slot is blocked (e.g. Lunch break or OT)
                const block = doctorBlocks.find((b) => {
                  const matchesDoc =
                    b.doctorId === "all" ||
                    b.doctorId === doc.id ||
                    b.doctorName?.toLowerCase() === doc.name.toLowerCase();
                  if (!matchesDoc || selectedDate < b.startDate || selectedDate > b.endDate) {
                    return false;
                  }
                  if (!b.startTime) return true;
                  const bStart = parseSlotMinutes(b.startTime);
                  const bEnd = parseSlotMinutes(b.endTime || b.startTime);
                  if (slotMins !== null && bStart !== null && bEnd !== null) {
                    return slotMins >= bStart && slotMins <= bEnd;
                  }
                  return slotTime >= b.startTime && slotTime <= (b.endTime || "");
                });

                if (block) {
                  return (
                    <div
                      key={doc.id}
                      className="p-1.5 bg-amber-50/70 border-l-2 border-amber-500 flex items-center justify-between gap-1 text-xs text-amber-800"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Coffee className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                        <span className="font-semibold capitalize text-[11px] truncate">
                          {block.reason.replace("_", " ")} Block
                        </span>
                      </div>
                      <span className="shrink-0 rounded-full border border-amber-300 bg-white px-1.5 py-0.5 text-[9px] font-semibold text-amber-700">
                        Unavailable
                      </span>
                    </div>
                  );
                }

                if (apts.length > 0) {
                  return (
                    <div key={doc.id} className="p-1 space-y-1">
                      {apts.map((apt) => {
                        const meta = getAppointmentStatusMeta(apt.status);
                        return (
                          <button
                            key={apt.id}
                            type="button"
                            onClick={() => onSelectAppointment(apt)}
                            className={`w-full text-left p-1.5 rounded-lg border text-xs cursor-pointer transition-all ${meta.block}`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-bold text-[11px] truncate">
                                #{apt.tokenNumber} {apt.patientName}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold leading-none ${meta.chip}`}
                              >
                                <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                                {meta.label}
                              </span>
                              <span
                                className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[9px] font-bold leading-none ${
                                  apt.visitType === "TELECOMMUNICATION"
                                    ? "border-violet-200 bg-violet-50 text-violet-700"
                                    : "border-slate-200 bg-white/80 text-slate-600"
                                }`}
                              >
                                {apt.visitType === "TELECOMMUNICATION" ? "Telecommunication" : "On Centre"}
                              </span>
                              {formatSessionLabel(apt) && (
                                <span className="text-[9px] font-semibold text-indigo-700">
                                  {formatSessionLabel(apt)}
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500 font-mono mt-1 truncate">
                              {apt.visitType === "TELECOMMUNICATION"
                                ? "Telecommunication"
                                : formatSlot12h(apt.timeSlot)}{" "}
                              • {apt.patientUhid}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  );
                }

                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => onSlotClick(doc.id, doc.name, slotTime)}
                    aria-label={`Book ${doc.name} at ${slotTime}`}
                    className="group/cell p-1 h-full w-full hover:bg-blue-50/50 cursor-pointer flex items-center justify-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2563EB]"
                  >
                    <span className="flex items-center gap-1 text-[10px] font-semibold text-[#2563EB] opacity-100 lg:opacity-0 lg:group-hover/cell:opacity-100 transition-opacity">
                      <Plus className="h-3 w-3" /> Book
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          );
        })}
      </div>
    </div>
  );
}
