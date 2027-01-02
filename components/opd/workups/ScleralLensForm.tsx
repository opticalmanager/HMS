"use client";

import * as React from "react";
import type { ScleralLensData } from "@/lib/validations/opd-workup";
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
  SPH_SUGGESTIONS,
  CYL_SUGGESTIONS,
  AXIS_SUGGESTIONS,
} from "./ClinicalFormPrimitives";
import {
  HAPTIC_OPTIONS,
  NEAR_VA_OPTIONS,
  PRESENT_ABSENT,
  VAULT_OPTIONS,
  VA_OPTIONS,
  VISION_UNIT_OPTIONS,
  WEARING_HRS_OPTIONS,
  YES_NO,
} from "@/lib/opd/workup-options";

interface ScleralLensFormProps {
  data: ScleralLensData;
  onChange: (next: ScleralLensData) => void;
  readOnly?: boolean;
}

export function ScleralLensForm({ data, onChange, readOnly }: ScleralLensFormProps) {
  const addParameterTrial = () => {
    onChange({
      ...data,
      parameterTrials: [
        ...data.parameterTrials,
        {
          id: `scl-${Date.now()}`,
          od: {
            lensNumber: "",
            vault: "",
            dia: "",
            baseCurve: "",
            power: "",
            eccentricity: "",
            hapticInnerSurface: "",
            hapticOuterSurface: "",
            toricity: "",
            impression: "",
          },
          os: {
            lensNumber: "",
            vault: "",
            dia: "",
            baseCurve: "",
            power: "",
            eccentricity: "",
            hapticInnerSurface: "",
            hapticOuterSurface: "",
            toricity: "",
            impression: "",
          },
        },
      ],
    });
  };

  const removeParameterTrial = (id: string) => {
    onChange({
      ...data,
      parameterTrials: data.parameterTrials.filter((t) => t.id !== id),
    });
  };

  const updateTrialEye = (
    idx: number,
    eye: "od" | "os",
    field: string,
    val: string
  ) => {
    const next = [...data.parameterTrials];
    next[idx] = {
      ...next[idx],
      [eye]: { ...next[idx][eye], [field]: val },
    };
    onChange({ ...data, parameterTrials: next });
  };

  return (
    <div className="space-y-3.5">
      {/* 1. Scleral Lens Fitting Assessment — Wear & Care History */}
      <FormSection
        title="Scleral Lens Fitting Assessment"
        subtitle="Wearing schedule, saline & cleaner regimen"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
          <div className="lg:col-span-2">
            <FieldLabel>Avg Wearing</FieldLabel>
            <CompactSelect
              compact
              fieldPath="averageWearingTimeHrs"
              value={data.averageWearingTimeHrs}
              onChange={(v) => onChange({ ...data, averageWearingTimeHrs: v })}
              options={WEARING_HRS_OPTIONS}
              placeholder="Hrs"
              disabled={readOnly}
            />
          </div>
          <div className="lg:col-span-2">
            <FieldLabel>Waking Wear</FieldLabel>
            <CompactSelect
              compact
              fieldPath="wakingWearingTimeHrs"
              value={data.wakingWearingTimeHrs}
              onChange={(v) => onChange({ ...data, wakingWearingTimeHrs: v })}
              options={WEARING_HRS_OPTIONS}
              placeholder="Hrs"
              disabled={readOnly}
            />
          </div>
          <div className="lg:col-span-3">
            <FieldLabel>Age of Lens</FieldLabel>
            <div className="grid grid-cols-2 gap-1.5">
              <CompactInput
                fieldPath="ageOfContactLensYears"
                value={data.ageOfContactLensYears}
                onChange={(v) => onChange({ ...data, ageOfContactLensYears: v })}
                unit="Yrs"
                disabled={readOnly}
              />
              <CompactInput
                fieldPath="ageOfContactLensMonths"
                value={data.ageOfContactLensMonths}
                onChange={(v) => onChange({ ...data, ageOfContactLensMonths: v })}
                unit="Mos"
                disabled={readOnly}
              />
            </div>
          </div>

          <div className="lg:col-span-2">
            <FieldLabel>Saline Use</FieldLabel>
            <SegmentedChoice
              fieldPath="usageOfSaline"
              value={data.usageOfSaline}
              onChange={(v) => onChange({ ...data, usageOfSaline: v })}
              options={YES_NO}
              disabled={readOnly}
            />
          </div>
          <div className="lg:col-span-3">
            <FieldLabel>Daily Cleaner</FieldLabel>
            <CompactInput
              fieldPath="dailyCleaner"
              value={data.dailyCleaner}
              onChange={(v) => onChange({ ...data, dailyCleaner: v })}
              placeholder="e.g. Menicon Progent / Boston..."
              disabled={readOnly}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-start">
          <div className="lg:col-span-3">
            <FieldLabel>H/O Sleeping With CL</FieldLabel>
            <SegmentedChoice
              fieldPath="historySleepingWithCl"
              value={data.historySleepingWithCl}
              onChange={(v) => onChange({ ...data, historySleepingWithCl: v })}
              options={YES_NO}
              disabled={readOnly}
            />
          </div>
          <div className="lg:col-span-9">
            <FieldLabel>Wearing Remarks</FieldLabel>
            <CompactTextarea
              fieldPath="wearingRemarks"
              value={data.wearingRemarks}
              onChange={(v) => onChange({ ...data, wearingRemarks: v })}
              disabled={readOnly}
              rows={2}
            />
          </div>
        </div>
      </FormSection>

      {/* 2. Scleral Lens Parameters (Repeatable #1, #2...) */}
      <FormSection
        title="Scleral Lens Parameters"
        subtitle="Trial lens parameters for OD and OS"
        action={
          <AddRowButton label="Add Trial" onClick={addParameterTrial} disabled={readOnly} />
        }
      >
        <div className="space-y-3">
          {data.parameterTrials.map((trial, idx) => (
            <div
              key={trial.id || idx}
              className="rounded-lg border border-slate-300/80 bg-slate-50/40 p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800">
                  Scleral Lens Parameters #{idx + 1}
                </span>
                {data.parameterTrials.length > 1 && (
                  <RemoveRowButton
                    onClick={() => removeParameterTrial(trial.id)}
                    disabled={readOnly}
                  />
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {(["od", "os"] as const).map((eyeKey) => {
                  const eye = eyeKey === "od" ? "OD" : "OS";
                  const p = trial[eyeKey];
                  return (
                    <div key={eyeKey} className="rounded-lg border border-slate-300/80 bg-white p-3 space-y-2">
                      <EyeColumnHeader eye={eye} />
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <div><FieldLabel>Lens Number</FieldLabel><CompactInput fieldPath={`parameterTrials.${idx}.${eyeKey}.lensNumber`} value={p.lensNumber} onChange={(v) => updateTrialEye(idx, eyeKey, "lensNumber", v)} disabled={readOnly} /></div>
                        <div><FieldLabel>Vault</FieldLabel><CompactInput fieldPath={`parameterTrials.${idx}.${eyeKey}.vault`} value={p.vault} onChange={(v) => updateTrialEye(idx, eyeKey, "vault", v)} disabled={readOnly} /></div>
                        <div><FieldLabel>Dia</FieldLabel><CompactInput fieldPath={`parameterTrials.${idx}.${eyeKey}.dia`} value={p.dia} onChange={(v) => updateTrialEye(idx, eyeKey, "dia", v)} disabled={readOnly} /></div>
                        <div><FieldLabel>Base Curve</FieldLabel><CompactInput fieldPath={`parameterTrials.${idx}.${eyeKey}.baseCurve`} value={p.baseCurve} onChange={(v) => updateTrialEye(idx, eyeKey, "baseCurve", v)} disabled={readOnly} /></div>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <div><FieldLabel>Power</FieldLabel><CompactInput fieldPath={`parameterTrials.${idx}.${eyeKey}.power`} value={p.power} onChange={(v) => updateTrialEye(idx, eyeKey, "power", v)} disabled={readOnly} /></div>
                        <div><FieldLabel>Eccentricity</FieldLabel><CompactInput fieldPath={`parameterTrials.${idx}.${eyeKey}.eccentricity`} value={p.eccentricity} onChange={(v) => updateTrialEye(idx, eyeKey, "eccentricity", v)} disabled={readOnly} /></div>
                        <div><FieldLabel>Haptic Inner</FieldLabel><CompactInput fieldPath={`parameterTrials.${idx}.${eyeKey}.hapticInnerSurface`} value={p.hapticInnerSurface} onChange={(v) => updateTrialEye(idx, eyeKey, "hapticInnerSurface", v)} disabled={readOnly} /></div>
                        <div><FieldLabel>Haptic Outer</FieldLabel><CompactInput fieldPath={`parameterTrials.${idx}.${eyeKey}.hapticOuterSurface`} value={p.hapticOuterSurface} onChange={(v) => updateTrialEye(idx, eyeKey, "hapticOuterSurface", v)} disabled={readOnly} /></div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div><FieldLabel>Toricity</FieldLabel><CompactInput fieldPath={`parameterTrials.${idx}.${eyeKey}.toricity`} value={p.toricity} onChange={(v) => updateTrialEye(idx, eyeKey, "toricity", v)} disabled={readOnly} /></div>
                        <div><FieldLabel>Impression</FieldLabel><CompactInput fieldPath={`parameterTrials.${idx}.${eyeKey}.impression`} value={p.impression} onChange={(v) => updateTrialEye(idx, eyeKey, "impression", v)} disabled={readOnly} /></div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </FormSection>

      {/* 3. Vision & Over Acceptance */}
      <FormSection
        title="Vision & Over Acceptance"
        action={
          <div className="w-28">
            <CompactSelect
              fieldPath="visionUnit"
              value={data.visionUnit}
              onChange={(v) => onChange({ ...data, visionUnit: v })}
              options={VISION_UNIT_OPTIONS}
              disabled={readOnly}
            />
          </div>
        }
      >
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-lg border border-slate-300/80 p-3 space-y-2.5 bg-slate-50/30">
            <EyeColumnHeader eye="OD" />
            <div className="grid grid-cols-2 gap-2">
              <div>
                <FieldLabel>Distance Vision</FieldLabel>
                <CompactSelect fieldPath="distanceVisionOd" value={data.distanceVisionOd} onChange={(v) => onChange({ ...data, distanceVisionOd: v })} options={VA_OPTIONS} disabled={readOnly} />
              </div>
              <div>
                <FieldLabel>Near Vision</FieldLabel>
                <CompactSelect fieldPath="nearVisionOd" value={data.nearVisionOd} onChange={(v) => onChange({ ...data, nearVisionOd: v })} options={NEAR_VA_OPTIONS} disabled={readOnly} />
              </div>
            </div>
            <FieldLabel className="text-slate-700 pt-1">Over Acceptance (OD)</FieldLabel>
            <div className="grid grid-cols-5 gap-1.5">
              <CompactSelect compact fieldPath="overAcceptanceOd.sph" placeholder="Sph" value={data.overAcceptanceOd.sph} options={SPH_SUGGESTIONS} onChange={(v) => onChange({ ...data, overAcceptanceOd: { ...data.overAcceptanceOd, sph: v } })} disabled={readOnly} />
              <CompactSelect compact fieldPath="overAcceptanceOd.cyl" placeholder="Cyl" value={data.overAcceptanceOd.cyl} options={CYL_SUGGESTIONS} onChange={(v) => onChange({ ...data, overAcceptanceOd: { ...data.overAcceptanceOd, cyl: v } })} disabled={readOnly} />
              <CompactSelect compact fieldPath="overAcceptanceOd.axis" placeholder="Axis" value={data.overAcceptanceOd.axis} options={AXIS_SUGGESTIONS} onChange={(v) => onChange({ ...data, overAcceptanceOd: { ...data.overAcceptanceOd, axis: v } })} disabled={readOnly} />
              <CompactSelect compact fieldPath="overAcceptanceOd.bcva" placeholder="BCVA" value={data.overAcceptanceOd.bcva} onChange={(v) => onChange({ ...data, overAcceptanceOd: { ...data.overAcceptanceOd, bcva: v } })} options={VA_OPTIONS} disabled={readOnly} />
              <CompactSelect compact fieldPath="overAcceptanceOd.addNear" placeholder="Add" value={data.overAcceptanceOd.addNear} onChange={(v) => onChange({ ...data, overAcceptanceOd: { ...data.overAcceptanceOd, addNear: v } })} options={NEAR_VA_OPTIONS} disabled={readOnly} />
            </div>
          </div>

          <div className="rounded-lg border border-slate-300/80 p-3 space-y-2.5 bg-slate-50/30">
            <EyeColumnHeader eye="OS" />
            <div className="grid grid-cols-2 gap-2">
              <div>
                <FieldLabel>Distance Vision</FieldLabel>
                <CompactSelect fieldPath="distanceVisionOs" value={data.distanceVisionOs} onChange={(v) => onChange({ ...data, distanceVisionOs: v })} options={VA_OPTIONS} disabled={readOnly} />
              </div>
              <div>
                <FieldLabel>Near Vision</FieldLabel>
                <CompactSelect fieldPath="nearVisionOs" value={data.nearVisionOs} onChange={(v) => onChange({ ...data, nearVisionOs: v })} options={NEAR_VA_OPTIONS} disabled={readOnly} />
              </div>
            </div>
            <FieldLabel className="text-slate-700 pt-1">Over Acceptance (OS)</FieldLabel>
            <div className="grid grid-cols-5 gap-1.5">
              <CompactSelect compact fieldPath="overAcceptanceOs.sph" placeholder="Sph" value={data.overAcceptanceOs.sph} options={SPH_SUGGESTIONS} onChange={(v) => onChange({ ...data, overAcceptanceOs: { ...data.overAcceptanceOs, sph: v } })} disabled={readOnly} />
              <CompactSelect compact fieldPath="overAcceptanceOs.cyl" placeholder="Cyl" value={data.overAcceptanceOs.cyl} options={CYL_SUGGESTIONS} onChange={(v) => onChange({ ...data, overAcceptanceOs: { ...data.overAcceptanceOs, cyl: v } })} disabled={readOnly} />
              <CompactSelect compact fieldPath="overAcceptanceOs.axis" placeholder="Axis" value={data.overAcceptanceOs.axis} options={AXIS_SUGGESTIONS} onChange={(v) => onChange({ ...data, overAcceptanceOs: { ...data.overAcceptanceOs, axis: v } })} disabled={readOnly} />
              <CompactSelect compact fieldPath="overAcceptanceOs.bcva" placeholder="BCVA" value={data.overAcceptanceOs.bcva} onChange={(v) => onChange({ ...data, overAcceptanceOs: { ...data.overAcceptanceOs, bcva: v } })} options={VA_OPTIONS} disabled={readOnly} />
              <CompactSelect compact fieldPath="overAcceptanceOs.addNear" placeholder="Add" value={data.overAcceptanceOs.addNear} onChange={(v) => onChange({ ...data, overAcceptanceOs: { ...data.overAcceptanceOs, addNear: v } })} options={NEAR_VA_OPTIONS} disabled={readOnly} />
            </div>
          </div>
        </div>
      </FormSection>

      {/* 4. Fitting Assessment & Cornea Tools */}
      <FormSection title="Fitting Assessment">
        <div className="overflow-x-auto">
          <table className="w-full text-xs border border-slate-300/80 rounded-lg overflow-hidden">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="text-left px-3 py-2 font-semibold w-44">Parameter</th>
                <th className="text-left px-3 py-2 font-semibold">OD (Right Eye)</th>
                <th className="text-left px-3 py-2 font-semibold">OS (Left Eye)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              <tr>
                <td className="px-3 py-2 font-semibold text-slate-800">Vault</td>
                <td className="px-3 py-2">
                  <SegmentedChoice fieldPath="fittingAssessmentOd.vault" value={data.fittingAssessmentOd.vault} onChange={(v) => onChange({ ...data, fittingAssessmentOd: { ...data.fittingAssessmentOd, vault: v } })} options={VAULT_OPTIONS} disabled={readOnly} />
                </td>
                <td className="px-3 py-2">
                  <SegmentedChoice fieldPath="fittingAssessmentOs.vault" value={data.fittingAssessmentOs.vault} onChange={(v) => onChange({ ...data, fittingAssessmentOs: { ...data.fittingAssessmentOs, vault: v } })} options={VAULT_OPTIONS} disabled={readOnly} />
                </td>
              </tr>
              <tr>
                <td className="px-3 py-2 font-semibold text-slate-800">Haptic</td>
                <td className="px-3 py-2">
                  <SegmentedChoice fieldPath="fittingAssessmentOd.haptic" value={data.fittingAssessmentOd.haptic} onChange={(v) => onChange({ ...data, fittingAssessmentOd: { ...data.fittingAssessmentOd, haptic: v } })} options={HAPTIC_OPTIONS} disabled={readOnly} />
                </td>
                <td className="px-3 py-2">
                  <SegmentedChoice fieldPath="fittingAssessmentOs.haptic" value={data.fittingAssessmentOs.haptic} onChange={(v) => onChange({ ...data, fittingAssessmentOs: { ...data.fittingAssessmentOs, haptic: v } })} options={HAPTIC_OPTIONS} disabled={readOnly} />
                </td>
              </tr>
              {(
                [
                  { field: "mhc" as const, label: "MHC" },
                  { field: "edgeLift" as const, label: "EDGE LIFT" },
                  { field: "impingement" as const, label: "Impingement" },
                  { field: "lensMovement" as const, label: "Lens Movement" },
                  { field: "conjunctivalCrowding" as const, label: "Conjunctival Crowding" },
                  { field: "frontSurfaceDebris" as const, label: "Front surface debris" },
                  { field: "debriCollection" as const, label: "Debri collection" },
                ] as const
              ).map(({ field, label }) => (
                <tr key={field}>
                  <td className="px-3 py-2 font-semibold text-slate-800">{label}</td>
                  <td className="px-3 py-2">
                    <SegmentedChoice
                      fieldPath={`fittingAssessmentOd.${field}`}
                      value={data.fittingAssessmentOd[field]}
                      onChange={(v) =>
                        onChange({ ...data, fittingAssessmentOd: { ...data.fittingAssessmentOd, [field]: v } })
                      }
                      options={PRESENT_ABSENT}
                      disabled={readOnly}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <SegmentedChoice
                      fieldPath={`fittingAssessmentOs.${field}`}
                      value={data.fittingAssessmentOs[field]}
                      onChange={(v) =>
                        onChange({ ...data, fittingAssessmentOs: { ...data.fittingAssessmentOs, [field]: v } })
                      }
                      options={PRESENT_ABSENT}
                      disabled={readOnly}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
          <div>
            <FieldLabel>Cornea OD Tool Notes</FieldLabel>
            <CompactTextarea
              fieldPath="corneaOdNotes"
              value={data.corneaOdNotes}
              onChange={(v) => onChange({ ...data, corneaOdNotes: v })}
              placeholder="Corneal clearance / staining / quadrant observations (OD)..."
              disabled={readOnly}
              rows={2}
            />
          </div>
          <div>
            <FieldLabel>Cornea OS Tool Notes</FieldLabel>
            <CompactTextarea
              fieldPath="corneaOsNotes"
              value={data.corneaOsNotes}
              onChange={(v) => onChange({ ...data, corneaOsNotes: v })}
              placeholder="Corneal clearance / staining / quadrant observations (OS)..."
              disabled={readOnly}
              rows={2}
            />
          </div>
        </div>
      </FormSection>

      {/* 5. Final Impression & Plan */}
      <FormSection title="Impression, Final Adjustments & Advice">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <FieldLabel>Impression of the fit — OD</FieldLabel>
            <CompactTextarea fieldPath="impressionOfFitOd" value={data.impressionOfFitOd} onChange={(v) => onChange({ ...data, impressionOfFitOd: v })} disabled={readOnly} rows={2} />
          </div>
          <div>
            <FieldLabel>Impression of the fit — OS</FieldLabel>
            <CompactTextarea fieldPath="impressionOfFitOs" value={data.impressionOfFitOs} onChange={(v) => onChange({ ...data, impressionOfFitOs: v })} disabled={readOnly} rows={2} />
          </div>
          <div>
            <FieldLabel>Final Lens Parameters Adjustment — OD</FieldLabel>
            <CompactTextarea fieldPath="finalAdjustmentOd" value={data.finalAdjustmentOd} onChange={(v) => onChange({ ...data, finalAdjustmentOd: v })} disabled={readOnly} rows={2} />
          </div>
          <div>
            <FieldLabel>Final Lens Parameters Adjustment — OS</FieldLabel>
            <CompactTextarea fieldPath="finalAdjustmentOs" value={data.finalAdjustmentOs} onChange={(v) => onChange({ ...data, finalAdjustmentOs: v })} disabled={readOnly} rows={2} />
          </div>
          <div>
            <FieldLabel>Remarks — OD</FieldLabel>
            <CompactInput fieldPath="remarksOd" value={data.remarksOd} onChange={(v) => onChange({ ...data, remarksOd: v })} disabled={readOnly} />
          </div>
          <div>
            <FieldLabel>Remarks — OS</FieldLabel>
            <CompactInput fieldPath="remarksOs" value={data.remarksOs} onChange={(v) => onChange({ ...data, remarksOs: v })} disabled={readOnly} />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
          <div>
            <FieldLabel>Pre order training session</FieldLabel>
            <CompactTextarea fieldPath="preOrderTrainingSession" value={data.preOrderTrainingSession} onChange={(v) => onChange({ ...data, preOrderTrainingSession: v })} disabled={readOnly} rows={2} />
          </div>
          <div>
            <FieldLabel>Advice</FieldLabel>
            <CompactTextarea fieldPath="advice" value={data.advice} onChange={(v) => onChange({ ...data, advice: v })} disabled={readOnly} rows={2} />
          </div>
        </div>
      </FormSection>
    </div>
  );
}
