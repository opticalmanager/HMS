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
  VA_OPTIONS,
  SPH_SUGGESTIONS,
  CYL_SUGGESTIONS,
  AXIS_SUGGESTIONS,
  ADD_SUGGESTIONS,
  PRISM_SUGGESTIONS,
  BASE_SUGGESTIONS,
} from "./ClinicalFormPrimitives";

interface MyopiaCaseSheetFormProps {
  data: MyopiaCaseSheetData;
  onChange: (next: MyopiaCaseSheetData) => void;
  readOnly?: boolean;
}

const ANTI_MYOPIA_STRATEGIES = [
  "None",
  "Low-Dose Atropine (0.01% / 0.05%)",
  "DIMS / Defocus Spectacle Lenses (Miyosmart / Stellest)",
  "Orthokeratology (Ortho-K)",
  "Multifocal Soft Contact Lenses",
  "Combination Therapy",
];
const YES_NO_NA = ["Yes", "No", "Occasional"];
const PARENT_MYOPIA_OPTIONS = ["None", "Mother Only", "Father Only", "Both Parents", "Unknown"];
const TIME_UNIT_OPTIONS = ["Hours", "Minutes"];
const VIEWING_DISTANCE_OPTIONS = ["< 20 cm (Very Close)", "20 - 30 cm", "30 - 40 cm (Normal)", "> 40 cm"];
const THORINGTON_OPTIONS = ["Orthophoria", "Esophoria", "Exophoria", "Lead", "Lag", "Not Tested"];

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
      {/* 1. Myopia History & Onset */}
      <FormSection title="Myopia" subtitle="Onset, spectacle history, and prior contact lens wear">
        <div>
          <FieldLabel>Notes</FieldLabel>
          <CompactTextarea
            fieldPath="notes"
            value={data.notes}
            onChange={(v) => onChange({ ...data, notes: v })}
            placeholder="Baseline clinical notes..."
            disabled={readOnly}
            rows={2}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <FieldLabel>Age of apparent onset of Myopia</FieldLabel>
            <CompactInput
              fieldPath="ageOfApparentOnsetYears"
              value={data.ageOfApparentOnsetYears}
              onChange={(v) => onChange({ ...data, ageOfApparentOnsetYears: v })}
              unit="yrs"
              disabled={readOnly}
            />
          </div>
          <div>
            <FieldLabel>Using Spectacles Since</FieldLabel>
            <CompactInput
              value={data.usingSpectaclesSinceYears}
              onChange={(v) => onChange({ ...data, usingSpectaclesSinceYears: v })}
              unit="yrs"
              disabled={readOnly}
            />
          </div>
          <div>
            <FieldLabel>Using Contact Lens</FieldLabel>
            <CompactInput
              value={data.usingContactLensYears}
              onChange={(v) => onChange({ ...data, usingContactLensYears: v })}
              unit="yrs"
              disabled={readOnly}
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
                <th className="text-left px-2.5 py-2 font-semibold w-24">Eye</th>
                <th className="text-left px-2 py-2 font-semibold">Sph</th>
                <th className="text-left px-2 py-2 font-semibold">Cyl</th>
                <th className="text-left px-2 py-2 font-semibold">Axis</th>
                <th className="text-left px-2 py-2 font-semibold">Prism</th>
                <th className="text-left px-2 py-2 font-semibold">Base</th>
                <th className="text-left px-2 py-2 font-semibold">BCVA</th>
                <th className="text-left px-2 py-2 font-semibold">Add Near</th>
                <th className="text-left px-2 py-2 font-semibold">Remarks</th>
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
                    <td className="px-1.5 py-1.5"><CompactSelect compact value={row.sph} onChange={(v) => updateEye("sph", v)} options={SPH_SUGGESTIONS} placeholder="Sph" disabled={readOnly} /></td>
                    <td className="px-1.5 py-1.5"><CompactSelect compact value={row.cyl} onChange={(v) => updateEye("cyl", v)} options={CYL_SUGGESTIONS} placeholder="Cyl" disabled={readOnly} /></td>
                    <td className="px-1.5 py-1.5"><CompactSelect compact value={row.axis} onChange={(v) => updateEye("axis", v)} options={AXIS_SUGGESTIONS} placeholder="Axis" disabled={readOnly} /></td>
                    <td className="px-1.5 py-1.5"><CompactSelect compact value={row.prism} onChange={(v) => updateEye("prism", v)} options={PRISM_SUGGESTIONS} placeholder="Prism" disabled={readOnly} /></td>
                    <td className="px-1.5 py-1.5"><CompactSelect compact value={row.base} onChange={(v) => updateEye("base", v)} options={BASE_SUGGESTIONS} placeholder="Base" disabled={readOnly} /></td>
                    <td className="px-1.5 py-1.5"><CompactSelect compact value={row.bcva} onChange={(v) => updateEye("bcva", v)} options={VA_OPTIONS} placeholder="BCVA" disabled={readOnly} /></td>
                    <td className="px-1.5 py-1.5"><CompactSelect compact value={row.addNear} onChange={(v) => updateEye("addNear", v)} options={ADD_SUGGESTIONS} placeholder="Add" disabled={readOnly} /></td>
                    <td className="px-1.5 py-1.5"><CompactInput value={row.remarks} onChange={(v) => updateEye("remarks", v)} disabled={readOnly} /></td>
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
                <div className="grid grid-cols-4 gap-1.5 items-center">
                  <span className="text-[11px] font-semibold text-blue-700 col-span-4">Right Eye (OD)</span>
                  <CompactSelect compact placeholder="Sph" value={hist.rightSph} options={SPH_SUGGESTIONS} onChange={(v) => { const n = [...data.historicalSpectaclePowers]; n[idx] = { ...hist, rightSph: v }; onChange({ ...data, historicalSpectaclePowers: n }); }} disabled={readOnly} />
                  <CompactSelect compact placeholder="Cyl" value={hist.rightCyl} options={CYL_SUGGESTIONS} onChange={(v) => { const n = [...data.historicalSpectaclePowers]; n[idx] = { ...hist, rightCyl: v }; onChange({ ...data, historicalSpectaclePowers: n }); }} disabled={readOnly} />
                  <CompactSelect compact placeholder="Axis" value={hist.rightAxis} options={AXIS_SUGGESTIONS} onChange={(v) => { const n = [...data.historicalSpectaclePowers]; n[idx] = { ...hist, rightAxis: v }; onChange({ ...data, historicalSpectaclePowers: n }); }} disabled={readOnly} />
                  <CompactInput placeholder="Remarks" value={hist.rightRemarks} onChange={(v) => { const n = [...data.historicalSpectaclePowers]; n[idx] = { ...hist, rightRemarks: v }; onChange({ ...data, historicalSpectaclePowers: n }); }} disabled={readOnly} />
                </div>
                <div className="grid grid-cols-4 gap-1.5 items-center">
                  <span className="text-[11px] font-semibold text-indigo-700 col-span-4">Left Eye (OS)</span>
                  <CompactSelect compact placeholder="Sph" value={hist.leftSph} options={SPH_SUGGESTIONS} onChange={(v) => { const n = [...data.historicalSpectaclePowers]; n[idx] = { ...hist, leftSph: v }; onChange({ ...data, historicalSpectaclePowers: n }); }} disabled={readOnly} />
                  <CompactSelect compact placeholder="Cyl" value={hist.leftCyl} options={CYL_SUGGESTIONS} onChange={(v) => { const n = [...data.historicalSpectaclePowers]; n[idx] = { ...hist, leftCyl: v }; onChange({ ...data, historicalSpectaclePowers: n }); }} disabled={readOnly} />
                  <CompactSelect compact placeholder="Axis" value={hist.leftAxis} options={AXIS_SUGGESTIONS} onChange={(v) => { const n = [...data.historicalSpectaclePowers]; n[idx] = { ...hist, leftAxis: v }; onChange({ ...data, historicalSpectaclePowers: n }); }} disabled={readOnly} />
                  <CompactInput placeholder="Remarks" value={hist.leftRemarks} onChange={(v) => { const n = [...data.historicalSpectaclePowers]; n[idx] = { ...hist, leftRemarks: v }; onChange({ ...data, historicalSpectaclePowers: n }); }} disabled={readOnly} />
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
          <div>
            <FieldLabel>Using any anti-myopia strategy</FieldLabel>
            <CompactSelect
              value={data.antiMyopiaStrategy}
              onChange={(v) => onChange({ ...data, antiMyopiaStrategy: v })}
              options={ANTI_MYOPIA_STRATEGIES}
              disabled={readOnly}
            />
          </div>
          <div>
            <FieldLabel>Comments</FieldLabel>
            <CompactInput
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
            <div className="grid grid-cols-2 gap-2">
              <CompactInput
                placeholder="Count (0, 1, 2)"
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
            <div className="grid grid-cols-2 gap-2">
              <CompactInput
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
                value={data.familyHistory.myopicSiblingsType}
                onChange={(v) =>
                  onChange({
                    ...data,
                    familyHistory: { ...data.familyHistory, myopicSiblingsType: v },
                  })
                }
                options={["Siblings", "Cousins", "Both", "None"]}
                disabled={readOnly}
              />
            </div>
            <CompactInput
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
            <div className="grid grid-cols-3 gap-2 items-center">
              <CompactInput
                placeholder="Weekdays"
                value={data.lifestyle.outdoorWeekdaysValue}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, outdoorWeekdaysValue: v } })}
                disabled={readOnly}
              />
              <CompactSelect
                value={data.lifestyle.outdoorWeekdaysUnit}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, outdoorWeekdaysUnit: v } })}
                options={TIME_UNIT_OPTIONS}
                disabled={readOnly}
              />
              <CompactInput
                placeholder="Notes (weekdays)"
                value={data.lifestyle.outdoorWeekdaysNotes}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, outdoorWeekdaysNotes: v } })}
                disabled={readOnly}
              />
            </div>
            <div className="grid grid-cols-3 gap-2 items-center">
              <CompactInput
                placeholder="Weekends"
                value={data.lifestyle.outdoorWeekendsValue}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, outdoorWeekendsValue: v } })}
                disabled={readOnly}
              />
              <CompactSelect
                value={data.lifestyle.outdoorWeekendsUnit}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, outdoorWeekendsUnit: v } })}
                options={TIME_UNIT_OPTIONS}
                disabled={readOnly}
              />
              <CompactInput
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
            <div className="grid grid-cols-3 gap-2 items-center">
              <CompactInput
                placeholder="Weekdays"
                value={data.lifestyle.nearWorkWeekdaysValue}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, nearWorkWeekdaysValue: v } })}
                disabled={readOnly}
              />
              <CompactSelect
                value={data.lifestyle.nearWorkWeekdaysUnit}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, nearWorkWeekdaysUnit: v } })}
                options={TIME_UNIT_OPTIONS}
                disabled={readOnly}
              />
              <CompactInput
                placeholder="Notes (weekdays)"
                value={data.lifestyle.nearWorkWeekdaysNotes}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, nearWorkWeekdaysNotes: v } })}
                disabled={readOnly}
              />
            </div>
            <div className="grid grid-cols-3 gap-2 items-center">
              <CompactInput
                placeholder="Weekends"
                value={data.lifestyle.nearWorkWeekendsValue}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, nearWorkWeekendsValue: v } })}
                disabled={readOnly}
              />
              <CompactSelect
                value={data.lifestyle.nearWorkWeekendsUnit}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, nearWorkWeekendsUnit: v } })}
                options={TIME_UNIT_OPTIONS}
                disabled={readOnly}
              />
              <CompactInput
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
                value={data.lifestyle.viewingDistanceType}
                onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, viewingDistanceType: v } })}
                options={VIEWING_DISTANCE_OPTIONS}
                disabled={readOnly}
              />
              <CompactInput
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
              value={data.lifestyle.hobbyOfReading}
              onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, hobbyOfReading: v } })}
              options={YES_NO_NA}
              disabled={readOnly}
            />
          </div>
          <div>
            <FieldLabel>Reads/writes before going to bed?</FieldLabel>
            <CompactSelect
              value={data.lifestyle.readsWritesBeforeBed}
              onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, readsWritesBeforeBed: v } })}
              options={YES_NO_NA}
              disabled={readOnly}
            />
          </div>
          <div>
            <FieldLabel>Uses smartphone before sleeping?</FieldLabel>
            <CompactSelect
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
              value={data.lifestyle.sleepQuality}
              onChange={(v) => onChange({ ...data, lifestyle: { ...data.lifestyle, sleepQuality: v } })}
              placeholder="Hours of sleep, interruptions, bedtime..."
              disabled={readOnly}
            />
          </div>
          <div>
            <FieldLabel>Is bed light &apos;ON&apos; while sleeping?</FieldLabel>
            <CompactSelect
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
            <div key={row.id || idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
              <div className="sm:col-span-2">
                <FieldLabel>Right Eye (mm)</FieldLabel>
                <CompactInput
                  value={row.rightEye}
                  onChange={(v) => { const n = [...data.axialLengthEntries]; n[idx] = { ...row, rightEye: v }; onChange({ ...data, axialLengthEntries: n }); }}
                  unit="mm"
                  disabled={readOnly}
                />
              </div>
              <div className="sm:col-span-2">
                <FieldLabel>Left Eye (mm)</FieldLabel>
                <CompactInput
                  value={row.leftEye}
                  onChange={(v) => { const n = [...data.axialLengthEntries]; n[idx] = { ...row, leftEye: v }; onChange({ ...data, axialLengthEntries: n }); }}
                  unit="mm"
                  disabled={readOnly}
                />
              </div>
              <div className="sm:col-span-3">
                <FieldLabel>Date</FieldLabel>
                <CompactInput
                  type="date"
                  value={row.date}
                  onChange={(v) => { const n = [...data.axialLengthEntries]; n[idx] = { ...row, date: v }; onChange({ ...data, axialLengthEntries: n }); }}
                  disabled={readOnly}
                />
              </div>
              <div className="sm:col-span-4">
                <FieldLabel>Comments</FieldLabel>
                <CompactInput
                  value={row.comments}
                  onChange={(v) => { const n = [...data.axialLengthEntries]; n[idx] = { ...row, comments: v }; onChange({ ...data, axialLengthEntries: n }); }}
                  disabled={readOnly}
                />
              </div>
              <div className="sm:col-span-1 flex justify-end pb-1">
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
            <div className="grid grid-cols-2 gap-1.5">
              <CompactSelect
                value={data.others.leadLagType}
                onChange={(v) => onChange({ ...data, others: { ...data.others, leadLagType: v } })}
                options={THORINGTON_OPTIONS}
                disabled={readOnly}
              />
              <CompactInput
                placeholder="+/- D"
                value={data.others.leadLagValue}
                onChange={(v) => onChange({ ...data, others: { ...data.others, leadLagValue: v } })}
                unit="D"
                disabled={readOnly}
              />
            </div>
            <CompactInput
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
              value={data.others.phoriaDistanceType}
              onChange={(v) => onChange({ ...data, others: { ...data.others, phoriaDistanceType: v } })}
              options={THORINGTON_OPTIONS}
              disabled={readOnly}
            />
            <CompactInput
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
              value={data.others.phoriaNearType}
              onChange={(v) => onChange({ ...data, others: { ...data.others, phoriaNearType: v } })}
              options={THORINGTON_OPTIONS}
              disabled={readOnly}
            />
            <CompactInput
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
