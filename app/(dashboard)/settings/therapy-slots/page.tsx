"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Save, Loader2, Clock, Plus, Minus, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { generateTherapyTimeSlots } from "@/lib/validations/therapy-slots";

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
  const [configSource, setConfigSource] = React.useState<"BRANCH" | "ORG_DEFAULT" | "SYSTEM_DEFAULT">("SYSTEM_DEFAULT");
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
        setStationLabels(Array.isArray(data.config.stationLabelsJson) ? data.config.stationLabelsJson : []);
        setActiveDays(Array.isArray(data.config.activeDaysJson) ? data.config.activeDaysJson : [0, 1, 2, 3, 4, 5, 6]);
        if (data.config.source) setConfigSource(data.config.source);
      }
    } catch {
      toast.error("Failed to load therapy slot settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const t = window.setTimeout(() => {
      void loadConfig(selectedBranchId);
    }, 0);
    return () => window.clearTimeout(t);
  }, [selectedBranchId, loadConfig]);

  const previewSlots = React.useMemo(
    () => generateTherapyTimeSlots(startTime, closingTime, slotDurationMinutes),
    [startTime, closingTime, slotDurationMinutes]
  );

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
    } catch {
      toast.error("Failed to save therapy slot settings.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/settings"
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 mb-1"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Settings
          </Link>
          <div className="flex flex-wrap items-center gap-2 mt-0.5">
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
          <p className="text-xs text-slate-500">
            Configure daily therapy window, slot duration (45–60m), and parallel stations (S1–S6+) per branch.
          </p>
        </div>
        <Link
          href="/appointments"
          className="inline-flex h-9 items-center rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-[#2563EB] hover:bg-blue-100"
        >
          View Therapy Grid
        </Link>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="text-xs font-semibold text-slate-700 block mb-1">Scope / Branch</label>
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
                {stationCount} stations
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

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="text-xs font-semibold text-slate-700 block mb-1">Starting Time</label>
            <Input
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="h-9 text-xs"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-700 block mb-1">Closing / Last Slot Time</label>
            <Input
              type="time"
              value={closingTime}
              onChange={(e) => setClosingTime(e.target.value)}
              className="h-9 text-xs"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-700 block mb-1">Slot Duration (Minutes)</label>
            <div className="flex items-center gap-1.5">
              {[45, 50, 60].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setSlotDurationMinutes(d)}
                  className={`h-9 flex-1 rounded-lg border text-xs font-semibold cursor-pointer ${
                    slotDurationMinutes === d
                      ? "border-[#2563EB] bg-blue-50 text-[#2563EB]"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {d}m
                </button>
              ))}
              <Input
                type="number"
                min={30}
                max={120}
                value={slotDurationMinutes}
                onChange={(e) => setSlotDurationMinutes(Math.max(30, Math.min(120, Number(e.target.value) || 45)))}
                className="h-9 w-16 text-xs text-center"
              />
            </div>
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold text-slate-700 block mb-1.5">Active Days</label>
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
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                    on
                      ? "border-[#2563EB] bg-blue-50 text-[#2563EB]"
                      : "border-slate-200 bg-white text-slate-500"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold text-slate-700 block mb-1.5">
            Optional Station Labels (leave blank for S1, S2...)
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
            {Array.from({ length: stationCount }).map((_, idx) => (
              <Input
                key={idx}
                value={stationLabels[idx] || ""}
                onChange={(e) => {
                  const next = [...stationLabels];
                  next[idx] = e.target.value;
                  setStationLabels(next);
                }}
                placeholder={`S${idx + 1}`}
                className="h-8 text-xs"
              />
            ))}
          </div>
        </div>

        {/* Live Slot Preview */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-[#2563EB]" />
              Live Preview ({previewSlots.length} slots × {stationCount} stations ={" "}
              {previewSlots.length * stationCount} daily bookings)
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {previewSlots.map((s) => (
              <span
                key={s.startTime}
                className="rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-[10.5px] text-slate-700"
              >
                {s.label}
              </span>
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
            className="bg-[#2563EB] hover:bg-blue-700 text-white gap-1.5"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Save Therapy Slot Settings
          </Button>
        </div>
      </div>
    </div>
  );
}
