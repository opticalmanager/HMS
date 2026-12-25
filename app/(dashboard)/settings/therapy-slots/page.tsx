"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Save,
  Loader2,
  Clock,
  Plus,
  Minus,
  AlertTriangle,
  Building2,
  LayoutGrid,
  CheckCircle2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { formatTime12h, generateTherapyTimeSlots } from "@/lib/validations/therapy-slots";

interface BranchRow {
  id: string;
  name: string;
}

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function TherapySlotSettingsPage() {
  const [branches, setBranches] = React.useState<BranchRow[]>([]);
  const [selectedBranchId, setSelectedBranchId] = React.useState<string>("");
  const [startTime, setStartTime] = React.useState("09:40");
  const [closingTime, setClosingTime] = React.useState("18:45");
  const [slotDurationMinutes, setSlotDurationMinutes] = React.useState(45);
  const [stationCount, setStationCount] = React.useState(6);
  const [stationLabels, setStationLabels] = React.useState<string[]>([]);
  const [activeDays, setActiveDays] = React.useState<number[]>([0, 1, 2, 3, 4, 5, 6]);
  const [configSource, setConfigSource] = React.useState<
    "BRANCH" | "ORG_DEFAULT" | "SYSTEM_DEFAULT"
  >("SYSTEM_DEFAULT");
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [warningMsg, setWarningMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    fetch("/api/crm/branches")
      .then((r) => r.json())
      .then((d) => {
        if (d?.success && Array.isArray(d.branches)) {
          setBranches(d.branches);
        }
      })
      .catch(() => {});
  }, []);

  const loadConfig = React.useCallback(async (branchId: string) => {
    setLoading(true);
    setWarningMsg(null);
    try {
      const qs = branchId ? `?branchId=${encodeURIComponent(branchId)}` : "";
      const res = await fetch(`/api/crm/therapy-slots/config${qs}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success && data.config) {
        setStartTime(data.config.startTime);
        setClosingTime(data.config.closingTime);
        setSlotDurationMinutes(data.config.slotDurationMinutes);
        setStationCount(data.config.stationCount);
        setStationLabels(
          Array.isArray(data.config.stationLabelsJson) ? data.config.stationLabelsJson : []
        );
        setActiveDays(
          Array.isArray(data.config.activeDaysJson)
            ? data.config.activeDaysJson
            : [0, 1, 2, 3, 4, 5, 6]
        );
        if (data.config.source) setConfigSource(data.config.source);
      }
    } catch {
      toast.error("Failed to load therapy slot settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const t = window.setTimeout(() => void loadConfig(selectedBranchId), 0);
    return () => window.clearTimeout(t);
  }, [selectedBranchId, loadConfig]);

  const previewSlots = React.useMemo(
    () => generateTherapyTimeSlots(startTime, closingTime, slotDurationMinutes),
    [startTime, closingTime, slotDurationMinutes]
  );

  const dailyCapacity = previewSlots.length * stationCount;

  const handleSave = async (force = false) => {
    setSaving(true);
    setWarningMsg(null);
    try {
      const res = await fetch("/api/crm/therapy-slots/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branchId: selectedBranchId || null,
          startTime,
          closingTime,
          slotDurationMinutes,
          stationCount,
          stationLabelsJson: stationLabels.slice(0, stationCount),
          activeDaysJson: activeDays,
          force,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && data?.code === "STATION_SHRINK_WARNING") {
        setWarningMsg(data.error);
        return;
      }
      if (!res.ok || !data?.success) {
        toast.error(data?.error || "Could not save settings.");
        return;
      }
      toast.success("Therapy slot settings saved!");
      if (data.config?.source) setConfigSource(data.config.source);
    } catch {
      toast.error("Failed to save therapy slot settings.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/settings"
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 mb-1"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Settings
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900">Therapy Slots &amp; Stations</h1>
            <span
              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                configSource === "BRANCH"
                  ? "border-blue-200 bg-blue-50 text-blue-700"
                  : configSource === "ORG_DEFAULT"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-slate-200 bg-slate-100 text-slate-600"
              }`}
            >
              {configSource === "BRANCH"
                ? "Branch Override"
                : configSource === "ORG_DEFAULT"
                ? "Org Default"
                : "System Default"}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Set daily operating hours, slot duration (45–60 min), and parallel stations (S1–S6+) per centre.
          </p>
        </div>

        <Link
          href="/appointments"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-[#2563EB] hover:bg-blue-100"
        >
          <LayoutGrid className="h-3.5 w-3.5" />
          Open Therapy Grid
        </Link>
      </div>

      {/* 2-Column Layout: Config Forms | Live Mini Grid Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-7 space-y-4">
          {/* Card 1: Branch Scope & Stations */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs space-y-4">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800 uppercase tracking-wider">
              <Building2 className="h-3.5 w-3.5 text-[#2563EB]" />
              Scope &amp; Parallel Capacity
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Apply To Branch
                </label>
                <select
                  value={selectedBranchId}
                  onChange={(e) => setSelectedBranchId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900"
                >
                  <option value="">Organization Default (All Branches)</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Parallel Stations (S1–S{stationCount})
                </label>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-9 w-9"
                    onClick={() => setStationCount((c) => Math.max(1, c - 1))}
                  >
                    <Minus className="h-4 w-4" />
                  </Button>
                  <div className="flex-1 rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-center font-mono text-sm font-bold text-slate-900">
                    {stationCount}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-9 w-9"
                    onClick={() => setStationCount((c) => Math.min(24, c + 1))}
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>
          </div>

          {/* Card 2: Operating Window & Duration */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs space-y-4">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800 uppercase tracking-wider">
              <Clock className="h-3.5 w-3.5 text-[#2563EB]" />
              Daily Window &amp; Slot Duration
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Starting Time
                </label>
                <Input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Closing / Last Slot Time
                </label>
                <Input
                  type="time"
                  value={closingTime}
                  onChange={(e) => setClosingTime(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                Slot Duration
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {[30, 45, 50, 60, 75, 90].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setSlotDurationMinutes(d)}
                    className={`h-8 rounded-lg border px-3 text-xs font-semibold transition-colors cursor-pointer ${
                      slotDurationMinutes === d
                        ? "border-[#2563EB] bg-blue-50 text-[#2563EB]"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {d} min
                  </button>
                ))}
                <Input
                  type="number"
                  min={30}
                  max={120}
                  value={slotDurationMinutes}
                  onChange={(e) =>
                    setSlotDurationMinutes(Math.max(30, Math.min(120, Number(e.target.value) || 45)))
                  }
                  className="h-8 w-20 text-xs text-center"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                Active Days
              </label>
              <div className="flex flex-wrap gap-1.5">
                {DAY_LABELS.map((label, idx) => {
                  const on = activeDays.includes(idx);
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() =>
                        setActiveDays((prev) => {
                          if (prev.includes(idx) && prev.length === 1) {
                            toast.error("Keep at least one active day selected.");
                            return prev;
                          }
                          return prev.includes(idx)
                            ? prev.filter((d) => d !== idx)
                            : [...prev, idx].sort();
                        })
                      }
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        on
                          ? "border-[#2563EB] bg-blue-50 text-[#2563EB]"
                          : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Card 3: Station Labels */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
            <div className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              Station Names (Optional)
            </div>
            <p className="text-[11px] text-slate-500">
              Leave blank to use default labels (S1, S2, ..., S{stationCount}).
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {Array.from({ length: stationCount }).map((_, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <span className="w-6 shrink-0 font-mono text-[10px] font-bold text-slate-400">
                    S{idx + 1}
                  </span>
                  <Input
                    value={stationLabels[idx] || ""}
                    onChange={(e) => {
                      const next = [...stationLabels];
                      next[idx] = e.target.value;
                      setStationLabels(next);
                    }}
                    placeholder={`Station ${idx + 1}`}
                    className="h-8 text-xs"
                  />
                </div>
              ))}
            </div>
          </div>

          {warningMsg && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 space-y-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                <span>{warningMsg}</span>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => void handleSave(true)}
                className="bg-amber-600 hover:bg-amber-700 text-white text-xs h-8"
              >
                Confirm &amp; Save Anyway
              </Button>
            </div>
          )}

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={loading || saving}
              onClick={() => void handleSave(false)}
              className="bg-[#2563EB] hover:bg-blue-700 text-white gap-1.5 px-5"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save Therapy Settings
            </Button>
          </div>
        </div>

        {/* Right Sticky Column: Live Mini Grid Preview */}
        <div className="lg:col-span-5 lg:sticky lg:top-16 space-y-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold text-slate-900">Live Schedule Preview</div>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                <CheckCircle2 className="h-2.5 w-2.5" />
                {dailyCapacity} slots / day
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg border border-slate-200 bg-slate-50 py-2">
                <div className="font-mono text-sm font-bold text-slate-900">
                  {previewSlots.length}
                </div>
                <div className="text-[10px] text-slate-500">Time Rows</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 py-2">
                <div className="font-mono text-sm font-bold text-[#2563EB]">{stationCount}</div>
                <div className="text-[10px] text-slate-500">Stations</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 py-2">
                <div className="font-mono text-sm font-bold text-emerald-700">
                  {slotDurationMinutes}m
                </div>
                <div className="text-[10px] text-slate-500">Interval</div>
              </div>
            </div>

            <div className="max-h-[340px] overflow-y-auto rounded-lg border border-slate-200">
              <table className="w-full table-fixed border-collapse text-[10px]">
                <thead className="sticky top-0 bg-slate-100 text-slate-600">
                  <tr>
                    <th className="w-[74px] border-b border-r border-slate-200 px-2 py-1 text-left font-bold">
                      TIME
                    </th>
                    {Array.from({ length: Math.min(stationCount, 6) }).map((_, i) => (
                      <th
                        key={i}
                        className="border-b border-r border-slate-200 px-1 py-1 text-center font-bold truncate"
                      >
                        {stationLabels[i]?.trim() || `S${i + 1}`}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {previewSlots.map((s) => (
                    <tr key={s.startTime}>
                      <td className="border-b border-r border-slate-100 bg-slate-50 px-2 py-1.5 font-mono font-semibold text-slate-700">
                        {formatTime12h(s.startTime).replace(" ", "")}
                      </td>
                      {Array.from({ length: Math.min(stationCount, 6) }).map((_, i) => (
                        <td
                          key={i}
                          className="border-b border-r border-slate-100 px-1 py-1.5 text-center text-slate-300"
                        >
                          ·
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {stationCount > 6 && (
              <p className="text-[10px] text-slate-500 text-center">
                Preview shows S1–S6; all {stationCount} stations render in the live Therapy Grid.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
