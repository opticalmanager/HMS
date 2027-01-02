"use client";

import * as React from "react";
import type { RgpLensData } from "@/lib/validations/opd-workup";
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
  CENTRATION_OPTIONS,
  DIRECTION_OPTIONS,
  MOVEMENT_TYPE_OPTIONS,
  NEAR_VA_OPTIONS,
  POSITION_OPTIONS,
  RGP_TRIAL_RESULT_OPTIONS,
  SPEED_OPTIONS,
  STABILITY_OPTIONS,
  VA_OPTIONS,
} from "@/lib/opd/workup-options";

interface RgpLensFormProps {
  data: RgpLensData;
  onChange: (next: RgpLensData) => void;
  readOnly?: boolean;
}

export function RgpLensForm({ data, onChange, readOnly }: RgpLensFormProps) {
  const addTrial = (eye: "insertedTrialsOd" | "insertedTrialsOs") => {
    onChange({
      ...data,
      [eye]: [
        ...data[eye],
        {
          id: `rgp-${eye}-${Date.now()}`,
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
          { key: "insertedTrialsOd" as const, title: "Inserted Contact Lens Parameters — OD" },
          { key: "insertedTrialsOs" as const, title: "Inserted Contact Lens Parameters — OS" },
        ] as const
      ).map(({ key, title }) => (
        <FormSection
          key={key}
          title={title}
          action={
            <AddRowButton label="Repeat Trial" onClick={() => addTrial(key)} disabled={readOnly} />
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
                  <div>
                    <FieldLabel>BC</FieldLabel>
                    <CompactInput fieldPath={`${key}.${idx}.baseCurveMm`} value={trial.baseCurveMm} onChange={(v) => update("baseCurveMm", v)} unit="mm" disabled={readOnly} />
                  </div>
                  <div>
                    <FieldLabel>Sph</FieldLabel>
                    <CompactInput fieldPath={`${key}.${idx}.sph`} value={trial.sph} onChange={(v) => update("sph", v)} placeholder="-2.00" disabled={readOnly} />
                  </div>
                  <div>
                    <FieldLabel>Cyl</FieldLabel>
                    <CompactInput fieldPath={`${key}.${idx}.cyl`} value={trial.cyl} onChange={(v) => update("cyl", v)} placeholder="-0.75" disabled={readOnly} />
                  </div>
                  <div>
                    <FieldLabel>Axis</FieldLabel>
                    <CompactInput fieldPath={`${key}.${idx}.axis`} value={trial.axis} onChange={(v) => update("axis", v)} placeholder="180" disabled={readOnly} />
                  </div>
                  <div>
                    <FieldLabel>Dia</FieldLabel>
                    <CompactInput fieldPath={`${key}.${idx}.diameterMm`} value={trial.diameterMm} onChange={(v) => update("diameterMm", v)} unit="mm" disabled={readOnly} />
                  </div>
                  <div>
                    <FieldLabel>Remarks</FieldLabel>
                    <CompactInput fieldPath={`${key}.${idx}.remarks`} value={trial.remarks} onChange={(v) => update("remarks", v)} placeholder="Fit notes..." disabled={readOnly} />
                  </div>
                  <div>
                    <FieldLabel>Result</FieldLabel>
                    <CompactSelect compact fieldPath={`${key}.${idx}.result`} value={trial.result} onChange={(v) => update("result", v)} options={RGP_TRIAL_RESULT_OPTIONS} disabled={readOnly} />
                  </div>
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
      <FormSection title="Fitting Assessment (Dynamic & Static)">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {(["fittingAssessmentOd", "fittingAssessmentOs"] as const).map((fitKey) => {
            const eye = fitKey === "fittingAssessmentOd" ? "OD" : "OS";
            const fit = data[fitKey];
            const updateFit = (field: string, val: string) =>
              onChange({ ...data, [fitKey]: { ...fit, [field]: val } });

            return (
              <div key={fitKey} className="rounded-lg border border-slate-300/80 p-3 space-y-2.5 bg-slate-50/30">
                <div className="flex items-center justify-between gap-2">
                  <EyeColumnHeader eye={eye} />
                  <SegmentedChoice
                    fieldPath={`${fitKey}.mode`}
                    value={fit.mode === "static" ? "Static Fitting" : "Dynamic Fitting"}
                    onChange={(v) =>
                      updateFit("mode", v === "Static Fitting" ? "static" : "dynamic")
                    }
                    options={["Dynamic Fitting", "Static Fitting"]}
                    disabled={readOnly}
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <div>
                    <FieldLabel>Position</FieldLabel>
                    <CompactSelect fieldPath={`${fitKey}.position`} value={fit.position} onChange={(v) => updateFit("position", v)} options={POSITION_OPTIONS} disabled={readOnly} />
                  </div>
                  <div>
                    <FieldLabel>Stability</FieldLabel>
                    <CompactSelect fieldPath={`${fitKey}.stability`} value={fit.stability} onChange={(v) => updateFit("stability", v)} options={STABILITY_OPTIONS} disabled={readOnly} />
                  </div>
                  <div>
                    <FieldLabel>Centration</FieldLabel>
                    <CompactSelect fieldPath={`${fitKey}.centration`} value={fit.centration} onChange={(v) => updateFit("centration", v)} options={CENTRATION_OPTIONS} disabled={readOnly} />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-[1fr_76px_1fr_1fr] gap-2">
                  <div>
                    <FieldLabel>Movement Type</FieldLabel>
                    <CompactSelect fieldPath={`${fitKey}.movementType`} value={fit.movementType} onChange={(v) => updateFit("movementType", v)} options={MOVEMENT_TYPE_OPTIONS} disabled={readOnly} />
                  </div>
                  <div>
                    <FieldLabel>Amount</FieldLabel>
                    <CompactInput fieldPath={`${fitKey}.movementAmountMm`} value={fit.movementAmountMm} onChange={(v) => updateFit("movementAmountMm", v)} unit="mm" disabled={readOnly} />
                  </div>
                  <div>
                    <FieldLabel>Speed</FieldLabel>
                    <CompactSelect fieldPath={`${fitKey}.movementSpeed`} value={fit.movementSpeed} onChange={(v) => updateFit("movementSpeed", v)} options={SPEED_OPTIONS} disabled={readOnly} />
                  </div>
                  <div>
                    <FieldLabel>Direction</FieldLabel>
                    <CompactSelect fieldPath={`${fitKey}.movementDirection`} value={fit.movementDirection} onChange={(v) => updateFit("movementDirection", v)} options={DIRECTION_OPTIONS} disabled={readOnly} />
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] font-semibold text-slate-700">
                    Optic Zone covering Pupillary Area
                  </span>
                  <SegmentedChoice
                    fieldPath={`${fitKey}.opticZoneCoveringPupil`}
                    value={fit.opticZoneCoveringPupil}
                    onChange={(v) => updateFit("opticZoneCoveringPupil", v)}
                    options={["Yes", "No"]}
                    disabled={readOnly}
                  />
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
                  <CompactSelect compact fieldPath={`${seKey}.bcva`} placeholder="BCVA" value={data[seKey].bcva} onChange={(v) => onChange({ ...data, [seKey]: { ...data[seKey], bcva: v } })} options={VA_OPTIONS} disabled={readOnly} />
                  <CompactSelect compact fieldPath={`${seKey}.nearVision`} placeholder="Near" value={data[seKey].nearVision} onChange={(v) => onChange({ ...data, [seKey]: { ...data[seKey], nearVision: v } })} options={NEAR_VA_OPTIONS} disabled={readOnly} />
                </div>
              </div>
            </div>
          ))}
        </div>
      </FormSection>

      {/* 4. Final Contact Lens Parameters */}
      <FormSection title="Final Contact Lens Parameters (RGP)">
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
                  <div><FieldLabel>Power</FieldLabel><CompactInput fieldPath={`${finalKey}.power`} value={fp.power} onChange={(v) => updateFp("power", v)} disabled={readOnly} /></div>
                  <div><FieldLabel>Dia (mm)</FieldLabel><CompactInput fieldPath={`${finalKey}.diaMm`} value={fp.diaMm} onChange={(v) => updateFp("diaMm", v)} disabled={readOnly} /></div>
                  <div><FieldLabel>OZ (mm)</FieldLabel><CompactInput fieldPath={`${finalKey}.ozMm`} value={fp.ozMm} onChange={(v) => updateFp("ozMm", v)} disabled={readOnly} /></div>
                  <div><FieldLabel>Tint</FieldLabel><CompactInput fieldPath={`${finalKey}.tint`} value={fp.tint} onChange={(v) => updateFp("tint", v)} disabled={readOnly} /></div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div><FieldLabel>PCR 1</FieldLabel><CompactInput fieldPath={`${finalKey}.pcr1`} value={fp.pcr1} onChange={(v) => updateFp("pcr1", v)} disabled={readOnly} /></div>
                  <div><FieldLabel>PCR 2</FieldLabel><CompactInput fieldPath={`${finalKey}.pcr2`} value={fp.pcr2} onChange={(v) => updateFp("pcr2", v)} disabled={readOnly} /></div>
                  <div><FieldLabel>BCVA</FieldLabel><CompactSelect compact fieldPath={`${finalKey}.bcva`} value={fp.bcva} onChange={(v) => updateFp("bcva", v)} options={VA_OPTIONS} disabled={readOnly} /></div>
                  <div>
                    <FieldLabel>Add Near over CL</FieldLabel>
                    <CompactSelect compact fieldPath={`${finalKey}.addNearValue`} value={fp.addNearValue} onChange={(v) => updateFp("addNearValue", v)} options={ADD_SUGGESTIONS} placeholder="+0.00" disabled={readOnly} />
                  </div>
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
              placeholder="Cleaning solution, wearing schedule, follow-up instructions..."
              disabled={readOnly}
              rows={2}
            />
          </div>
        </div>
      </FormSection>
    </div>
  );
}
