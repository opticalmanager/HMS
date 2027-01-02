"use client";

import * as React from "react";
import type { SoftContactLensData } from "@/lib/validations/opd-workup";
import {
  FormSection,
  FieldLabel,
  CompactCheckbox,
  CompactInput,
  CompactSelect,
  CompactTextarea,
  SegmentedChoice,
  EyeColumnHeader,
  AddRowButton,
  RemoveRowButton,
  SPH_SUGGESTIONS,
  CYL_SUGGESTIONS,
  AXIS_SUGGESTIONS,
  ADD_SUGGESTIONS,
} from "./ClinicalFormPrimitives";
import {
  COVERAGE_OPTIONS,
  DISPLACEMENT_OPTIONS,
  IMPRESSION_OPTIONS,
  LAG_OPTIONS,
  NEAR_VA_OPTIONS,
  SOFT_TRIAL_RESULT_OPTIONS,
  VA_OPTIONS,
} from "@/lib/opd/workup-options";

interface SoftContactLensFormProps {
  data: SoftContactLensData;
  onChange: (next: SoftContactLensData) => void;
  readOnly?: boolean;
}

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
                  className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-[88px_68px_68px_64px_88px_1fr_132px_34px] gap-1.5 items-end rounded-lg border border-slate-300 bg-slate-50/50 p-2"
                >
                  <div><FieldLabel>BC</FieldLabel><CompactInput fieldPath={`${key}.${idx}.baseCurveMm`} value={trial.baseCurveMm} onChange={(v) => update("baseCurveMm", v)} unit="mm" disabled={readOnly} /></div>
                  <div><FieldLabel>Sph</FieldLabel><CompactInput fieldPath={`${key}.${idx}.sph`} value={trial.sph} onChange={(v) => update("sph", v)} placeholder="-2.00" disabled={readOnly} /></div>
                  <div><FieldLabel>Cyl</FieldLabel><CompactInput fieldPath={`${key}.${idx}.cyl`} value={trial.cyl} onChange={(v) => update("cyl", v)} placeholder="-0.75" disabled={readOnly} /></div>
                  <div><FieldLabel>Axis</FieldLabel><CompactInput fieldPath={`${key}.${idx}.axis`} value={trial.axis} onChange={(v) => update("axis", v)} placeholder="180" disabled={readOnly} /></div>
                  <div><FieldLabel>Dia</FieldLabel><CompactInput fieldPath={`${key}.${idx}.diameterMm`} value={trial.diameterMm} onChange={(v) => update("diameterMm", v)} unit="mm" disabled={readOnly} /></div>
                  <div><FieldLabel>Remarks</FieldLabel><CompactInput fieldPath={`${key}.${idx}.remarks`} value={trial.remarks} onChange={(v) => update("remarks", v)} placeholder="Fit notes..." disabled={readOnly} /></div>
                  <div><FieldLabel>Result</FieldLabel><CompactSelect compact fieldPath={`${key}.${idx}.result`} value={trial.result} onChange={(v) => update("result", v)} options={SOFT_TRIAL_RESULT_OPTIONS} disabled={readOnly} /></div>
                  <div className="flex justify-center pb-0.5">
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
                    <CompactSelect fieldPath={`${fitKey}.coverage`} value={fit.coverage} onChange={(v) => updateFit("coverage", v)} options={COVERAGE_OPTIONS} disabled={readOnly} />
                  </div>
                  <div>
                    <FieldLabel>Displacement</FieldLabel>
                    <CompactSelect fieldPath={`${fitKey}.displacement`} value={fit.displacement} onChange={(v) => updateFit("displacement", v)} options={DISPLACEMENT_OPTIONS} disabled={readOnly} />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>
                    <FieldLabel>Centration X</FieldLabel>
                    <CompactInput fieldPath={`${fitKey}.centrationXMm`} value={fit.centrationXMm} onChange={(v) => updateFit("centrationXMm", v)} unit="mm" disabled={readOnly} />
                  </div>
                  <div>
                    <FieldLabel>Centration Y</FieldLabel>
                    <CompactInput fieldPath={`${fitKey}.centrationYMm`} value={fit.centrationYMm} onChange={(v) => updateFit("centrationYMm", v)} unit="mm" disabled={readOnly} />
                  </div>
                  <div>
                    <FieldLabel>Movement</FieldLabel>
                    <CompactInput fieldPath={`${fitKey}.movementAmountMm`} value={fit.movementAmountMm} onChange={(v) => updateFit("movementAmountMm", v)} unit="mm" disabled={readOnly} />
                  </div>
                  <div>
                    <FieldLabel>Tightness</FieldLabel>
                    <CompactInput fieldPath={`${fitKey}.tightnessPercent`} value={fit.tightnessPercent} onChange={(v) => updateFit("tightnessPercent", v)} unit="%" disabled={readOnly} />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <FieldLabel>Lag</FieldLabel>
                    <CompactSelect fieldPath={`${fitKey}.lagType`} value={fit.lagType} onChange={(v) => updateFit("lagType", v)} options={LAG_OPTIONS} disabled={readOnly} />
                  </div>
                  <div>
                    <FieldLabel>Lag Amount</FieldLabel>
                    <CompactInput fieldPath={`${fitKey}.lagMm`} value={fit.lagMm} onChange={(v) => updateFit("lagMm", v)} unit="mm" disabled={readOnly} />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
                  <div>
                    <FieldLabel>Fluting</FieldLabel>
                    <SegmentedChoice fieldPath={`${fitKey}.fluting`} value={fit.fluting} onChange={(v) => updateFit("fluting", v)} options={["No", "Yes"]} disabled={readOnly} />
                  </div>
                  <div>
                    <FieldLabel>Rotation (° & R/L)</FieldLabel>
                    <div className="flex gap-1.5 items-center">
                      <CompactInput fieldPath={`${fitKey}.rotationDeg`} value={fit.rotationDeg} onChange={(v) => updateFit("rotationDeg", v)} unit="°" disabled={readOnly} />
                      <SegmentedChoice fieldPath={`${fitKey}.rotationDirection`} value={fit.rotationDirection} onChange={(v) => updateFit("rotationDirection", v)} options={["R", "L"]} disabled={readOnly} />
                    </div>
                  </div>
                  <div>
                    <FieldLabel>Impression</FieldLabel>
                    <CompactSelect fieldPath={`${fitKey}.impression`} value={fit.impression} onChange={(v) => updateFit("impression", v)} options={IMPRESSION_OPTIONS} disabled={readOnly} />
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
                  <CompactSelect compact fieldPath={`${refKey}.sph`} placeholder="Sph" value={data[refKey].sph} options={SPH_SUGGESTIONS} onChange={(v) => onChange({ ...data, [refKey]: { ...data[refKey], sph: v } })} disabled={readOnly} />
                  <CompactSelect compact fieldPath={`${refKey}.cyl`} placeholder="Cyl" value={data[refKey].cyl} options={CYL_SUGGESTIONS} onChange={(v) => onChange({ ...data, [refKey]: { ...data[refKey], cyl: v } })} disabled={readOnly} />
                  <CompactSelect compact fieldPath={`${refKey}.axis`} placeholder="Axis" value={data[refKey].axis} options={AXIS_SUGGESTIONS} onChange={(v) => onChange({ ...data, [refKey]: { ...data[refKey], axis: v } })} disabled={readOnly} />
                </div>
              </div>

              <div>
                <FieldLabel className="text-slate-700">Over Contact Lens Acceptance</FieldLabel>
                <div className="grid grid-cols-5 gap-1.5">
                  <CompactSelect compact fieldPath={`${accKey}.sph`} placeholder="Sph" value={data[accKey].sph} options={SPH_SUGGESTIONS} onChange={(v) => onChange({ ...data, [accKey]: { ...data[accKey], sph: v } })} disabled={readOnly} />
                  <CompactSelect compact fieldPath={`${accKey}.cyl`} placeholder="Cyl" value={data[accKey].cyl} options={CYL_SUGGESTIONS} onChange={(v) => onChange({ ...data, [accKey]: { ...data[accKey], cyl: v } })} disabled={readOnly} />
                  <CompactSelect compact fieldPath={`${accKey}.axis`} placeholder="Axis" value={data[accKey].axis} options={AXIS_SUGGESTIONS} onChange={(v) => onChange({ ...data, [accKey]: { ...data[accKey], axis: v } })} disabled={readOnly} />
                  <CompactSelect compact fieldPath={`${accKey}.bcva`} placeholder="BCVA" value={data[accKey].bcva} onChange={(v) => onChange({ ...data, [accKey]: { ...data[accKey], bcva: v } })} options={VA_OPTIONS} disabled={readOnly} />
                  <CompactSelect compact fieldPath={`${accKey}.nearVision`} placeholder="Near" value={data[accKey].nearVision} onChange={(v) => onChange({ ...data, [accKey]: { ...data[accKey], nearVision: v } })} options={NEAR_VA_OPTIONS} disabled={readOnly} />
                </div>
              </div>

              <div>
                <FieldLabel className="text-slate-700">Spherical Equivalence</FieldLabel>
                <div className="grid grid-cols-3 gap-2">
                  <CompactSelect compact fieldPath={`${seKey}.sph`} placeholder="Sph" value={data[seKey].sph} options={SPH_SUGGESTIONS} onChange={(v) => onChange({ ...data, [seKey]: { ...data[seKey], sph: v } })} disabled={readOnly} />
                  <CompactSelect compact fieldPath={`${seKey}.cyl`} placeholder="Cyl" value={data[seKey].cyl} options={CYL_SUGGESTIONS} onChange={(v) => onChange({ ...data, [seKey]: { ...data[seKey], cyl: v } })} disabled={readOnly} />
                  <CompactSelect compact fieldPath={`${seKey}.axis`} placeholder="Axis" value={data[seKey].axis} options={AXIS_SUGGESTIONS} onChange={(v) => onChange({ ...data, [seKey]: { ...data[seKey], axis: v } })} disabled={readOnly} />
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
                  <div><FieldLabel>BC (mm)</FieldLabel><CompactInput fieldPath={`${finalKey}.baseCurveMm`} value={fp.baseCurveMm} onChange={(v) => updateFp("baseCurveMm", v)} disabled={readOnly} /></div>
                  <div><FieldLabel>Sph</FieldLabel><CompactSelect compact fieldPath={`${finalKey}.sph`} value={fp.sph} options={SPH_SUGGESTIONS} onChange={(v) => updateFp("sph", v)} disabled={readOnly} /></div>
                  <div><FieldLabel>Cyl</FieldLabel><CompactSelect compact fieldPath={`${finalKey}.cyl`} value={fp.cyl} options={CYL_SUGGESTIONS} onChange={(v) => updateFp("cyl", v)} disabled={readOnly} /></div>
                  <div><FieldLabel>Axis</FieldLabel><CompactSelect compact fieldPath={`${finalKey}.axis`} value={fp.axis} options={AXIS_SUGGESTIONS} onChange={(v) => updateFp("axis", v)} disabled={readOnly} /></div>
                  <div><FieldLabel>Dia (mm)</FieldLabel><CompactInput fieldPath={`${finalKey}.diameterMm`} value={fp.diameterMm} onChange={(v) => updateFp("diameterMm", v)} disabled={readOnly} /></div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div><FieldLabel>BCVA</FieldLabel><CompactSelect compact fieldPath={`${finalKey}.bcva`} value={fp.bcva} onChange={(v) => updateFp("bcva", v)} options={VA_OPTIONS} disabled={readOnly} /></div>
                  <div><FieldLabel>Add for near vision CL</FieldLabel><CompactSelect compact fieldPath={`${finalKey}.addNearValue`} value={fp.addNearValue} options={ADD_SUGGESTIONS} onChange={(v) => updateFp("addNearValue", v)} placeholder="+0.00" disabled={readOnly} /></div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div><FieldLabel>Remarks</FieldLabel><CompactTextarea fieldPath={`${finalKey}.remarks`} value={fp.remarks} onChange={(v) => updateFp("remarks", v)} disabled={readOnly} rows={2} /></div>
                  <div><FieldLabel>Notes</FieldLabel><CompactTextarea fieldPath={`${finalKey}.notes`} value={fp.notes} onChange={(v) => updateFp("notes", v)} disabled={readOnly} rows={2} /></div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="pt-2 border-t border-slate-100 space-y-2">
          <CompactCheckbox
            fieldPath="careRegimenExplained"
            label="Care Regimen Explained"
            checked={data.careRegimenExplained}
            onChange={(checked) => onChange({ ...data, careRegimenExplained: checked })}
            disabled={readOnly}
          />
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
