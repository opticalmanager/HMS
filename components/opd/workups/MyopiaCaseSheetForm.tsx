"use client";

import * as React from "react";
import type { MyopiaCaseSheetData } from "@/lib/validations/opd-workup";
import {
  FormSection,
  FieldLabel,
  CompactInput,
  CompactSelect,
  CompactTextarea,
  AddRowButton,
  RemoveRowButton,
  SPH_SUGGESTIONS,
  CYL_SUGGESTIONS,
  AXIS_SUGGESTIONS,
  ADD_SUGGESTIONS,
  PRISM_SUGGESTIONS,
  BASE_SUGGESTIONS,
} from "./ClinicalFormPrimitives";
import {
  ANTI_MYOPIA_STRATEGIES,
  PARENT_MYOPIA_OPTIONS,
  SIBLING_MYOPIA_OPTIONS,
  THORINGTON_OPTIONS,
  TIME_UNIT_OPTIONS,
  VA_OPTIONS,
  VIEWING_DISTANCE_OPTIONS,
  YES_NO_NA,
} from "@/lib/opd/workup-options";

interface MyopiaCaseSheetFormProps {
  data: MyopiaCaseSheetData;
  onChange: (next: MyopiaCaseSheetData) => void;
  readOnly?: boolean;
}

export function MyopiaCaseSheetForm({ data, onChange, readOnly }: MyopiaCaseSheetFormProps) {
  const addHistoricalPower = () => {
    onChange({
      ...data,
      historicalSpectaclePowers: [
        ...data.historicalSpectaclePowers,
        {
          id: `spec-${Date.now()}`,
          date: "",
          rightSph: "",
          rightCyl: "",
          rightAxis: "",
          rightRemarks: "",
          leftSph: "",
          leftCyl: "",
          leftAxis: "",
          leftRemarks: "",
        },
      ],
    });
  };

  const removeHistoricalPower = (id: string) => {
    onChange({
      ...data,
      historicalSpectaclePowers: data.historicalSpectaclePowers.filter((r) => r.id !== id),
    });
  };

  const addAxialLength = () => {
    onChange({
      ...data,
      axialLengthEntries: [
        ...data.axialLengthEntries,
        { id: `ax-${Date.now()}`, rightEye: "", leftEye: "", date: "", comments: "" },
      ],
    });
  };

  const removeAxialLength = (id: string) => {
    onChange({
      ...data,
      axialLengthEntries: data.axialLengthEntries.filter((r) => r.id !== id),
    });
  };

  return (
    <div className="space-y-3.5">
      {/* 1. Myopia History & Onset (proportional compact row) */}
      <FormSection title="Myopia" subtitle="Onset, spectacle history, and prior contact lens wear">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-start">
          <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <FieldLabel>Onset Age</FieldLabel>
              <CompactInput
                fieldPath="ageOfApparentOnsetYears"
                value={data.ageOfApparentOnsetYears}
                onChange={(v) => onChange({ ...data, ageOfApparentOnsetYears: v })}
                unit="yrs"
                placeholder="e.g. 8"
                disabled={readOnly}
              />
            </div>
            <div>
              <FieldLabel>Spectacles Since</FieldLabel>
              <CompactInput
                fieldPath="usingSpectaclesSinceYears"
                value={data.usingSpectaclesSinceYears}
                onChange={(v) => onChange({ ...data, usingSpectaclesSinceYears: v })}
                unit="yrs"
                placeholder="e.g. 3"
                disabled={readOnly}
              />
            </div>
            <div>
              <FieldLabel>Contact Lens</FieldLabel>
              <CompactInput
                fieldPath="usingContactLensYears"
                value={data.usingContactLensYears}
                onChange={(v) => onChange({ ...data, usingContactLensYears: v })}
                unit="yrs"
                placeholder="e.g. 0"
                disabled={readOnly}
              />
            </div>
          </div>
          <div className="lg:col-span-6">
            <FieldLabel>Clinical Notes</FieldLabel>
            <CompactTextarea
              fieldPath="notes"
              value={data.notes}
              onChange={(v) => onChange({ ...data, notes: v })}
              placeholder="Baseline progression notes, compliance, lifestyle factors..."
              disabled={readOnly}
              rows={2}
            />
          </div>
        </div>
      </FormSection>

      {/* 2. Spectacle Powers */}
      <FormSection
        title="Spectacle Powers"
        subtitle="Current refraction and longitudinal progression history"
        action={
          <AddRowButton
            label="Add Historical Power"
            onClick={addHistoricalPower}
            disabled={readOnly}
          />
        }
      >
        <div className="flex items-center gap-2 mb-1">
          <FieldLabel className="mb-0">Current Power Date:</FieldLabel>
          <CompactInput
            fieldPath="currentSpectaclePower.date"
            type="date"
            value={data.currentSpectaclePower.date}
            onChange={(v) =>
              onChange({
                ...data,
                currentSpectaclePower: { ...data.currentSpectaclePower, date: v },
              })
            }
            className="w-40"
            disabled={readOnly}
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border border-slate-300/80 rounded-lg overflow-hidden">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="text-left px-2.5 py-1.5 font-semibold w-24">Eye</th>
                <th className="text-left px-1.5 py-1.5 font-semibold w-20">Sph</th>
                <th className="text-left px-1.5 py-1.5 font-semibold w-20">Cyl</th>
                <th className="text-left px-1.5 py-1.5 font-semibold w-20">Axis</th>
                <th className="text-left px-1.5 py-1.5 font-semibold w-20">Prism</th>
                <th className="text-left px-1.5 py-1.5 font-semibold w-20">Base</th>
                <th className="text-left px-1.5 py-1.5 font-semibold w-20">BCVA</th>
                <th className="text-left px-1.5 py-1.5 font-semibold w-20">Add Near</th>
                <th className="text-left px-1.5 py-1.5 font-semibold min-w-[140px]">Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {(["rightEye", "leftEye"] as const).map((eyeKey) => {
                const label = eyeKey === "rightEye" ? "Right Eye" : "Left Eye";
                const row = data.currentSpectaclePower[eyeKey];
                const updateEye = (field: string, val: string) => {
                  onChange({
                    ...data,
                    currentSpectaclePower: {
                      ...data.currentSpectaclePower,
                      [eyeKey]: { ...row, [field]: val },
                    },
                  });
                };
                return (
                  <tr key={eyeKey}>
                    <td className="px-2.5 py-2 font-bold text-slate-800">{label}</td>
                    <td className="px-1.5 py-1.5"><CompactSelect compact fieldPath={`currentSpectaclePower.${eyeKey}.sph`} value={row.sph} onChange={(v) => updateEye("sph", v)} options={SPH_SUGGESTIONS} placeholder="Sph" disabled={readOnly} /></td>
                    <td className="px-1.5 py-1.5"><CompactSelect compact fieldPath={`currentSpectaclePower.${eyeKey}.cyl`} value={row.cyl} onChange={(v) => updateEye("cyl", v)} options={CYL_SUGGESTIONS} placeholder="Cyl" disabled={readOnly} /></td>
                    <td className="px-1.5 py-1.5"><CompactSelect compact fieldPath={`currentSpectaclePower.${eyeKey}.axis`} value={row.axis} onChange={(v) => updateEye("axis", v)} options={AXIS_SUGGESTIONS} placeholder="Axis" disabled={readOnly} /></td>
                    <td className="px-1.5 py-1.5"><CompactSelect compact fieldPath={`currentSpectaclePower.${eyeKey}.prism`} value={row.prism} onChange={(v) => updateEye("prism", v)} options={PRISM_SUGGESTIONS} placeholder="Prism" disabled={readOnly} /></td>
                    <td className="px-1.5 py-1.5"><CompactSelect compact fieldPath={`currentSpectaclePower.${eyeKey}.base`} value={row.base} onChange={(v) => updateEye("base", v)} options={BASE_SUGGESTIONS} placeholder="Base" disabled={readOnly} /></td>
                    <td className="px-1.5 py-1.5"><CompactSelect compact fieldPath={`currentSpectaclePower.${eyeKey}.bcva`} value={row.bcva} onChange={(v) => updateEye("bcva", v)} options={VA_OPTIONS} placeholder="BCVA" disabled={readOnly} /></td>
                    <td className="px-1.5 py-1.5"><CompactSelect compact fieldPath={`currentSpectaclePower.${eyeKey}.addNear`} value={row.addNear} onChange={(v) => updateEye("addNear", v)} options={ADD_SUGGESTIONS} placeholder="Add" disabled={readOnly} /></td>
                    <td className="px-1.5 py-1.5"><CompactInput fieldPath={`currentSpectaclePower.${eyeKey}.remarks`} value={row.remarks} onChange={(v) => updateEye("remarks", v)} disabled={readOnly} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Repeatable Historical Powers */}
        <div className="space-y-2 pt-2">
          {data.historicalSpectaclePowers.map((hist, idx) => (
            <div
              key={hist.id || idx}
              className="rounded-lg border border-slate-300/80 bg-slate-50/50 p-2.5 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-700">
                  Prior Prescription #{idx + 1}
                </span>
                <div className="flex items-center gap-2">
                  <CompactInput
                    fieldPath={`historicalSpectaclePowers.${idx}.date`}
                    type="date"
                    value={hist.date}
                    onChange={(v) => {
                      const next = [...data.historicalSpectaclePowers];
                      next[idx] = { ...hist, date: v };
                      onChange({ ...data, historicalSpectaclePowers: next });
                    }}
                    className="w-36"
                    disabled={readOnly}
                  />
                  {data.historicalSpectaclePowers.length > 1 && (
                    <RemoveRowButton
                      onClick={() => removeHistoricalPower(hist.id)}
                      disabled={readOnly}
                    />
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                <div className="grid grid-cols-[72px_72px_68px_1fr] gap-1.5 items-center">
                  <span className="text-[11px] font-semibold text-blue-700 col-span-4">Right Eye (OD)</span>
                  <CompactSelect compact fieldPath={`historicalSpectaclePowers.${idx}.rightSph`} placeholder="Sph" value={hist.rightSph} options={SPH_SUGGESTIONS} onChange={(v) => { const n = [...data.historicalSpectaclePowers]; n[idx] = { ...hist, rightSph: v }; onChange({ ...data, historicalSpectaclePowers: n }); }} disabled={readOnly} />
                  <CompactSelect compact fieldPath={`historicalSpectaclePowers.${idx}.rightCyl`} placeholder="Cyl" value={hist.rightCyl} options={CYL_SUGGESTIONS} onChange={(v) => { const n = [...data.historicalSpectaclePowers]; n[idx] = { ...hist, rightCyl: v }; onChange({ ...data, historicalSpectaclePowers: n }); }} disabled={readOnly} />
                  <CompactSelect compact fieldPath={`historicalSpectaclePowers.${idx}.rightAxis`} placeholder="Axis" value={hist.rightAxis} options={AXIS_SUGGESTIONS} onChange={(v) => { const n = [...data.historicalSpectaclePowers]; n[idx] = { ...hist, rightAxis: v }; onChange({ ...data, historicalSpectaclePowers: n }); }} disabled={readOnly} />
                  <CompactInput fieldPath={`historicalSpectaclePowers.${idx}.rightRemarks`} placeholder="Remarks" value={hist.rightRemarks} onChange={(v) => { const n = [...data.historicalSpectaclePowers]; n[idx] = { ...hist, rightRemarks: v }; onChange({ ...data, historicalSpectaclePowers: n }); }} disabled={readOnly} />
                </div>
                <div className="grid grid-cols-[72px_72px_68px_1fr] gap-1.5 items-center">
                  <span className="text-[11px] font-semibold text-emerald-700 col-span-4">Left Eye (OS)</span>
                  <CompactSelect compact fieldPath={`historicalSpectaclePowers.${idx}.leftSph`} placeholder="Sph" value={hist.leftSph} options={SPH_SUGGESTIONS} onChange={(v) => { const n = [...data.historicalSpectaclePowers]; n[idx] = { ...hist, leftSph: v }; onChange({ ...data, historicalSpectaclePowers: n }); }} disabled={readOnly} />
                  <CompactSelect compact fieldPath={`historicalSpectaclePowers.${idx}.leftCyl`} placeholder="Cyl" value={hist.leftCyl} options={CYL_SUGGESTIONS} onChange={(v) => { const n = [...data.historicalSpectaclePowers]; n[idx] = { ...hist, leftCyl: v }; onChange({ ...data, historicalSpectaclePowers: n }); }} disabled={readOnly} />
                  <CompactSelect compact fieldPath={`historicalSpectaclePowers.${idx}.leftAxis`} placeholder="Axis" value={hist.leftAxis} options={AXIS_SUGGESTIONS} onChange={(v) => { const n = [...data.historicalSpectaclePowers]; n[idx] = { ...hist, leftAxis: v }; onChange({ ...data, historicalSpectaclePowers: n }); }} disabled={readOnly} />
                  <CompactInput fieldPath={`historicalSpectaclePowers.${idx}.leftRemarks`} placeholder="Remarks" value={hist.leftRemarks} onChange={(v) => { const n = [...data.historicalSpectaclePowers]; n[idx] = { ...hist, leftRemarks: v }; onChange({ ...data, historicalSpectaclePowers: n }); }} disabled={readOnly} />
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
          <div>
            <FieldLabel>Using any anti-myopia strategy</FieldLabel>
            <CompactSelect
              fieldPath="antiMyopiaStrategy"
              value={data.antiMyopiaStrategy}
              onChange={(v) => onChange({ ...data, antiMyopiaStrategy: v })}
              options={ANTI_MYOPIA_STRATEGIES}
              disabled={readOnly}
            />
          </div>
          <div>
            <FieldLabel>Comments</FieldLabel>
            <CompactInput
              fieldPath="antiMyopiaComments"
              value={data.antiMyopiaComments}
              onChange={(v) => onChange({ ...data, antiMyopiaComments: v })}
              placeholder="Compliance, tolerance, start date..."
              disabled={readOnly}
            />
          </div>
        </div>
      </FormSection>

      {/* 3. Family History */}
      <FormSection title="Family History">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="space-y-2 rounded-lg border border-slate-300/80 p-3 bg-slate-50/40">
            <FieldLabel>Number of myopic parents</FieldLabel>
            <div className="grid grid-cols-[96px_1fr] gap-2">
              <CompactInput
                fieldPath="familyHistory.myopicParentsCount"
                placeholder="0, 1, 2"
                value={data.familyHistory.myopicParentsCount}
                onChange={(v) =>
                  onChange({
                    ...data,
                    familyHistory: { ...data.familyHistory, myopicParentsCount: v },
                  })
                }
                disabled={readOnly}
              />
              <CompactSelect
                fieldPath="familyHistory.myopicParentsType"
                value={data.familyHistory.myopicParentsType}
                onChange={(v) =>
                  onChange({
                    ...data,
                    familyHistory: { ...data.familyHistory, myopicParentsType: v },
                  })
                }
                options={PARENT_MYOPIA_OPTIONS}
                disabled={readOnly}
              />
            </div>
            <CompactInput
              fieldPath="familyHistory.myopicParentsNotes"
              placeholder="Parent refractive power / high myopia notes"
              value={data.familyHistory.myopicParentsNotes}
              onChange={(v) =>
                onChange({
                  ...data,
                  familyHistory: { ...data.familyHistory, myopicParentsNotes: v },
                })
              }
              disabled={readOnly}
            />
          </div>

          <div className="space-y-2 rounded-lg border border-slate-300/80 p-3 bg-slate-50/40">
            <FieldLabel>Number of Myopic siblings / cousins</FieldLabel>
            <div className="grid grid-cols-[96px_1fr] gap-2">
              <CompactInput
                fieldPath="familyHistory.myopicSiblingsCount"
                placeholder="Count"
                value={data.familyHistory.myopicSiblingsCount}
                onChange={(v) =>
                  onChange({
                    ...data,
                    familyHistory: { ...data.familyHistory, myopicSiblingsCount: v },
                  })
                }
                disabled={readOnly}
              />
              <CompactSelect
                fieldPath="familyHistory.myopicSiblingsType"
                value={data.familyHistory.myopicSiblingsType}
                onChange={(v) =>
                  onChange({
                    ...data,
                    familyHistory: { ...data.familyHistory, myopicSiblingsType: v },
                  })
                }
                options={SIBLING_MYOPIA_OPTIONS}
                disabled={readOnly}
              />
            </div>
            <CompactInput
              fieldPath="familyHistory.myopicSiblingsNotes"
              placeholder="Siblings / cousins details"
              value={data.familyHistory.myopicSiblingsNotes}
              onChange={(v) =>
                onChange({
                  ...data,
                  familyHistory: { ...data.familyHistory, myopicSiblingsNotes: v },
                })
              }
              disabled={readOnly}
            />
          </div>
        </div>
      </FormSection>

      {/* 4. Environmental / Lifestyle Conditions */}
      <FormSection title="Environmental / Lifestyle Conditions">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {/* Time Spent Outdoors */}
          <div className="rounded-lg border border-slate-300/80 p-3 space-y-2 bg-slate-50/40">
            <FieldLabel className="text-slate-800">Time Spent Outdoors</FieldLabel>
            <div className="grid grid-cols-[84px_92px_1fr] gap-1.5 items-center">
              <CompactInput
                fieldPath="lifestyle.outdoorWeekdaysValue"
                placeholder="Weekdays"
                value={data.lifestyle.outdoorWeekdaysValue}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, outdoorWeekdaysValue: v } })}
                disabled={readOnly}
              />
              <CompactSelect
                fieldPath="lifestyle.outdoorWeekdaysUnit"
                value={data.lifestyle.outdoorWeekdaysUnit}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, outdoorWeekdaysUnit: v } })}
                options={TIME_UNIT_OPTIONS}
                disabled={readOnly}
              />
              <CompactInput
                fieldPath="lifestyle.outdoorWeekdaysNotes"
                placeholder="Notes (weekdays)"
                value={data.lifestyle.outdoorWeekdaysNotes}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, outdoorWeekdaysNotes: v } })}
                disabled={readOnly}
              />
            </div>
            <div className="grid grid-cols-[84px_92px_1fr] gap-1.5 items-center">
              <CompactInput
                fieldPath="lifestyle.outdoorWeekendsValue"
                placeholder="Weekends"
                value={data.lifestyle.outdoorWeekendsValue}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, outdoorWeekendsValue: v } })}
                disabled={readOnly}
              />
              <CompactSelect
                fieldPath="lifestyle.outdoorWeekendsUnit"
                value={data.lifestyle.outdoorWeekendsUnit}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, outdoorWeekendsUnit: v } })}
                options={TIME_UNIT_OPTIONS}
                disabled={readOnly}
              />
              <CompactInput
                fieldPath="lifestyle.outdoorWeekendsNotes"
                placeholder="Notes (weekends)"
                value={data.lifestyle.outdoorWeekendsNotes}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, outdoorWeekendsNotes: v } })}
                disabled={readOnly}
              />
            </div>
          </div>

          {/* Total Near Work */}
          <div className="rounded-lg border border-slate-300/80 p-3 space-y-2 bg-slate-50/40">
            <FieldLabel className="text-slate-800">Total Near Work</FieldLabel>
            <div className="grid grid-cols-[84px_92px_1fr] gap-1.5 items-center">
              <CompactInput
                fieldPath="lifestyle.nearWorkWeekdaysValue"
                placeholder="Weekdays"
                value={data.lifestyle.nearWorkWeekdaysValue}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, nearWorkWeekdaysValue: v } })}
                disabled={readOnly}
              />
              <CompactSelect
                fieldPath="lifestyle.nearWorkWeekdaysUnit"
                value={data.lifestyle.nearWorkWeekdaysUnit}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, nearWorkWeekdaysUnit: v } })}
                options={TIME_UNIT_OPTIONS}
                disabled={readOnly}
              />
              <CompactInput
                fieldPath="lifestyle.nearWorkWeekdaysNotes"
                placeholder="Notes (weekdays)"
                value={data.lifestyle.nearWorkWeekdaysNotes}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, nearWorkWeekdaysNotes: v } })}
                disabled={readOnly}
              />
            </div>
            <div className="grid grid-cols-[84px_92px_1fr] gap-1.5 items-center">
              <CompactInput
                fieldPath="lifestyle.nearWorkWeekendsValue"
                placeholder="Weekends"
                value={data.lifestyle.nearWorkWeekendsValue}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, nearWorkWeekendsValue: v } })}
                disabled={readOnly}
              />
              <CompactSelect
                fieldPath="lifestyle.nearWorkWeekendsUnit"
                value={data.lifestyle.nearWorkWeekendsUnit}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, nearWorkWeekendsUnit: v } })}
                options={TIME_UNIT_OPTIONS}
                disabled={readOnly}
              />
              <CompactInput
                fieldPath="lifestyle.nearWorkWeekendsNotes"
                placeholder="Notes (weekends)"
                value={data.lifestyle.nearWorkWeekendsNotes}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, nearWorkWeekendsNotes: v } })}
                disabled={readOnly}
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div>
            <FieldLabel>Viewing Distance</FieldLabel>
            <div className="flex gap-1.5">
              <CompactSelect
                fieldPath="lifestyle.viewingDistanceType"
                value={data.lifestyle.viewingDistanceType}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, viewingDistanceType: v } })}
                options={VIEWING_DISTANCE_OPTIONS}
                disabled={readOnly}
              />
              <CompactInput
                fieldPath="lifestyle.viewingDistanceCm"
                value={data.lifestyle.viewingDistanceCm}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, viewingDistanceCm: v } })}
                unit="cm"
                className="w-24 shrink-0"
                disabled={readOnly}
              />
            </div>
          </div>
          <div>
            <FieldLabel>Hobby of Reading</FieldLabel>
            <CompactSelect
              fieldPath="lifestyle.hobbyOfReading"
              value={data.lifestyle.hobbyOfReading}
              onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, hobbyOfReading: v } })}
              options={YES_NO_NA}
              disabled={readOnly}
            />
          </div>
          <div>
            <FieldLabel>Reads/writes before going to bed?</FieldLabel>
            <CompactSelect
              fieldPath="lifestyle.readsWritesBeforeBed"
              value={data.lifestyle.readsWritesBeforeBed}
              onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, readsWritesBeforeBed: v } })}
              options={YES_NO_NA}
              disabled={readOnly}
            />
          </div>
          <div>
            <FieldLabel>Uses smartphone before sleeping?</FieldLabel>
            <CompactSelect
              fieldPath="lifestyle.usesSmartphoneBeforeSleep"
              value={data.lifestyle.usesSmartphoneBeforeSleep}
              onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, usesSmartphoneBeforeSleep: v } })}
              options={YES_NO_NA}
              disabled={readOnly}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="md:col-span-2">
            <FieldLabel>Sleep Quality</FieldLabel>
            <CompactInput
              fieldPath="lifestyle.sleepQuality"
              value={data.lifestyle.sleepQuality}
              onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, sleepQuality: v } })}
              placeholder="Hours of sleep, interruptions, bedtime..."
              disabled={readOnly}
            />
          </div>
          <div>
            <FieldLabel>Is bed light &apos;ON&apos; while sleeping?</FieldLabel>
            <CompactSelect
              fieldPath="lifestyle.bedLightOnWhileSleeping"
              value={data.lifestyle.bedLightOnWhileSleeping}
              onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, bedLightOnWhileSleeping: v } })}
              options={YES_NO_NA}
              disabled={readOnly}
            />
          </div>
        </div>
      </FormSection>

      {/* 5. Axial Length & Relative Peripheral Refraction */}
      <FormSection
        title="Axial Length (mm) & Relative Peripheral Refraction"
        action={<AddRowButton label="Add Biometry" onClick={addAxialLength} disabled={readOnly} />}
      >
        <div className="space-y-2">
          {data.axialLengthEntries.map((row, idx) => (
            <div key={row.id || idx} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[96px_96px_148px_1fr_34px] gap-2 items-end">
              <div>
                <FieldLabel>Right Eye</FieldLabel>
                <CompactInput
                  fieldPath={`axialLengthEntries.${idx}.rightEye`}
                  value={row.rightEye}
                  onChange={(v) => { const n = [...data.axialLengthEntries]; n[idx] = { ...row, rightEye: v }; onChange({ ...data, axialLengthEntries: n }); }}
                  unit="mm"
                  disabled={readOnly}
                />
              </div>
              <div>
                <FieldLabel>Left Eye</FieldLabel>
                <CompactInput
                  fieldPath={`axialLengthEntries.${idx}.leftEye`}
                  value={row.leftEye}
                  onChange={(v) => { const n = [...data.axialLengthEntries]; n[idx] = { ...row, leftEye: v }; onChange({ ...data, axialLengthEntries: n }); }}
                  unit="mm"
                  disabled={readOnly}
                />
              </div>
              <div>
                <FieldLabel>Date</FieldLabel>
                <CompactInput
                  fieldPath={`axialLengthEntries.${idx}.date`}
                  type="date"
                  value={row.date}
                  onChange={(v) => { const n = [...data.axialLengthEntries]; n[idx] = { ...row, date: v }; onChange({ ...data, axialLengthEntries: n }); }}
                  disabled={readOnly}
                />
              </div>
              <div>
                <FieldLabel>Comments</FieldLabel>
                <CompactInput
                  fieldPath={`axialLengthEntries.${idx}.comments`}
                  value={row.comments}
                  onChange={(v) => { const n = [...data.axialLengthEntries]; n[idx] = { ...row, comments: v }; onChange({ ...data, axialLengthEntries: n }); }}
                  disabled={readOnly}
                />
              </div>
              <div className="flex justify-center pb-0.5">
                {data.axialLengthEntries.length > 1 && (
                  <RemoveRowButton onClick={() => removeAxialLength(row.id)} disabled={readOnly} />
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
          <div>
            <FieldLabel>Temporal Meridian — Right Eye / Left Eye</FieldLabel>
            <div className="grid grid-cols-2 gap-2">
              <CompactInput
                fieldPath="relativePeripheralRefraction.temporalRight"
                placeholder="Right Eye"
                value={data.relativePeripheralRefraction.temporalRight}
                onChange={(v) =>
                  onChange({
                    ...data,
                    relativePeripheralRefraction: { ...data.relativePeripheralRefraction, temporalRight: v },
                  })
                }
                disabled={readOnly}
              />
              <CompactInput
                fieldPath="relativePeripheralRefraction.temporalLeft"
                placeholder="Left Eye"
                value={data.relativePeripheralRefraction.temporalLeft}
                onChange={(v) =>
                  onChange({
                    ...data,
                    relativePeripheralRefraction: { ...data.relativePeripheralRefraction, temporalLeft: v },
                  })
                }
                disabled={readOnly}
              />
            </div>
          </div>
          <div>
            <FieldLabel>Nasal Meridian — Right Eye / Left Eye</FieldLabel>
            <div className="grid grid-cols-2 gap-2">
              <CompactInput
                fieldPath="relativePeripheralRefraction.nasalRight"
                placeholder="Right Eye"
                value={data.relativePeripheralRefraction.nasalRight}
                onChange={(v) =>
                  onChange({
                    ...data,
                    relativePeripheralRefraction: { ...data.relativePeripheralRefraction, nasalRight: v },
                  })
                }
                disabled={readOnly}
              />
              <CompactInput
                fieldPath="relativePeripheralRefraction.nasalLeft"
                placeholder="Left Eye"
                value={data.relativePeripheralRefraction.nasalLeft}
                onChange={(v) =>
                  onChange({
                    ...data,
                    relativePeripheralRefraction: { ...data.relativePeripheralRefraction, nasalLeft: v },
                  })
                }
                disabled={readOnly}
              />
            </div>
          </div>
        </div>
      </FormSection>

      {/* 6. Others (Thorington Method) */}
      <FormSection title="Others (Accommodation & Phoria — Thorington Method)">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <FieldLabel>Lead/Lag of Accommodation (D)</FieldLabel>
            <div className="grid grid-cols-[1fr_84px] gap-1.5">
              <CompactSelect
                fieldPath="others.leadLagType"
                value={data.others.leadLagType}
                onChange={(v) => onChange({ ...data, others: { ...data.others, leadLagType: v } })}
                options={THORINGTON_OPTIONS}
                disabled={readOnly}
              />
              <CompactInput
                fieldPath="others.leadLagValue"
                placeholder="+/- D"
                value={data.others.leadLagValue}
                onChange={(v) => onChange({ ...data, others: { ...data.others, leadLagValue: v } })}
                unit="D"
                disabled={readOnly}
              />
            </div>
            <CompactInput
              fieldPath="others.leadLagNotes"
              className="mt-1.5"
              placeholder="Notes"
              value={data.others.leadLagNotes}
              onChange={(v) => onChange({ ...data, others: { ...data.others, leadLagNotes: v } })}
              disabled={readOnly}
            />
          </div>

          <div>
            <FieldLabel>Phoria status Distance (PD)</FieldLabel>
            <CompactSelect
              fieldPath="others.phoriaDistanceType"
              value={data.others.phoriaDistanceType}
              onChange={(v) => onChange({ ...data, others: { ...data.others, phoriaDistanceType: v } })}
              options={THORINGTON_OPTIONS}
              disabled={readOnly}
            />
            <CompactInput
              fieldPath="others.phoriaDistanceNotes"
              className="mt-1.5"
              placeholder="Notes"
              value={data.others.phoriaDistanceNotes}
              onChange={(v) => onChange({ ...data, others: { ...data.others, phoriaDistanceNotes: v } })}
              disabled={readOnly}
            />
          </div>

          <div>
            <FieldLabel>Phoria status Near (PD)</FieldLabel>
            <CompactSelect
              fieldPath="others.phoriaNearType"
              value={data.others.phoriaNearType}
              onChange={(v) => onChange({ ...data, others: { ...data.others, phoriaNearType: v } })}
              options={THORINGTON_OPTIONS}
              disabled={readOnly}
            />
            <CompactInput
              fieldPath="others.phoriaNearNotes"
              className="mt-1.5"
              placeholder="Notes"
              value={data.others.phoriaNearNotes}
              onChange={(v) => onChange({ ...data, others: { ...data.others, phoriaNearNotes: v } })}
              disabled={readOnly}
            />
          </div>
        </div>

        <div>
          <FieldLabel>Miscellaneous</FieldLabel>
          <CompactTextarea
            fieldPath="others.miscellaneous"
            value={data.others.miscellaneous}
            onChange={(v) => onChange({ ...data, others: { ...data.others, miscellaneous: v } })}
            disabled={readOnly}
            rows={2}
          />
        </div>
      </FormSection>
    </div>
  );
}
