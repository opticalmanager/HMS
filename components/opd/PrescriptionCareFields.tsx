"use client";

import * as React from "react";
import { Activity, Plus, Sparkles, Trash2, X } from "lucide-react";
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

/** Marks a value that nobody has stated yet. */
export const MISSING_RX_FIELD = "border-amber-400 bg-amber-50";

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

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs space-y-2 text-xs">
      <h3 className="flex items-center gap-1.5 font-semibold text-slate-700">
        <Activity className="h-3.5 w-3.5 text-blue-600" />
        Symptoms ({symptoms.length})
      </h3>
      {!locked && (
        <div className="flex gap-2">
          <Input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || !typed.trim()) return;
              // Enter adds the symptom here instead of moving to the next field.
              e.preventDefault();
              e.stopPropagation();
              add();
            }}
            placeholder="Type a symptom and press Enter"
            aria-label="Symptom"
            className="h-8 text-xs"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={add}
            disabled={!typed.trim()}
            className="h-8 gap-1 px-3 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </Button>
        </div>
      )}
      {symptoms.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {symptoms.map((symptom) => (
            <li
              key={symptom}
              className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 font-medium text-blue-800"
            >
              {symptom}
              {!locked && (
                <button
                  type="button"
                  aria-label={`Remove symptom ${symptom}`}
                  onClick={() => onChange({ symptoms: symptoms.filter((s) => s !== symptom) })}
                  className="cursor-pointer p-0.5 text-blue-500 hover:text-rose-600"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const THERAPY_FIELDS = [
  { key: "frequency", label: "Frequency", placeholder: "e.g. 2 hours a day" },
  { key: "duration", label: "Duration", placeholder: "e.g. 4 weeks" },
  { key: "instructions", label: "Instructions", placeholder: "Instructions" },
] as const;

export function PrescriptionTherapies({ care, onChange, locked }: CareProps) {
  const [name, setName] = React.useState("");
  const { therapies } = care;

  const add = () => {
    const therapyName = name.trim();
    if (!therapyName) return;
    onChange({
      therapies: [
        ...therapies,
        { id: crypto.randomUUID(), therapyName, frequency: "", duration: "", instructions: "" },
      ],
    });
    setName("");
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs space-y-2 text-xs">
      <h3 className="flex items-center gap-1.5 font-semibold text-slate-700">
        <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
        Therapies, exercises &amp; procedures ({therapies.length})
      </h3>
      {therapies.map((therapy) => (
        <div
          key={therapy.id}
          className="flex flex-wrap items-center gap-2 border-b border-slate-100 pb-2"
        >
          <span className="min-w-32 flex-1 font-semibold text-slate-900">{therapy.therapyName}</span>
          {THERAPY_FIELDS.map(({ key, label, placeholder }) => (
            <Input
              key={key}
              disabled={locked}
              value={therapy[key]}
              onChange={(e) =>
                onChange({
                  therapies: therapies.map((t) =>
                    t.id === therapy.id ? { ...t, [key]: e.target.value } : t
                  ),
                })
              }
              placeholder={placeholder}
              aria-label={`${label} for ${therapy.therapyName}`}
              className={cn(
                "h-8 min-w-28 flex-1 text-xs",
                key !== "instructions" && !therapy[key].trim() && MISSING_RX_FIELD
              )}
            />
          ))}
          {!locked && (
            <button
              type="button"
              aria-label={`Remove therapy ${therapy.therapyName}`}
              onClick={() => onChange({ therapies: therapies.filter((t) => t.id !== therapy.id) })}
              className="cursor-pointer p-2 text-slate-400 hover:text-rose-600"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      ))}
      {!locked && (
        <div className="flex gap-2">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || !name.trim()) return;
              e.preventDefault();
              e.stopPropagation();
              add();
            }}
            placeholder="e.g. Vision therapy, patching"
            aria-label="Therapy or exercise"
            className="h-8 text-xs"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={add}
            disabled={!name.trim()}
            className="h-8 gap-1 px-3 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </Button>
        </div>
      )}
    </div>
  );
}

export function PrescriptionAdvice({ care, onChange, locked }: CareProps) {
  const ids = { advice: React.useId(), followUp: React.useId() };
  return (
    <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-xs shadow-xs @2xl:grid-cols-2">
      <div>
        <label htmlFor={ids.advice} className="mb-1 block font-semibold text-slate-700">
          Clinical Advice
        </label>
        <Input
          id={ids.advice}
          disabled={locked}
          value={care.clinicalAdvice}
          onChange={(e) => onChange({ clinicalAdvice: e.target.value })}
          placeholder="e.g. Limit screen time, wear glasses full time"
          className="h-9 text-xs"
        />
      </div>
      <div>
        <label htmlFor={ids.followUp} className="mb-1 block font-semibold text-slate-700">
          Follow-up Instructions
        </label>
        <Input
          id={ids.followUp}
          disabled={locked}
          value={care.followUpInstructions}
          onChange={(e) => onChange({ followUpInstructions: e.target.value })}
          placeholder="e.g. Come earlier if there is pain or redness"
          className="h-9 text-xs"
        />
      </div>
    </div>
  );
}
