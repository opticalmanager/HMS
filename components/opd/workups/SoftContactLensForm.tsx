"use client";

import * as React from "react";
import type { SoftContactLensData } from "@/lib/validations/opd-workup";
import {
  FormSection,
  FieldLabel,
  CompactInput,
  CompactSelect,
  CompactTextarea,
  SegmentedChoice,
  EyeColumnHeader,
  AddRowButton,
  RemoveRowButton,
  VA_OPTIONS,
  NEAR_VA_OPTIONS,
  SPH_SUGGESTIONS,
  CYL_SUGGESTIONS,
  AXIS_SUGGESTIONS,
  ADD_SUGGESTIONS,
} from "./ClinicalFormPrimitives";

interface SoftContactLensFormProps {
  data: SoftContactLensData;
  onChange: (next: SoftContactLensData) => void;
  readOnly?: boolean;
}

const TRIAL_RESULT_OPTIONS = ["Optimal", "Acceptable", "Tight", "Loose", "Rejected"];
const COVERAGE_OPTIONS = ["Full Limbal Coverage", "Adequate", "Incomplete"];
const DISPLACEMENT_OPTIONS = ["Centered", "Superior", "Inferior", "Nasal", "Temporal"];
const LAG_OPTIONS = ["Minimal (< 0.5 mm)", "Moderate (0.5 - 1.0 mm)", "Excessive (> 1.0 mm)"];
const IMPRESSION_OPTIONS = ["Optimal Fit", "Acceptable Fit", "Tight Fit", "Loose Fit"];

export function SoftContactLensForm({ data, onChange, readOnly }: SoftContactLensFormProps) {
  const addTrial = (eye: "insertedTrialsOd" | "insertedTrialsOs") => {
    onChange({
      ...data,
      [eye]: [
        ...data[eye],
        {
          id: `soft-${eye}-${Date.now()}`,
          baseCurveMm: "",
          sph: "",
          cyl: "",
          axis: "",
          diameterMm: "",
          remarks: "",
          result: "",
        },
      ],
    });
  };

  const removeTrial = (eye: "insertedTrialsOd" | "insertedTrialsOs", id: string) => {
    onChange({
      ...data,
      [eye]: data[eye].filter((r) => r.id !== id),
    });
  };

  return (
    <div className="space-y-3.5">
      {/* 1. Inserted Contact Lens Parameters OD & OS */}
      {(
        [
          { key: "insertedTrialsOd" as const, title: "Soft Contact Lens — Inserted Parameters OD" },
          { key: "insertedTrialsOs" as const, title: "Soft Contact Lens — Inserted Parameters OS" },
        ] as const
      ).map(({ key, title }) => (
        <FormSection
          key={key}
          title={title}
          action={
            <AddRowButton label="Add Trial" onClick={() => addTrial(key)} disabled={readOnly} />
          }
        >
          <div className="space-y-2">
            {data[key].map((trial, idx) => {
              const update = (field: string, val: string) => {
                const next = [...data[key]];
                next[idx] = { ...trial, [field]: val };
                onChange({ ...data, [key]: next });
              };
              return (
                <div
                  key={trial.id || idx}
                  className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 items-end rounded-lg border border-slate-300/80 bg-slate-50/40 p-2.5"
                >
                  <div><FieldLabel>Base Curve</FieldLabel><CompactInput value={trial.baseCurveMm} onChange={(v) => update("baseCurveMm", v)} unit="mm" disabled={readOnly} /></div>
                  <div><FieldLabel>Sph</FieldLabel><CompactInput value={trial.sph} onChange={(v) => update("sph", v)} disabled={readOnly} /></div>
                  <div><FieldLabel>Cyl</FieldLabel><CompactInput value={trial.cyl} onChange={(v) => update("cyl", v)} disabled={readOnly} /></div>
                  <div><FieldLabel>Axis</FieldLabel><CompactInput value={trial.axis} onChange={(v) => update("axis", v)} disabled={readOnly} /></div>
                  <div><FieldLabel>Diameter</FieldLabel><CompactInput value={trial.diameterMm} onChange={(v) => update("diameterMm", v)} unit="mm" disabled={readOnly} /></div>
                  <div><FieldLabel>Remarks</FieldLabel><CompactInput value={trial.remarks} onChange={(v) => update("remarks", v)} disabled={readOnly} /></div>
                  <div><FieldLabel>Result</FieldLabel><CompactSelect value={trial.result} onChange={(v) => update("result", v)} options={TRIAL_RESULT_OPTIONS} disabled={readOnly} /></div>
                  <div className="flex justify-end pb-1">
                    {data[key].length > 1 && (
                      <RemoveRowButton onClick={() => removeTrial(key, trial.id)} disabled={readOnly} />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </FormSection>
      ))}

      {/* 2. Fitting Assessment OD & OS */}
      <FormSection title="Fitting Assessment">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {(["fittingAssessmentOd", "fittingAssessmentOs"] as const).map((fitKey) => {
            const eye = fitKey === "fittingAssessmentOd" ? "OD" : "OS";
            const fit = data[fitKey];
            const updateFit = (field: string, val: string) =>
              onChange({ ...data, [fitKey]: { ...fit, [field]: val } });

            return (
              <div key={fitKey} className="rounded-lg border border-slate-300/80 p-3 space-y-2.5 bg-slate-50/30">
                <EyeColumnHeader eye={eye} />
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <FieldLabel>Coverage</FieldLabel>
                    <CompactSelect value={fit.coverage} onChange={(v) => updateFit("coverage", v)} options={COVERAGE_OPTIONS} disabled={readOnly} />
                  </div>
                  <div>
                    <FieldLabel>Displacement</FieldLabel>
                    <CompactSelect value={fit.displacement} onChange={(v) => updateFit("displacement", v)} options={DISPLACEMENT_OPTIONS} disabled={readOnly} />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>
                    <FieldLabel>Centration X</FieldLabel>
                    <CompactInput value={fit.centrationXMm} onChange={(v) => updateFit("centrationXMm", v)} unit="mm" disabled={readOnly} />
                  </div>
                  <div>
                    <FieldLabel>Centration Y</FieldLabel>
                    <CompactInput value={fit.centrationYMm} onChange={(v) => updateFit("centrationYMm", v)} unit="mm" disabled={readOnly} />
                  </div>
                  <div>
                    <FieldLabel>Movement</FieldLabel>
                    <CompactInput value={fit.movementAmountMm} onChange={(v) => updateFit("movementAmountMm", v)} unit="mm" disabled={readOnly} />
                  </div>
                  <div>
                    <FieldLabel>Tightness</FieldLabel>
                    <CompactInput value={fit.tightnessPercent} onChange={(v) => updateFit("tightnessPercent", v)} unit="%" disabled={readOnly} />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <FieldLabel>Lag</FieldLabel>
                    <CompactSelect value={fit.lagType} onChange={(v) => updateFit("lagType", v)} options={LAG_OPTIONS} disabled={readOnly} />
                  </div>
                  <div>
                    <FieldLabel>Lag Amount</FieldLabel>
                    <CompactInput value={fit.lagMm} onChange={(v) => updateFit("lagMm", v)} unit="mm" disabled={readOnly} />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
                  <div>
                    <FieldLabel>Fluting</FieldLabel>
                    <SegmentedChoice value={fit.fluting} onChange={(v) => updateFit("fluting", v)} options={["No", "Yes"]} disabled={readOnly} />
                  </div>
                  <div>
                    <FieldLabel>Rotation (° & R/L)</FieldLabel>
                    <div className="flex gap-1.5 items-center">
                      <CompactInput value={fit.rotationDeg} onChange={(v) => updateFit("rotationDeg", v)} unit="°" disabled={readOnly} />
                      <SegmentedChoice value={fit.rotationDirection} onChange={(v) => updateFit("rotationDirection", v)} options={["R", "L"]} disabled={readOnly} />
                    </div>
                  </div>
                  <div>
                    <FieldLabel>Impression</FieldLabel>
                    <CompactSelect value={fit.impression} onChange={(v) => updateFit("impression", v)} options={IMPRESSION_OPTIONS} disabled={readOnly} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </FormSection>

      {/* 3. Over-CL Refraction, Acceptance & Spherical Equivalence */}
      <FormSection title="Over Contact Lens Refraction, Acceptance & Spherical Equivalence">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {(
            [
              {
                eye: "OD" as const,
                refKey: "overRefractionOd" as const,
                accKey: "overAcceptanceOd" as const,
                seKey: "sphericalEquivalenceOd" as const,
              },
              {
                eye: "OS" as const,
                refKey: "overRefractionOs" as const,
                accKey: "overAcceptanceOs" as const,
                seKey: "sphericalEquivalenceOs" as const,
              },
            ] as const
          ).map(({ eye, refKey, accKey, seKey }) => (
            <div key={eye} className="rounded-lg border border-slate-300/80 p-3 space-y-3 bg-slate-50/30">
              <EyeColumnHeader eye={eye} />
              <div>
                <FieldLabel className="text-slate-700">Over Contact Lens Refraction</FieldLabel>
                <div className="grid grid-cols-3 gap-2">
                  <CompactSelect compact placeholder="Sph" value={data[refKey].sph} options={SPH_SUGGESTIONS} onChange={(v) => onChange({ ...data, [refKey]: { ...data[refKey], sph: v } })} disabled={readOnly} />
                  <CompactSelect compact placeholder="Cyl" value={data[refKey].cyl} options={CYL_SUGGESTIONS} onChange={(v) => onChange({ ...data, [refKey]: { ...data[refKey], cyl: v } })} disabled={readOnly} />
                  <CompactSelect compact placeholder="Axis" value={data[refKey].axis} options={AXIS_SUGGESTIONS} onChange={(v) => onChange({ ...data, [refKey]: { ...data[refKey], axis: v } })} disabled={readOnly} />
                </div>
              </div>

              <div>
                <FieldLabel className="text-slate-700">Over Contact Lens Acceptance</FieldLabel>
                <div className="grid grid-cols-5 gap-1.5">
                  <CompactSelect compact placeholder="Sph" value={data[accKey].sph} options={SPH_SUGGESTIONS} onChange={(v) => onChange({ ...data, [accKey]: { ...data[accKey], sph: v } })} disabled={readOnly} />
                  <CompactSelect compact placeholder="Cyl" value={data[accKey].cyl} options={CYL_SUGGESTIONS} onChange={(v) => onChange({ ...data, [accKey]: { ...data[accKey], cyl: v } })} disabled={readOnly} />
                  <CompactSelect compact placeholder="Axis" value={data[accKey].axis} options={AXIS_SUGGESTIONS} onChange={(v) => onChange({ ...data, [accKey]: { ...data[accKey], axis: v } })} disabled={readOnly} />
                  <CompactSelect placeholder="BCVA" value={data[accKey].bcva} onChange={(v) => onChange({ ...data, [accKey]: { ...data[accKey], bcva: v } })} options={VA_OPTIONS} disabled={readOnly} />
                  <CompactSelect placeholder="Near" value={data[accKey].nearVision} onChange={(v) => onChange({ ...data, [accKey]: { ...data[accKey], nearVision: v } })} options={NEAR_VA_OPTIONS} disabled={readOnly} />
                </div>
              </div>

              <div>
                <FieldLabel className="text-slate-700">Spherical Equivalence</FieldLabel>
                <div className="grid grid-cols-3 gap-2">
                  <CompactSelect compact placeholder="Sph" value={data[seKey].sph} options={SPH_SUGGESTIONS} onChange={(v) => onChange({ ...data, [seKey]: { ...data[seKey], sph: v } })} disabled={readOnly} />
                  <CompactSelect compact placeholder="Cyl" value={data[seKey].cyl} options={CYL_SUGGESTIONS} onChange={(v) => onChange({ ...data, [seKey]: { ...data[seKey], cyl: v } })} disabled={readOnly} />
                  <CompactSelect compact placeholder="Axis" value={data[seKey].axis} options={AXIS_SUGGESTIONS} onChange={(v) => onChange({ ...data, [seKey]: { ...data[seKey], axis: v } })} disabled={readOnly} />
                </div>
              </div>
            </div>
          ))}
        </div>
      </FormSection>

      {/* 4. Final Contact Lens Parameters */}
      <FormSection title="Final Contact Lens Parameters (Soft Contact Lens)">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {(["finalParametersOd", "finalParametersOs"] as const).map((finalKey) => {
            const eye = finalKey === "finalParametersOd" ? "OD" : "OS";
            const fp = data[finalKey];
            const updateFp = (field: string, val: string) =>
              onChange({ ...data, [finalKey]: { ...fp, [field]: val } });

            return (
              <div key={finalKey} className="rounded-lg border border-slate-300/80 p-3 space-y-2.5 bg-slate-50/30">
                <EyeColumnHeader eye={eye} />
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <div><FieldLabel>BC (mm)</FieldLabel><CompactInput value={fp.baseCurveMm} onChange={(v) => updateFp("baseCurveMm", v)} disabled={readOnly} /></div>
                  <div><FieldLabel>Sph</FieldLabel><CompactSelect compact value={fp.sph} options={SPH_SUGGESTIONS} onChange={(v) => updateFp("sph", v)} disabled={readOnly} /></div>
                  <div><FieldLabel>Cyl</FieldLabel><CompactSelect compact value={fp.cyl} options={CYL_SUGGESTIONS} onChange={(v) => updateFp("cyl", v)} disabled={readOnly} /></div>
                  <div><FieldLabel>Axis</FieldLabel><CompactSelect compact value={fp.axis} options={AXIS_SUGGESTIONS} onChange={(v) => updateFp("axis", v)} disabled={readOnly} /></div>
                  <div><FieldLabel>Dia (mm)</FieldLabel><CompactInput value={fp.diameterMm} onChange={(v) => updateFp("diameterMm", v)} disabled={readOnly} /></div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div><FieldLabel>BCVA</FieldLabel><CompactSelect value={fp.bcva} onChange={(v) => updateFp("bcva", v)} options={VA_OPTIONS} disabled={readOnly} /></div>
                  <div><FieldLabel>Add for near vision CL</FieldLabel><CompactSelect compact value={fp.addNearValue} options={ADD_SUGGESTIONS} onChange={(v) => updateFp("addNearValue", v)} placeholder="+0.00" disabled={readOnly} /></div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div><FieldLabel>Remarks</FieldLabel><CompactTextarea value={fp.remarks} onChange={(v) => updateFp("remarks", v)} disabled={readOnly} rows={2} /></div>
                  <div><FieldLabel>Notes</FieldLabel><CompactTextarea value={fp.notes} onChange={(v) => updateFp("notes", v)} disabled={readOnly} rows={2} /></div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="pt-2 border-t border-slate-100 space-y-2">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={data.careRegimenExplained}
              onChange={(e) => onChange({ ...data, careRegimenExplained: e.target.checked })}
              disabled={readOnly}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span>Care Regimen Explained</span>
          </label>
          <div>
            <FieldLabel>Advice to Patient</FieldLabel>
            <CompactTextarea
              fieldPath="adviceToPatient"
              value={data.adviceToPatient}
              onChange={(v) => onChange({ ...data, adviceToPatient: v })}
              placeholder="Solution hygiene, replacement schedule, wearing hours..."
              disabled={readOnly}
              rows={2}
            />
          </div>
        </div>
      </FormSection>
    </div>
  );
}
