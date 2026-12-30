"use client";

import * as React from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  datesOfPeriod,
  REPORT_PERIODS,
  type ReportFilterKey,
  type ReportPeriod,
} from "@/lib/reports-catalog";
import { getLocalDateStr } from "@/utils/appointment-time";

export interface ReportFilters {
  period: ReportPeriod;
  from: string;
  to: string;
  doctorId: string;
  mode: string;
  search: string;
}

export function startFilters(): ReportFilters {
  return {
    period: "month",
    ...datesOfPeriod("month", getLocalDateStr()),
    doctorId: "all",
    mode: "all",
    search: "",
  };
}

interface ReportsFilterRibbonProps {
  filters: ReportFilters;
  /** The filters that make a difference for the open report. */
  available: readonly ReportFilterKey[];
  onChange: (filters: ReportFilters) => void;
}

const FIELD =
  "w-full h-9 px-2 rounded-lg border border-slate-200 bg-white text-[13px] text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500";
const LABEL = "block text-[11px] font-semibold text-slate-600 mb-1";

export function ReportsFilterRibbon({ filters, available, onChange }: ReportsFilterRibbonProps) {
  const [doctors, setDoctors] = React.useState<Array<{ id: string; name: string }>>([]);

  React.useEffect(() => {
    let active = true;
    fetch("/api/crm/doctors")
      .then((res) => res.json())
      .then((data) => {
        if (!active || !data?.success || !Array.isArray(data.doctors)) return;
        setDoctors(
          data.doctors.map((d: { id: string; fullName: string }) => ({ id: d.id, name: d.fullName }))
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const set = (change: Partial<ReportFilters>) => onChange({ ...filters, ...change });
  const choosePeriod = (period: ReportPeriod) =>
    set(period === "custom" ? { period } : { period, ...datesOfPeriod(period, getLocalDateStr()) });

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-3 shadow-xs grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 items-end">
      {available.includes("period") && (
        <>
          <label>
            <span className={LABEL}>Period</span>
            <select
              value={filters.period}
              onChange={(e) => choosePeriod(e.target.value as ReportPeriod)}
              className={FIELD}
            >
              {REPORT_PERIODS.map((period) => (
                <option key={period.id} value={period.id}>
                  {period.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className={LABEL}>From</span>
            <Input
              type="date"
              value={filters.from}
              max={filters.to}
              onChange={(e) => e.target.value && set({ from: e.target.value, period: "custom" })}
              className="h-9 text-[13px] px-2"
            />
          </label>
          <label>
            <span className={LABEL}>To</span>
            <Input
              type="date"
              value={filters.to}
              min={filters.from}
              onChange={(e) => e.target.value && set({ to: e.target.value, period: "custom" })}
              className="h-9 text-[13px] px-2"
            />
          </label>
        </>
      )}
      {available.includes("doctor") && (
        <label>
          <span className={LABEL}>Doctor</span>
          <select
            value={filters.doctorId}
            onChange={(e) => set({ doctorId: e.target.value })}
            className={FIELD}
          >
            <option value="all">All doctors</option>
            {doctors.map((doctor) => (
              <option key={doctor.id} value={doctor.id}>
                {doctor.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {available.includes("mode") && (
        <label>
          <span className={LABEL}>Payment mode</span>
          <select value={filters.mode} onChange={(e) => set({ mode: e.target.value })} className={FIELD}>
            <option value="all">All modes</option>
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="card">Card</option>
            <option value="netbanking">Net banking</option>
            <option value="insurance">Insurance</option>
          </select>
        </label>
      )}
      {available.includes("search") && (
        <label className="col-span-2">
          <span className={LABEL}>Search</span>
          <span className="relative block">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400 pointer-events-none" />
            <Input
              value={filters.search}
              maxLength={100}
              onChange={(e) => set({ search: e.target.value })}
              placeholder="Name, UHID, or number"
              className="pl-8 h-9 text-[13px]"
            />
          </span>
        </label>
      )}
    </div>
  );
}
