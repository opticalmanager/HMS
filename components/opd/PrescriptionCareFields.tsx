"use client";

import * as React from "react";
import { Activity, FlaskConical, Plus, Sparkles, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { RxDraftContent } from "@/lib/validations/rx-draft";
import { cn } from "@/lib/utils";

export type RxCare = Pick<
  RxDraftContent,
  "symptoms" | "therapies" | "clinicalAdvice" | "followUpInstructions"
>;

export const EMPTY_RX_CARE: RxCare = {
  symptoms: [],
  therapies: [],
  clinicalAdvice: "",
  followUpInstructions: "",
};

/** Marks a value that nobody has stated yet (used for medicine rows). */
export const MISSING_RX_FIELD = "border-amber-400 bg-amber-50";

/** Splits the shared `therapies` array into diagnostic Tests and Therapies/Exercises. */
export function splitCareItems(therapies: RxCare["therapies"]) {
  const tests = therapies.filter((item) => item.itemType === "test");
  const therapyItems = therapies.filter((item) => item.itemType !== "test");
  return { tests, therapyItems };
}

/** Formats a test row into a concise printable line (e.g. "OCT Macula (OU) — Today"). */
export function formatTestLine(item: RxCare["therapies"][number]): string {
  const meta = [item.frequency, item.duration].filter(Boolean).join(", ");
  const head = meta ? `${item.therapyName} (${meta})` : item.therapyName;
  return item.instructions?.trim() ? `${head}: ${item.instructions.trim()}` : head;
}

const COMMON_TESTS = [
  "OCT Macula",
  "Visual Field / Perimetry",
  "Corneal Topography",
  "IOP / Tonometry",
  "Fundus Photo",
  "A-Scan / Biometry",
  "B-Scan",
  "Schirmer's Test",
  "Color Vision",
  "CBC",
  "FBS / PPBS",
  "HbA1c",
];

const COMMON_THERAPIES = [
  "Vision Therapy",
  "Occlusion Patching",
  "Pencil Push-ups",
  "Brock String",
  "Vectogram",
  "Hot Compress",
  "Lid Hygiene",
  "Low Vision Aid",
  "Dry Eye Therapy",
];

const EYE_PRIORITY_OPTIONS = ["OU", "OD", "OS", "Routine", "Urgent"];

interface CareProps {
  care: RxCare;
  onChange: (change: Partial<RxCare>) => void;
  locked: boolean;
}

export function PrescriptionSymptoms({ care, onChange, locked }: CareProps) {
  const [typed, setTyped] = React.useState("");
  const { symptoms } = care;

  const add = () => {
    const symptom = typed.trim();
    if (symptom && !symptoms.some((s) => s.toLowerCase() === symptom.toLowerCase())) {
      onChange({ symptoms: [...symptoms, symptom] });
    }
    setTyped("");
  };

  if (locked && symptoms.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2 text-xs">
      <span className="inline-flex items-center gap-1 pr-1 text-[11px] font-semibold text-slate-600">
        <Activity className="h-3 w-3 text-blue-600" />
        Symptoms
      </span>
      {symptoms.map((symptom) => (
        <span
          key={symptom}
          className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-800"
        >
          {symptom}
          {!locked && (
            <button
              type="button"
              aria-label={`Remove symptom ${symptom}`}
              onClick={() => onChange({ symptoms: symptoms.filter((s) => s !== symptom) })}
              className="cursor-pointer text-blue-500 hover:text-rose-600"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </span>
      ))}
      {!locked && (
        <div className="flex items-center gap-1">
          <Input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || !typed.trim()) return;
              e.preventDefault();
              e.stopPropagation();
              add();
            }}
            placeholder="Add symptom + Enter"
            aria-label="Symptom"
            className="h-7 w-44 rounded-md border-slate-300 text-[11px]"
          />
          {typed.trim() && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={add}
              className="h-7 px-2 text-[11px]"
            >
              <Plus className="h-3 w-3" />
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** Primary Section #1: Diagnostic Tests & Investigations */
export function PrescriptionTests({ care, onChange, locked }: CareProps) {
  const [name, setName] = React.useState("");
  const [site, setSite] = React.useState("OU");
  const [timing, setTiming] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const { tests } = splitCareItems(care.therapies);
  const siteListId = React.useId();

  const addTest = (testNameRaw?: string) => {
    const testName = (testNameRaw ?? name).trim();
    if (!testName) return;
    const exists = tests.some((t) => t.therapyName.toLowerCase() === testName.toLowerCase());
    if (exists && testNameRaw) return;
    onChange({
      therapies: [
        ...care.therapies,
        {
          id: crypto.randomUUID(),
          itemType: "test",
          therapyName: testName,
          frequency: site.trim(),
          duration: timing.trim(),
          instructions: notes.trim(),
        },
      ],
    });
    if (!testNameRaw) {
      setName("");
      setTiming("");
      setNotes("");
    }
  };

  const updateRow = (id: string, patch: Partial<RxCare["therapies"][number]>) => {
    onChange({
      therapies: care.therapies.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    });
  };

  const removeRow = (id: string) => {
    onChange({ therapies: care.therapies.filter((t) => t.id !== id) });
  };

  return (
    <div className="rounded-xl border border-slate-300 bg-white overflow-hidden shadow-xs text-xs">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-sky-50/70 px-3 py-2">
        <h3 className="flex items-center gap-1.5 font-bold text-slate-900">
          <FlaskConical className="h-3.5 w-3.5 text-sky-600" />
          Tests &amp; Investigations
          <span className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800">
            {tests.length}
          </span>
        </h3>
        <span className="hidden text-[10px] font-medium text-slate-500 sm:inline">
          Click a quick test or type your own
        </span>
      </div>

      <div className="p-2.5 space-y-2.5">
        {!locked && (
          <>
            <div className="flex flex-wrap gap-1">
              {COMMON_TESTS.map((preset) => {
                const added = tests.some(
                  (t) => t.therapyName.toLowerCase() === preset.toLowerCase()
                );
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => (added ? undefined : addTest(preset))}
                    disabled={added}
                    className={cn(
                      "rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors",
                      added
                        ? "border-sky-300 bg-sky-100 text-sky-800 cursor-default"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:border-sky-400 hover:bg-sky-50 cursor-pointer"
                    )}
                  >
                    {added ? `✓ ${preset}` : `+ ${preset}`}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[minmax(0,1.4fr)_88px_100px_minmax(0,1.2fr)_auto]">
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" || !name.trim()) return;
                  e.preventDefault();
                  e.stopPropagation();
                  addTest();
                }}
                placeholder="Test / investigation name"
                aria-label="Test name"
                className="h-8 border-slate-300 text-xs"
              />
              <Input
                list={siteListId}
                value={site}
                onChange={(e) => setSite(e.target.value)}
                placeholder="OU / OD"
                aria-label="Eye or priority"
                className="h-8 border-slate-300 text-xs"
              />
              <Input
                value={timing}
                onChange={(e) => setTiming(e.target.value)}
                placeholder="Timing"
                aria-label="Test timing"
                className="h-8 border-slate-300 text-xs"
              />
              <Input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" || !name.trim()) return;
                  e.preventDefault();
                  e.stopPropagation();
                  addTest();
                }}
                placeholder="Clinical note / preparation"
                aria-label="Test notes"
                className="h-8 border-slate-300 text-xs"
              />
              <Button
                type="button"
                size="sm"
                onClick={() => addTest()}
                disabled={!name.trim()}
                className="h-8 gap-1 bg-sky-600 px-3 text-xs text-white hover:bg-sky-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </Button>
            </div>
            <datalist id={siteListId}>
              {EYE_PRIORITY_OPTIONS.map((opt) => (
                <option key={opt} value={opt} />
              ))}
            </datalist>
          </>
        )}

        {tests.length === 0 ? (
          <p className="py-2 text-center text-[11px] text-slate-400">
            No tests added yet.
          </p>
        ) : (
          <div className="space-y-1.5">
            <div className="hidden grid-cols-[minmax(0,1.4fr)_88px_100px_minmax(0,1.2fr)_32px] gap-1.5 px-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500 sm:grid">
              <span>Test / Investigation</span>
              <span>Eye / Priority</span>
              <span>Timing</span>
              <span>Notes</span>
              <span />
            </div>
            {tests.map((test) => (
              <div
                key={test.id}
                className="grid grid-cols-1 gap-1.5 rounded-lg border border-slate-200 bg-slate-50/50 p-1.5 sm:grid-cols-[minmax(0,1.4fr)_88px_100px_minmax(0,1.2fr)_32px] sm:items-center"
              >
                <Input
                  disabled={locked}
                  value={test.therapyName}
                  onChange={(e) => updateRow(test.id, { therapyName: e.target.value })}
                  aria-label={`Test name for ${test.therapyName}`}
                  className="h-7 border-slate-300 bg-white text-xs font-semibold text-slate-900"
                />
                <Input
                  disabled={locked}
                  list={siteListId}
                  value={test.frequency}
                  onChange={(e) => updateRow(test.id, { frequency: e.target.value })}
                  placeholder="OU / Routine"
                  aria-label={`Eye or priority for ${test.therapyName}`}
                  className="h-7 border-slate-300 bg-white text-xs"
                />
                <Input
                  disabled={locked}
                  value={test.duration}
                  onChange={(e) => updateRow(test.id, { duration: e.target.value })}
                  placeholder="Today"
                  aria-label={`Timing for ${test.therapyName}`}
                  className="h-7 border-slate-300 bg-white text-xs"
                />
                <Input
                  disabled={locked}
                  value={test.instructions}
                  onChange={(e) => updateRow(test.id, { instructions: e.target.value })}
                  placeholder="Notes..."
                  aria-label={`Notes for ${test.therapyName}`}
                  className="h-7 border-slate-300 bg-white text-xs"
                />
                {!locked && (
                  <button
                    type="button"
                    aria-label={`Remove test ${test.therapyName}`}
                    onClick={() => removeRow(test.id)}
                    className="flex h-7 w-7 cursor-pointer items-center justify-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Primary Section #2: Therapies, Exercises & Procedures */
export function PrescriptionTherapies({ care, onChange, locked }: CareProps) {
  const [name, setName] = React.useState("");
  const [frequency, setFrequency] = React.useState("");
  const [duration, setDuration] = React.useState("");
  const [instructions, setInstructions] = React.useState("");
  const { therapyItems } = splitCareItems(care.therapies);

  const addTherapy = (therapyNameRaw?: string) => {
    const therapyName = (therapyNameRaw ?? name).trim();
    if (!therapyName) return;
    const exists = therapyItems.some(
      (t) => t.therapyName.toLowerCase() === therapyName.toLowerCase()
    );
    if (exists && therapyNameRaw) return;
    onChange({
      therapies: [
        ...care.therapies,
        {
          id: crypto.randomUUID(),
          itemType: "therapy",
          therapyName,
          frequency: therapyNameRaw ? "" : frequency.trim(),
          duration: therapyNameRaw ? "" : duration.trim(),
          instructions: therapyNameRaw ? "" : instructions.trim(),
        },
      ],
    });
    if (!therapyNameRaw) {
      setName("");
      setFrequency("");
      setDuration("");
      setInstructions("");
    }
  };

  const updateRow = (id: string, patch: Partial<RxCare["therapies"][number]>) => {
    onChange({
      therapies: care.therapies.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    });
  };

  const removeRow = (id: string) => {
    onChange({ therapies: care.therapies.filter((t) => t.id !== id) });
  };

  return (
    <div className="rounded-xl border border-slate-300 bg-white overflow-hidden shadow-xs text-xs">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-indigo-50/70 px-3 py-2">
        <h3 className="flex items-center gap-1.5 font-bold text-slate-900">
          <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
          Therapies &amp; Exercises
          <span className="rounded-full bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">
            {therapyItems.length}
          </span>
        </h3>
        <span className="hidden text-[10px] font-medium text-slate-500 sm:inline">
          Vision therapy, exercises, patching &amp; procedures
        </span>
      </div>

      <div className="p-2.5 space-y-2.5">
        {!locked && (
          <>
            <div className="flex flex-wrap gap-1">
              {COMMON_THERAPIES.map((preset) => {
                const added = therapyItems.some(
                  (t) => t.therapyName.toLowerCase() === preset.toLowerCase()
                );
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => (added ? undefined : addTherapy(preset))}
                    disabled={added}
                    className={cn(
                      "rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors",
                      added
                        ? "border-indigo-300 bg-indigo-100 text-indigo-800 cursor-default"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-400 hover:bg-indigo-50 cursor-pointer"
                    )}
                  >
                    {added ? `✓ ${preset}` : `+ ${preset}`}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[minmax(0,1.4fr)_116px_100px_minmax(0,1.2fr)_auto]">
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" || !name.trim()) return;
                  e.preventDefault();
                  e.stopPropagation();
                  addTherapy();
                }}
                placeholder="Therapy / exercise / procedure"
                aria-label="Therapy or exercise"
                className="h-8 border-slate-300 text-xs"
              />
              <Input
                value={frequency}
                onChange={(e) => setFrequency(e.target.value)}
                placeholder="e.g. 2 hrs/day"
                aria-label="Therapy frequency"
                className="h-8 border-slate-300 text-xs"
              />
              <Input
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                placeholder="e.g. 4 weeks"
                aria-label="Therapy duration"
                className="h-8 border-slate-300 text-xs"
              />
              <Input
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" || !name.trim()) return;
                  e.preventDefault();
                  e.stopPropagation();
                  addTherapy();
                }}
                placeholder="Instructions"
                aria-label="Therapy instructions"
                className="h-8 border-slate-300 text-xs"
              />
              <Button
                type="button"
                size="sm"
                onClick={() => addTherapy()}
                disabled={!name.trim()}
                className="h-8 gap-1 bg-indigo-600 px-3 text-xs text-white hover:bg-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </Button>
            </div>
          </>
        )}

        {therapyItems.length === 0 ? (
          <p className="py-2 text-center text-[11px] text-slate-400">
            No therapies added yet.
          </p>
        ) : (
          <div className="space-y-1.5">
            <div className="hidden grid-cols-[minmax(0,1.4fr)_116px_100px_minmax(0,1.2fr)_32px] gap-1.5 px-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500 sm:grid">
              <span>Therapy / Exercise</span>
              <span>Frequency</span>
              <span>Duration</span>
              <span>Instructions</span>
              <span />
            </div>
            {therapyItems.map((therapy) => (
              <div
                key={therapy.id}
                className="grid grid-cols-1 gap-1.5 rounded-lg border border-slate-200 bg-slate-50/50 p-1.5 sm:grid-cols-[minmax(0,1.4fr)_116px_100px_minmax(0,1.2fr)_32px] sm:items-center"
              >
                <Input
                  disabled={locked}
                  value={therapy.therapyName}
                  onChange={(e) => updateRow(therapy.id, { therapyName: e.target.value })}
                  aria-label={`Therapy name for ${therapy.therapyName}`}
                  className="h-7 border-slate-300 bg-white text-xs font-semibold text-slate-900"
                />
                <Input
                  disabled={locked}
                  value={therapy.frequency}
                  onChange={(e) => updateRow(therapy.id, { frequency: e.target.value })}
                  placeholder="2 hrs/day"
                  aria-label={`Frequency for ${therapy.therapyName}`}
                  className="h-7 border-slate-300 bg-white text-xs"
                />
                <Input
                  disabled={locked}
                  value={therapy.duration}
                  onChange={(e) => updateRow(therapy.id, { duration: e.target.value })}
                  placeholder="4 weeks"
                  aria-label={`Duration for ${therapy.therapyName}`}
                  className="h-7 border-slate-300 bg-white text-xs"
                />
                <Input
                  disabled={locked}
                  value={therapy.instructions}
                  onChange={(e) => updateRow(therapy.id, { instructions: e.target.value })}
                  placeholder="Instructions..."
                  aria-label={`Instructions for ${therapy.therapyName}`}
                  className="h-7 border-slate-300 bg-white text-xs"
                />
                {!locked && (
                  <button
                    type="button"
                    aria-label={`Remove therapy ${therapy.therapyName}`}
                    onClick={() => removeRow(therapy.id)}
                    className="flex h-7 w-7 cursor-pointer items-center justify-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function PrescriptionAdvice({ care, onChange, locked }: CareProps) {
  const ids = { advice: React.useId(), followUp: React.useId() };
  return (
    <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-slate-300 bg-white p-3 text-xs shadow-xs @2xl:grid-cols-2">
      <div>
        <label htmlFor={ids.advice} className="mb-1 block text-[11px] font-semibold text-slate-700">
          Clinical Advice
        </label>
        <Input
          id={ids.advice}
          disabled={locked}
          value={care.clinicalAdvice}
          onChange={(e) => onChange({ clinicalAdvice: e.target.value })}
          placeholder="e.g. Limit screen time, wear glasses full time"
          className="h-8 border-slate-300 text-xs"
        />
      </div>
      <div>
        <label htmlFor={ids.followUp} className="mb-1 block text-[11px] font-semibold text-slate-700">
          Follow-up Instructions
        </label>
        <Input
          id={ids.followUp}
          disabled={locked}
          value={care.followUpInstructions}
          onChange={(e) => onChange({ followUpInstructions: e.target.value })}
          placeholder="e.g. Return with test reports / earlier if pain or redness"
          className="h-8 border-slate-300 text-xs"
        />
      </div>
    </div>
  );
}
