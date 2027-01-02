"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Activity, Check, FlaskConical, Plus, Sparkles, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { COMPLAINT_SUGGESTIONS, INVESTIGATION_SUGGESTIONS } from "@/lib/opd/workup-options";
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

export const COMMON_THERAPIES = [
  "Vision Therapy",
  "Occlusion Patching",
  "Pencil Push-ups",
  "Brock String",
  "Vectogram",
  "Hot Compress",
  "Lid Hygiene",
  "Low Vision Aid",
  "Dry Eye Therapy",
] as const;

export const EYE_PRIORITY_OPTIONS = ["OU", "OD", "OS", "Routine", "Urgent"] as const;

export const TEST_TIMING_SUGGESTIONS = [
  "Today",
  "STAT / Urgent",
  "Before next visit",
  "Fasting",
  "After dilation",
  "Within 1 week",
] as const;

export const SYMPTOM_SUGGESTIONS = [
  ...COMPLAINT_SUGGESTIONS,
  "Eye strain",
  "Blurred near vision",
  "Photophobia",
  "Floaters",
  "Glare / Halos",
] as const;

export const THERAPY_FREQUENCY_SUGGESTIONS = [
  "2 hrs/day",
  "1 hr/day",
  "30 mins/day",
  "20 mins BD",
  "Twice daily",
  "Once daily",
  "Weekly",
] as const;

export const THERAPY_DURATION_SUGGESTIONS = [
  "1 week",
  "2 weeks",
  "4 weeks",
  "6 weeks",
  "8 weeks",
  "3 months",
] as const;

export const CLINICAL_ADVICE_SUGGESTIONS = [
  "Wear prescribed glasses full time",
  "Limit screen time (20-20-20 rule)",
  "Avoid rubbing eyes",
  "Warm compress & lid hygiene daily",
  "Use protective sunglasses outdoors",
  "Use lubricating drops as advised",
] as const;

export const FOLLOWUP_INSTRUCTION_SUGGESTIONS = [
  "Return with test reports",
  "Review earlier if pain, redness, or sudden drop in vision",
  "Continue current therapy until review",
  "Bring previous spectacles on next visit",
] as const;

interface RxSuggestionInputProps {
  id?: string;
  value: string;
  onChange: (val: string) => void;
  onSelectSuggestion?: (val: string) => void;
  suggestions: readonly string[];
  disabledSuggestions?: readonly string[];
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
  popoverTitle?: string;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onFocus?: (e: React.FocusEvent<HTMLInputElement>) => void;
}

/** Input with a compact floating suggestion popover shown when clicked/focused or typed into. */
export function RxSuggestionInput({
  id,
  value,
  onChange,
  onSelectSuggestion,
  suggestions,
  disabledSuggestions = [],
  placeholder,
  ariaLabel,
  disabled,
  className,
  popoverTitle,
  onKeyDown,
  onFocus,
}: RxSuggestionInputProps) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [open, setOpen] = React.useState(false);
  const [activeIdx, setActiveIdx] = React.useState(-1);
  const [rect, setRect] = React.useState<{
    left: number;
    top: number;
    width: number;
    openUp: boolean;
  } | null>(null);

  const disabledSet = React.useMemo(
    () => new Set(disabledSuggestions.map((s) => s.toLowerCase())),
    [disabledSuggestions]
  );

  const filtered = React.useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return [...suggestions];
    const matches = suggestions.filter((item) => item.toLowerCase().includes(q));
    return matches.length > 0 ? matches : [...suggestions];
  }, [suggestions, value]);

  const updatePos = React.useCallback(() => {
    const el = inputRef.current;
    if (!el || typeof window === "undefined") return;
    const r = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - r.bottom;
    const openUp = spaceBelow < 210 && r.top > 210;
    const width = Math.min(Math.max(r.width, 230), 340);
    const clampedLeft = Math.min(
      Math.max(8, r.left),
      Math.max(8, window.innerWidth - width - 12)
    );
    setRect({
      left: clampedLeft,
      top: openUp ? r.top - 4 : r.bottom + 4,
      width,
      openUp,
    });
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const onMove = () => updatePos();
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [open, updatePos]);

  const choose = (choice: string) => {
    if (onSelectSuggestion) {
      onSelectSuggestion(choice);
    } else {
      onChange(choice);
    }
    setOpen(false);
    setActiveIdx(-1);
  };

  return (
    <>
      <Input
        ref={inputRef}
        id={id}
        disabled={disabled}
        value={value}
        autoComplete="off"
        placeholder={placeholder}
        aria-label={ariaLabel}
        onFocus={(e) => {
          onFocus?.(e);
          if (disabled || suggestions.length === 0) return;
          updatePos();
          setOpen(true);
          setActiveIdx(-1);
        }}
        onClick={() => {
          if (disabled || suggestions.length === 0) return;
          updatePos();
          setOpen(true);
        }}
        onBlur={() => {
          window.setTimeout(() => {
            setOpen(false);
            setActiveIdx(-1);
          }, 150);
        }}
        onChange={(e) => {
          onChange(e.target.value);
          if (!disabled && suggestions.length > 0) {
            updatePos();
            setOpen(true);
            setActiveIdx(-1);
          }
        }}
        onKeyDown={(e) => {
          if (open && filtered.length > 0) {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActiveIdx((prev) => (prev < filtered.length - 1 ? prev + 1 : 0));
              return;
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              setActiveIdx((prev) => (prev > 0 ? prev - 1 : filtered.length - 1));
              return;
            }
            if (e.key === "Enter" && activeIdx >= 0 && filtered[activeIdx]) {
              e.preventDefault();
              e.stopPropagation();
              choose(filtered[activeIdx]);
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              setOpen(false);
              setActiveIdx(-1);
              return;
            }
            if (e.key === "Tab") {
              setOpen(false);
              setActiveIdx(-1);
            }
          }
          onKeyDown?.(e);
        }}
        className={className}
      />

      {open &&
        !disabled &&
        rect &&
        filtered.length > 0 &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="listbox"
            aria-label={popoverTitle || ariaLabel || "Suggestions"}
            style={{
              position: "fixed",
              left: rect.left,
              top: rect.top,
              width: rect.width,
              transform: rect.openUp ? "translateY(-100%)" : undefined,
            }}
            className="z-[90] max-h-52 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1.5 shadow-xl"
          >
            {popoverTitle && (
              <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {popoverTitle}
              </div>
            )}
            <div className="flex flex-wrap gap-1">
              {filtered.map((opt, idx) => {
                const alreadyAdded = disabledSet.has(opt.toLowerCase());
                const selected =
                  idx === activeIdx || value.trim().toLowerCase() === opt.toLowerCase();
                return (
                  <button
                    key={opt}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    disabled={alreadyAdded}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      if (!alreadyAdded) choose(opt);
                    }}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors",
                      alreadyAdded
                        ? "border-sky-200 bg-sky-50 text-sky-700 cursor-default"
                        : selected
                        ? "border-blue-500 bg-blue-50 text-blue-700 font-semibold cursor-pointer"
                        : "border-slate-200 bg-slate-50/70 text-slate-700 hover:border-blue-300 hover:bg-blue-50/60 cursor-pointer"
                    )}
                  >
                    {alreadyAdded && <Check className="h-3 w-3 shrink-0" />}
                    <span>{opt}</span>
                  </button>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

interface CareProps {
  care: RxCare;
  onChange: (change: Partial<RxCare>) => void;
  locked: boolean;
}

export function PrescriptionSymptoms({ care, onChange, locked }: CareProps) {
  const [typed, setTyped] = React.useState("");
  const { symptoms } = care;

  const add = (symptomRaw?: string) => {
    const symptom = (symptomRaw ?? typed).trim();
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
          <RxSuggestionInput
            value={typed}
            onChange={setTyped}
            onSelectSuggestion={(val) => add(val)}
            suggestions={SYMPTOM_SUGGESTIONS}
            disabledSuggestions={symptoms}
            popoverTitle="Common Symptoms"
            onKeyDown={(e) => {
              if (e.key !== "Enter" || !typed.trim()) return;
              e.preventDefault();
              e.stopPropagation();
              add();
            }}
            placeholder="Add symptom + Enter"
            ariaLabel="Symptom"
            className="h-7 w-48 rounded-md border-slate-300 text-[11px]"
          />
          {typed.trim() && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => add()}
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
    setName("");
    setTiming("");
    setNotes("");
  };

  const updateRow = (id: string, patch: Partial<RxCare["therapies"][number]>) => {
    onChange({
      therapies: care.therapies.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    });
  };

  const removeRow = (id: string) => {
    onChange({ therapies: care.therapies.filter((t) => t.id !== id) });
  };

  const addedTestNames = React.useMemo(() => tests.map((t) => t.therapyName), [tests]);

  return (
    <div className="rounded-xl border border-slate-300 bg-white overflow-hidden shadow-xs text-xs">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-sky-50/70 px-3 py-1.5">
        <h3 className="flex items-center gap-1.5 font-bold text-slate-900">
          <FlaskConical className="h-3.5 w-3.5 text-sky-600" />
          Tests &amp; Investigations
          {tests.length > 0 && (
            <span className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800">
              {tests.length}
            </span>
          )}
        </h3>
      </div>

      <div className="p-2.5 space-y-2">
        {!locked && (
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[minmax(0,1.4fr)_88px_100px_minmax(0,1.2fr)_auto]">
            <RxSuggestionInput
              value={name}
              onChange={setName}
              onSelectSuggestion={(val) => setName(val)}
              suggestions={INVESTIGATION_SUGGESTIONS}
              disabledSuggestions={addedTestNames}
              popoverTitle="Tests & Investigations"
              onKeyDown={(e) => {
                if (e.key !== "Enter" || !name.trim()) return;
                e.preventDefault();
                e.stopPropagation();
                addTest();
              }}
              placeholder="Click to choose or type test..."
              ariaLabel="Test name"
              className="h-8 border-slate-300 text-xs"
            />
            <RxSuggestionInput
              value={site}
              onChange={setSite}
              suggestions={EYE_PRIORITY_OPTIONS}
              popoverTitle="Eye / Priority"
              placeholder="OU / OD"
              ariaLabel="Eye or priority"
              className="h-8 border-slate-300 text-xs"
            />
            <RxSuggestionInput
              value={timing}
              onChange={setTiming}
              suggestions={TEST_TIMING_SUGGESTIONS}
              popoverTitle="Timing"
              placeholder="Timing"
              ariaLabel="Test timing"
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
        )}

        {tests.length > 0 && (
          <div className="space-y-1">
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
                <RxSuggestionInput
                  disabled={locked}
                  value={test.frequency}
                  onChange={(val) => updateRow(test.id, { frequency: val })}
                  suggestions={EYE_PRIORITY_OPTIONS}
                  popoverTitle="Eye / Priority"
                  placeholder="OU / Routine"
                  ariaLabel={`Eye or priority for ${test.therapyName}`}
                  className="h-7 border-slate-300 bg-white text-xs"
                />
                <RxSuggestionInput
                  disabled={locked}
                  value={test.duration}
                  onChange={(val) => updateRow(test.id, { duration: val })}
                  suggestions={TEST_TIMING_SUGGESTIONS}
                  popoverTitle="Timing"
                  placeholder="Today"
                  ariaLabel={`Timing for ${test.therapyName}`}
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
          frequency: frequency.trim(),
          duration: duration.trim(),
          instructions: instructions.trim(),
        },
      ],
    });
    setName("");
    setFrequency("");
    setDuration("");
    setInstructions("");
  };

  const updateRow = (id: string, patch: Partial<RxCare["therapies"][number]>) => {
    onChange({
      // An edited line is the doctor's own, so the OPD form no longer changes it.
      therapies: care.therapies.map((t) =>
        t.id === id ? { ...t, ...patch, fromOpd: undefined } : t
      ),
    });
  };

  const removeRow = (id: string) => {
    onChange({ therapies: care.therapies.filter((t) => t.id !== id) });
  };

  const addedTherapyNames = React.useMemo(
    () => therapyItems.map((t) => t.therapyName),
    [therapyItems]
  );

  return (
    <div className="rounded-xl border border-slate-300 bg-white overflow-hidden shadow-xs text-xs">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-indigo-50/70 px-3 py-1.5">
        <h3 className="flex items-center gap-1.5 font-bold text-slate-900">
          <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
          Therapies &amp; Exercises
          {therapyItems.length > 0 && (
            <span className="rounded-full bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">
              {therapyItems.length}
            </span>
          )}
        </h3>
      </div>

      <div className="p-2.5 space-y-2">
        {!locked && (
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[minmax(0,1.4fr)_116px_100px_minmax(0,1.2fr)_auto]">
            <RxSuggestionInput
              value={name}
              onChange={setName}
              onSelectSuggestion={(val) => setName(val)}
              suggestions={COMMON_THERAPIES}
              disabledSuggestions={addedTherapyNames}
              popoverTitle="Therapies & Exercises"
              onKeyDown={(e) => {
                if (e.key !== "Enter" || !name.trim()) return;
                e.preventDefault();
                e.stopPropagation();
                addTherapy();
              }}
              placeholder="Click to choose or type therapy / exercise..."
              ariaLabel="Therapy or exercise"
              className="h-8 border-slate-300 text-xs"
            />
            <RxSuggestionInput
              value={frequency}
              onChange={setFrequency}
              suggestions={THERAPY_FREQUENCY_SUGGESTIONS}
              popoverTitle="Frequency"
              placeholder="e.g. 2 hrs/day"
              ariaLabel="Therapy frequency"
              className="h-8 border-slate-300 text-xs"
            />
            <RxSuggestionInput
              value={duration}
              onChange={setDuration}
              suggestions={THERAPY_DURATION_SUGGESTIONS}
              popoverTitle="Duration"
              placeholder="e.g. 4 weeks"
              ariaLabel="Therapy duration"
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
        )}

        {therapyItems.length > 0 && (
          <div className="space-y-1">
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
                <RxSuggestionInput
                  disabled={locked}
                  value={therapy.frequency}
                  onChange={(val) => updateRow(therapy.id, { frequency: val })}
                  suggestions={THERAPY_FREQUENCY_SUGGESTIONS}
                  popoverTitle="Frequency"
                  placeholder="2 hrs/day"
                  ariaLabel={`Frequency for ${therapy.therapyName}`}
                  className="h-7 border-slate-300 bg-white text-xs"
                />
                <RxSuggestionInput
                  disabled={locked}
                  value={therapy.duration}
                  onChange={(val) => updateRow(therapy.id, { duration: val })}
                  suggestions={THERAPY_DURATION_SUGGESTIONS}
                  popoverTitle="Duration"
                  placeholder="4 weeks"
                  ariaLabel={`Duration for ${therapy.therapyName}`}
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
    <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-300 bg-white p-2.5 text-xs shadow-xs @2xl:grid-cols-2">
      <div>
        <label htmlFor={ids.advice} className="mb-1 block text-[11px] font-semibold text-slate-700">
          Clinical Advice
        </label>
        <RxSuggestionInput
          id={ids.advice}
          disabled={locked}
          value={care.clinicalAdvice}
          onChange={(val) => onChange({ clinicalAdvice: val })}
          suggestions={CLINICAL_ADVICE_SUGGESTIONS}
          popoverTitle="Clinical Advice"
          placeholder="Click for suggestions or type advice..."
          ariaLabel="Clinical Advice"
          className="h-8 border-slate-300 text-xs"
        />
      </div>
      <div>
        <label htmlFor={ids.followUp} className="mb-1 block text-[11px] font-semibold text-slate-700">
          Follow-up Instructions
        </label>
        <RxSuggestionInput
          id={ids.followUp}
          disabled={locked}
          value={care.followUpInstructions}
          onChange={(val) => onChange({ followUpInstructions: val })}
          suggestions={FOLLOWUP_INSTRUCTION_SUGGESTIONS}
          popoverTitle="Follow-up Instructions"
          placeholder="Click for suggestions or type follow-up..."
          ariaLabel="Follow-up Instructions"
          className="h-8 border-slate-300 text-xs"
        />
      </div>
    </div>
  );
}
