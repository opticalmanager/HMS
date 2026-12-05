"use client";

import * as React from "react";
import type { GeneralOpdData } from "@/lib/validations/opd-workup";
import {
  FormSection,
  FieldLabel,
  CompactInput,
  CompactSelect,
  CompactTextarea,
} from "./ClinicalFormPrimitives";
import { cn } from "@/lib/utils";

interface GeneralOpdFormProps {
  data: GeneralOpdData;
  onChange: (next: GeneralOpdData) => void;
  readOnly?: boolean;
}

const HISTORY_CHIPS = [
  "No prior ocular surgery",
  "Spectacle wearer",
  "Contact lens wearer",
  "Family history of glaucoma",
  "Hypertensive",
  "Diabetic",
  "No known drug allergies",
];

export function GeneralOpdForm({ data, onChange, readOnly }: GeneralOpdFormProps) {
  const toggleTag = (tag: string) => {
    if (readOnly) return;
    const exists = data.clinicalHistoryTags.includes(tag);
    onChange({
      ...data,
      clinicalHistoryTags: exists
        ? data.clinicalHistoryTags.filter((t) => t !== tag)
        : [...data.clinicalHistoryTags, tag],
    });
  };

  return (
    <div className="space-y-3.5">
      <FormSection
        title="General OPD Consultation"
        subtitle="Presenting complaint, ocular examination, diagnosis & follow-up plan"
      >
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="md:col-span-3">
            <FieldLabel>Chief Complaint</FieldLabel>
            <CompactInput
              value={data.chiefComplaint}
              onChange={(v) => onChange({ ...data, chiefComplaint: v })}
              placeholder="Primary symptoms, laterality, severity..."
              disabled={readOnly}
            />
          </div>
          <div>
            <FieldLabel>Duration</FieldLabel>
            <div className="grid grid-cols-2 gap-1.5">
              <CompactInput
                value={data.durationValue}
                onChange={(v) => onChange({ ...data, durationValue: v })}
                placeholder="0"
                disabled={readOnly}
              />
              <CompactSelect
                value={data.durationUnit}
                onChange={(v) =>
                  onChange({
                    ...data,
                    durationUnit: (v || "days") as "days" | "weeks" | "months",
                  })
                }
                options={["days", "weeks", "months"]}
                disabled={readOnly}
              />
            </div>
          </div>
        </div>

        <div>
          <FieldLabel>Clinical History & Risk Factors</FieldLabel>
          <div className="flex flex-wrap gap-1.5">
            {HISTORY_CHIPS.map((tag) => {
              const active = data.clinicalHistoryTags.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  disabled={readOnly}
                  onClick={() => toggleTag(tag)}
                  className={cn(
                    "px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer",
                    active
                      ? "bg-blue-50 text-blue-700 border-blue-200 font-semibold"
                      : "bg-slate-50 text-slate-600 border-slate-300/80 hover:bg-slate-100"
                  )}
                >
                  {active ? "✓ " : "+ "}
                  {tag}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <FieldLabel>Ocular / Slit-Lamp Examination</FieldLabel>
            <CompactTextarea
              value={data.ocularExamination}
              onChange={(v) => onChange({ ...data, ocularExamination: v })}
              placeholder="Anterior segment, cornea, pupil, fundus findings..."
              disabled={readOnly}
              rows={3}
            />
          </div>
          <div>
            <FieldLabel>Diagnosis Summary</FieldLabel>
            <CompactTextarea
              value={data.diagnosisSummary}
              onChange={(v) => onChange({ ...data, diagnosisSummary: v })}
              placeholder="Provisional or final diagnosis..."
              disabled={readOnly}
              rows={3}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="md:col-span-2">
            <FieldLabel>Advice & Clinical Instructions</FieldLabel>
            <CompactTextarea
              value={data.advice}
              onChange={(v) => onChange({ ...data, advice: v })}
              placeholder="Treatment advice, precautions, red-flag guidance..."
              disabled={readOnly}
              rows={2}
            />
          </div>
          <div>
            <FieldLabel>Follow-Up Date</FieldLabel>
            <CompactInput
              type="date"
              value={data.followUpDate}
              onChange={(v) => onChange({ ...data, followUpDate: v })}
              disabled={readOnly}
            />
          </div>
        </div>
      </FormSection>
    </div>
  );
}
