"use client";

import * as React from "react";
import { Clock, Loader2, Plus, Trash2, Calendar, CheckCircle2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { formatTime12h } from "@/lib/validations/therapy-slots";
import { cn } from "@/lib/utils";
import type { TherapyDayMatrix } from "@/services/domain/therapy-slot-service";

export interface SelectedTherapySession {
  id: string;
  appointmentDate: string;
  timeSlot: string;
  endTime: string;
  stationNumber: number | null; // null = auto-assign first open
}

interface TherapyStationSlotPickerProps {
  branchId: string;
  selectedDate: string;
  onDateChange: (date: string) => void;
  sessions: SelectedTherapySession[];
  onChangeSessions: (sessions: SelectedTherapySession[]) => void;
  followUpDate: string;
  onFollowUpDateChange: (date: string) => void;
  remarks: string;
  onRemarksChange: (val: string) => void;
}

export function TherapyStationSlotPicker({
  branchId,
  selectedDate,
  onDateChange,
  sessions,
  onChangeSessions,
  followUpDate,
  onFollowUpDateChange,
  remarks,
  onRemarksChange,
}: TherapyStationSlotPickerProps) {
  const [matrix, setMatrix] = React.useState<TherapyDayMatrix | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [pickedTimeSlot, setPickedTimeSlot] = React.useState<string>("");
  const [pickedStation, setPickedStation] = React.useState<number | null>(null);

  React.useEffect(() => {
    if (!branchId || !selectedDate) {
      const clearTimer = window.setTimeout(() => setMatrix(null), 0);
      return () => window.clearTimeout(clearTimer);
    }
    let active = true;
    const t = window.setTimeout(() => {
      setLoading(true);
      fetch(
        `/api/crm/therapy-slots/grid?branchId=${encodeURIComponent(branchId)}&date=${encodeURIComponent(selectedDate)}`,
        { cache: "no-store" }
      )
        .then((r) => r.json())
        .then((d) => {
          if (!active) return;
          if (d?.success && d.matrix) {
            setMatrix(d.matrix);
          } else {
            setMatrix(null);
          }
        })
        .catch(() => {
          if (active) setMatrix(null);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(t);
    };
  }, [branchId, selectedDate]);

  const activeSlotRow = React.useMemo(
    () => matrix?.slots.find((s) => s.startTime === pickedTimeSlot) || null,
    [matrix, pickedTimeSlot]
  );

  const handleAddSession = (slotStart: string, slotEnd: string, station: number | null) => {
    const exists = sessions.some(
      (s) =>
        s.appointmentDate === selectedDate &&
        s.timeSlot === slotStart &&
        s.stationNumber === station
    );
    if (exists) return;
    const next: SelectedTherapySession = {
      id: `th-${selectedDate}-${slotStart}-${station ?? "auto"}`,
      appointmentDate: selectedDate,
      timeSlot: slotStart,
      endTime: slotEnd,
      stationNumber: station,
    };
    onChangeSessions([...sessions, next]);
  };

  return (
    <div className="rounded-xl border border-cyan-200/80 bg-cyan-50/35 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-cyan-700" />
            4. Available Therapy Time Slots (Station-Based · No Doctor Required)
          </div>
          <p className="text-[10.5px] text-slate-500">
            Pick one or more slots across single or multiple days. Stations auto-assign S1–S{matrix?.config.stationCount ?? 6} if left on Auto.
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Calendar className="h-3.5 w-3.5 text-slate-400" />
          <Input
            type="date"
            value={selectedDate}
            onChange={(e) => {
              onDateChange(e.target.value);
              setPickedTimeSlot("");
              setPickedStation(null);
            }}
            className="h-8 w-36 bg-white text-xs"
          />
        </div>
      </div>

      {/* Live Available Time Slot Pills */}
      {!branchId ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Select a Clinic Branch above to view available therapy slots.
        </div>
      ) : loading ? (
        <div className="flex items-center justify-center gap-2 py-5 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-cyan-700" />
          Checking live therapy stations...
        </div>
      ) : !matrix || !matrix.isDayActive ? (
        <div className="rounded-lg border border-slate-200 bg-white px-3 py-4 text-center text-xs text-slate-500">
          Therapy centre is closed on this date. Pick another weekday.
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5">
            {matrix.slots.map((slot) => {
              const isFull = slot.openCount <= 0;
              const isPicked = pickedTimeSlot === slot.startTime;
              const alreadyQueued = sessions.some(
                (s) => s.appointmentDate === selectedDate && s.timeSlot === slot.startTime
              );
              return (
                <button
                  key={slot.startTime}
                  type="button"
                  disabled={isFull}
                  onClick={() => {
                    setPickedTimeSlot(slot.startTime);
                    setPickedStation(null);
                    // For ultra-fast single-click booking, also auto-queue if user has 0 sessions yet
                    if (sessions.length === 0) {
                      handleAddSession(slot.startTime, slot.endTime, null);
                    }
                  }}
                  className={cn(
                    "flex flex-col items-start rounded-lg border px-2.5 py-1.5 text-left transition-all cursor-pointer",
                    isFull
                      ? "border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed"
                      : isPicked || alreadyQueued
                      ? "border-[#2563EB] bg-blue-50 ring-1 ring-[#2563EB]/30 text-blue-900"
                      : "border-slate-200 bg-white text-slate-800 hover:border-blue-300 hover:bg-blue-50/40"
                  )}
                >
                  <span className="font-mono text-[11px] font-bold">
                    {formatTime12h(slot.startTime)}
                  </span>
                  <span
                    className={cn(
                      "text-[9.5px] font-semibold",
                      isFull
                        ? "text-rose-500"
                        : slot.openCount <= 2
                        ? "text-amber-700"
                        : "text-emerald-700"
                    )}
                  >
                    {isFull ? "Full" : `${slot.openCount}/${matrix.config.stationCount} open`}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Optional Station Selector for the clicked slot */}
          {activeSlotRow && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-2">
              <span className="text-[10.5px] font-bold text-slate-600 mr-1">
                {formatTime12h(activeSlotRow.startTime)} Station:
              </span>
              <button
                type="button"
                onClick={() => setPickedStation(null)}
                className={cn(
                  "rounded-md border px-2 py-0.5 text-[10.5px] font-semibold cursor-pointer",
                  pickedStation === null
                    ? "border-[#2563EB] bg-blue-50 text-[#2563EB]"
                    : "border-slate-200 bg-white text-slate-600"
                )}
              >
                Auto
              </button>
              {matrix.stations.map((st) => {
                const occupied = Boolean(
                  activeSlotRow.cells.find((c) => c.stationNumber === st.stationNumber)?.booking
                );
                return (
                  <button
                    key={st.stationNumber}
                    type="button"
                    disabled={occupied}
                    onClick={() => setPickedStation(st.stationNumber)}
                    className={cn(
                      "rounded-md border px-2 py-0.5 text-[10.5px] font-semibold cursor-pointer",
                      occupied
                        ? "border-slate-200 bg-slate-100 text-slate-400 line-through cursor-not-allowed"
                        : pickedStation === st.stationNumber
                        ? "border-[#2563EB] bg-blue-50 text-[#2563EB]"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    )}
                  >
                    {st.label}
                  </button>
                );
              })}
              <Button
                type="button"
                size="sm"
                onClick={() =>
                  handleAddSession(activeSlotRow.startTime, activeSlotRow.endTime, pickedStation)
                }
                className="ml-auto h-6 gap-1 bg-[#2563EB] hover:bg-blue-700 px-2 text-[10px] text-white"
              >
                <Plus className="h-3 w-3" />
                Add Slot
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Selected Therapy Sessions Queue */}
      {sessions.length > 0 && (
        <div className="space-y-1.5 rounded-lg border border-blue-200/80 bg-white p-2.5">
          <div className="text-[10.5px] font-bold text-slate-700 flex items-center gap-1">
            <CheckCircle2 className="h-3 w-3 text-emerald-600" />
            Selected Therapy Slot{sessions.length > 1 ? `s (${sessions.length} sessions · Care Plan)` : ""}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {sessions.map((s) => (
              <span
                key={s.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[10.5px] font-semibold text-blue-800"
              >
                <span>
                  {s.appointmentDate} · {formatTime12h(s.timeSlot)} ·{" "}
                  {s.stationNumber ? `S${s.stationNumber}` : "Auto"}
                </span>
                <button
                  type="button"
                  onClick={() => onChangeSessions(sessions.filter((x) => x.id !== s.id))}
                  className="text-blue-500 hover:text-rose-600 cursor-pointer"
                  aria-label="Remove slot"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Follow-up Date & Remarks */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label className="text-[10.5px] font-semibold text-slate-600 block mb-1">
            Follow-up Date (Optional)
          </label>
          <Input
            type="date"
            value={followUpDate}
            onChange={(e) => onFollowUpDateChange(e.target.value)}
            className="h-8 bg-white text-xs"
          />
        </div>
        <div>
          <label className="text-[10.5px] font-semibold text-slate-600 block mb-1">
            Therapy Remarks (Optional)
          </label>
          <Input
            value={remarks}
            onChange={(e) => onRemarksChange(e.target.value)}
            placeholder="Protocol, eye preference, notes..."
            className="h-8 bg-white text-xs"
          />
        </div>
      </div>
    </div>
  );
}
