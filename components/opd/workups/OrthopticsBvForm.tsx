"use client";

import * as React from "react";
import type { OrthopticsBvData } from "@/lib/validations/opd-workup";
import {
  FormSection,
  FieldLabel,
  CompactInput,
  CompactSelect,
  CompactTextarea,
  EyeColumnHeader,
  AddRowButton,
  RemoveRowButton,
  SPH_SUGGESTIONS,
  CYL_SUGGESTIONS,
  AXIS_SUGGESTIONS,
} from "./ClinicalFormPrimitives";
import {
  NEAR_VA_OPTIONS,
  NPA_METHOD_OPTIONS,
  NPC_TARGET_OPTIONS,
  PRISM_BAR_OPTIONS,
  RETINOSCOPY_METHOD_OPTIONS,
  VA_OPTIONS,
} from "@/lib/opd/workup-options";

interface OrthopticsBvFormProps {
  data: OrthopticsBvData;
  onChange: (next: OrthopticsBvData) => void;
  readOnly?: boolean;
}

export function OrthopticsBvForm({ data, onChange, readOnly }: OrthopticsBvFormProps) {
  const addRetinoscopy = () => {
    onChange({
      ...data,
      retinoscopyEntries: [
        ...data.retinoscopyEntries,
        {
          id: `ret-${Date.now()}`,
          rightEye: { top: "", bottom: "", left: "", right: "", method: "", sph: "", cyl: "", axis: "", notes: "" },
          leftEye: { top: "", bottom: "", left: "", right: "", method: "", sph: "", cyl: "", axis: "", notes: "" },
        },
      ],
    });
  };

  const removeRetinoscopy = (id: string) => {
    onChange({
      ...data,
      retinoscopyEntries: data.retinoscopyEntries.filter((e) => e.id !== id),
    });
  };

  const updateRetinoscopyEye = (
    idx: number,
    eye: "rightEye" | "leftEye",
    field: string,
    val: string
  ) => {
    const next = [...data.retinoscopyEntries];
    next[idx] = {
      ...next[idx],
      [eye]: { ...next[idx][eye], [field]: val },
    };
    onChange({ ...data, retinoscopyEntries: next });
  };

  return (
    <div className="space-y-3.5">
      {/* 1. Chief Complaints & Visual Acuity (compact proportional row) */}
      <FormSection
        title="Orthoptics & Vision Therapy Work Sheet"
        subtitle="Chief complaints and distance / near BCVA"
      >
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-2.5 items-start">
          <div className="xl:col-span-5">
            <FieldLabel>Chief Complaints</FieldLabel>
            <CompactTextarea
              fieldPath="chiefComplaints"
              value={data.chiefComplaints}
              onChange={(val) => onChange({ ...data, chiefComplaints: val })}
              placeholder="Asthenopia, headache, diplopia, blur at near, suppression..."
              disabled={readOnly}
              rows={2}
            />
          </div>

          <div className="xl:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="rounded-lg border border-slate-300 bg-slate-50/60 p-2">
              <FieldLabel className="text-slate-800 mb-1.5">Dist BCVA</FieldLabel>
              <div className="grid grid-cols-3 gap-1.5">
                <div>
                  <FieldLabel className="text-[10px] text-blue-700 mb-0.5">OD</FieldLabel>
                  <CompactSelect
                    compact
                    fieldPath="distanceBcva.right"
                    value={data.distanceBcva.right}
                    onChange={(v) => onChange({ ...data, distanceBcva: { ...data.distanceBcva, right: v } })}
                    options={VA_OPTIONS}
                    placeholder="6/6"
                    disabled={readOnly}
                  />
                </div>
                <div>
                  <FieldLabel className="text-[10px] text-emerald-700 mb-0.5">OS</FieldLabel>
                  <CompactSelect
                    compact
                    fieldPath="distanceBcva.left"
                    value={data.distanceBcva.left}
                    onChange={(v) => onChange({ ...data, distanceBcva: { ...data.distanceBcva, left: v } })}
                    options={VA_OPTIONS}
                    placeholder="6/6"
                    disabled={readOnly}
                  />
                </div>
                <div>
                  <FieldLabel className="text-[10px] text-slate-600 mb-0.5">OU</FieldLabel>
                  <CompactSelect
                    compact
                    fieldPath="distanceBcva.both"
                    value={data.distanceBcva.both}
                    onChange={(v) => onChange({ ...data, distanceBcva: { ...data.distanceBcva, both: v } })}
                    options={VA_OPTIONS}
                    placeholder="6/6"
                    disabled={readOnly}
                  />
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-slate-300 bg-slate-50/60 p-2">
              <FieldLabel className="text-slate-800 mb-1.5">Near BCVA</FieldLabel>
              <div className="grid grid-cols-3 gap-1.5">
                <div>
                  <FieldLabel className="text-[10px] text-blue-700 mb-0.5">OD</FieldLabel>
                  <CompactSelect
                    compact
                    fieldPath="nearBcva.right"
                    value={data.nearBcva.right}
                    onChange={(v) => onChange({ ...data, nearBcva: { ...data.nearBcva, right: v } })}
                    options={NEAR_VA_OPTIONS}
                    placeholder="N6"
                    disabled={readOnly}
                  />
                </div>
                <div>
                  <FieldLabel className="text-[10px] text-emerald-700 mb-0.5">OS</FieldLabel>
                  <CompactSelect
                    compact
                    fieldPath="nearBcva.left"
                    value={data.nearBcva.left}
                    onChange={(v) => onChange({ ...data, nearBcva: { ...data.nearBcva, left: v } })}
                    options={NEAR_VA_OPTIONS}
                    placeholder="N6"
                    disabled={readOnly}
                  />
                </div>
                <div>
                  <FieldLabel className="text-[10px] text-slate-600 mb-0.5">OU</FieldLabel>
                  <CompactSelect
                    compact
                    fieldPath="nearBcva.both"
                    value={data.nearBcva.both}
                    onChange={(v) => onChange({ ...data, nearBcva: { ...data.nearBcva, both: v } })}
                    options={NEAR_VA_OPTIONS}
                    placeholder="N6"
                    disabled={readOnly}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </FormSection>

      {/* 2. Retinoscopy */}
      <FormSection
        title="Retinoscopy"
        subtitle="Optical cross powers and objective Sph / Cyl / Axis"
        action={<AddRowButton label="Add Retinoscopy" onClick={addRetinoscopy} disabled={readOnly} />}
      >
        <div className="space-y-3">
          {data.retinoscopyEntries.map((entry, idx) => (
            <div
              key={entry.id || idx}
              className="rounded-lg border border-slate-300/80 bg-slate-50/40 p-3 space-y-3"
            >
              {data.retinoscopyEntries.length > 1 && (
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-600">
                    Retinoscopy #{idx + 1}
                  </span>
                  <RemoveRowButton onClick={() => removeRetinoscopy(entry.id)} disabled={readOnly} />
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {(["rightEye", "leftEye"] as const).map((eyeKey) => {
                  const eyeLabel = eyeKey === "rightEye" ? "OD" : "OS";
                  const eyeData = entry[eyeKey];
                  return (
                    <div key={eyeKey} className="rounded-lg border border-slate-300/80 bg-white p-3 space-y-3">
                      <EyeColumnHeader eye={eyeLabel} />

                      {/* Optical Cross + Method */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                        <div className="flex flex-col items-center gap-1.5 bg-slate-50/70 rounded-lg p-2.5 border border-slate-300/80">
                          <CompactInput
                            fieldPath={`retinoscopyEntries.${idx}.${eyeKey}.top`}
                            value={eyeData.top}
                            onChange={(v) => updateRetinoscopyEye(idx, eyeKey, "top", v)}
                            placeholder="Vert"
                            className="w-24"
                            disabled={readOnly}
                          />
                          <div className="flex items-center gap-1.5 w-full justify-center">
                            <CompactInput
                              fieldPath={`retinoscopyEntries.${idx}.${eyeKey}.left`}
                              value={eyeData.left}
                              onChange={(v) => updateRetinoscopyEye(idx, eyeKey, "left", v)}
                              placeholder="Horiz L"
                              className="w-20"
                              disabled={readOnly}
                            />
                            <span className="text-slate-400 font-bold text-sm">+</span>
                            <CompactInput
                              fieldPath={`retinoscopyEntries.${idx}.${eyeKey}.right`}
                              value={eyeData.right}
                              onChange={(v) => updateRetinoscopyEye(idx, eyeKey, "right", v)}
                              placeholder="Horiz R"
                              className="w-20"
                              disabled={readOnly}
                            />
                          </div>
                          <CompactInput
                            fieldPath={`retinoscopyEntries.${idx}.${eyeKey}.bottom`}
                            value={eyeData.bottom}
                            onChange={(v) => updateRetinoscopyEye(idx, eyeKey, "bottom", v)}
                            placeholder="Axis °"
                            className="w-24"
                            disabled={readOnly}
                          />
                        </div>

                        <div>
                          <FieldLabel>Retinoscopy Method</FieldLabel>
                          <CompactSelect
                            fieldPath={`retinoscopyEntries.${idx}.${eyeKey}.method`}
                            value={eyeData.method}
                            onChange={(v) => updateRetinoscopyEye(idx, eyeKey, "method", v)}
                            options={RETINOSCOPY_METHOD_OPTIONS}
                            disabled={readOnly}
                          />
                        </div>
                      </div>

                      {/* Sph / Cyl / Axis */}
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <FieldLabel>Sph</FieldLabel>
                          <CompactSelect
                            fieldPath={`retinoscopyEntries.${idx}.${eyeKey}.sph`}
                            value={eyeData.sph}
                            onChange={(v) => updateRetinoscopyEye(idx, eyeKey, "sph", v)}
                            options={SPH_SUGGESTIONS}
                            placeholder="+/-0.00"
                            disabled={readOnly}
                          />
                        </div>
                        <div>
                          <FieldLabel>Cyl</FieldLabel>
                          <CompactSelect
                            fieldPath={`retinoscopyEntries.${idx}.${eyeKey}.cyl`}
                            value={eyeData.cyl}
                            onChange={(v) => updateRetinoscopyEye(idx, eyeKey, "cyl", v)}
                            options={CYL_SUGGESTIONS}
                            placeholder="-0.00"
                            disabled={readOnly}
                          />
                        </div>
                        <div>
                          <FieldLabel>Axis</FieldLabel>
                          <CompactSelect
                            fieldPath={`retinoscopyEntries.${idx}.${eyeKey}.axis`}
                            value={eyeData.axis}
                            onChange={(v) => updateRetinoscopyEye(idx, eyeKey, "axis", v)}
                            options={AXIS_SUGGESTIONS}
                            placeholder="0-180"
                            disabled={readOnly}
                          />
                        </div>
                      </div>

                      <div>
                        <FieldLabel>Notes</FieldLabel>
                        <CompactInput
                          fieldPath={`retinoscopyEntries.${idx}.${eyeKey}.notes`}
                          value={eyeData.notes}
                          onChange={(v) => updateRetinoscopyEye(idx, eyeKey, "notes", v)}
                          placeholder="Reflex quality, scissor reflex, etc."
                          disabled={readOnly}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </FormSection>

      {/* 3. NPA & NPC */}
      <FormSection title="Near Point of Accommodation (NPA) & Convergence (NPC)">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-2 rounded-lg border border-slate-300/80 p-3 bg-slate-50/40">
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_76px_76px_76px] gap-2 items-end">
              <div>
                <FieldLabel>NPA Method</FieldLabel>
                <CompactSelect
                  fieldPath="npa.method"
                  value={data.npa.method}
                  onChange={(v) => onChange({ ...data, npa: { ...data.npa, method: v } })}
                  options={NPA_METHOD_OPTIONS}
                  disabled={readOnly}
                />
              </div>
              <div>
                <FieldLabel>OD</FieldLabel>
                <CompactInput
                  fieldPath="npa.odCm"
                  value={data.npa.odCm}
                  onChange={(v) => onChange({ ...data, npa: { ...data.npa, odCm: v } })}
                  unit="cm"
                  disabled={readOnly}
                />
              </div>
              <div>
                <FieldLabel>OS</FieldLabel>
                <CompactInput
                  fieldPath="npa.osCm"
                  value={data.npa.osCm}
                  onChange={(v) => onChange({ ...data, npa: { ...data.npa, osCm: v } })}
                  unit="cm"
                  disabled={readOnly}
                />
              </div>
              <div>
                <FieldLabel>OU</FieldLabel>
                <CompactInput
                  fieldPath="npa.ouCm"
                  value={data.npa.ouCm}
                  onChange={(v) => onChange({ ...data, npa: { ...data.npa, ouCm: v } })}
                  unit="cm"
                  disabled={readOnly}
                />
              </div>
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-slate-300/80 p-3 bg-slate-50/40">
            <FieldLabel className="text-slate-800">NPC (Break / Recovery)</FieldLabel>
            <div className="grid grid-cols-[100px_1fr] gap-2">
              <CompactInput
                fieldPath="npc.ouCm1"
                value={data.npc.ouCm1}
                onChange={(v) => onChange({ ...data, npc: { ...data.npc, ouCm1: v } })}
                prefix="OU"
                unit="cm"
                disabled={readOnly}
              />
              <CompactSelect
                fieldPath="npc.target1"
                value={data.npc.target1}
                onChange={(v) => onChange({ ...data, npc: { ...data.npc, target1: v } })}
                options={NPC_TARGET_OPTIONS}
                disabled={readOnly}
              />
              <CompactInput
                fieldPath="npc.ouCm2"
                value={data.npc.ouCm2}
                onChange={(v) => onChange({ ...data, npc: { ...data.npc, ouCm2: v } })}
                prefix="OU"
                unit="cm"
                disabled={readOnly}
              />
              <CompactSelect
                fieldPath="npc.target2"
                value={data.npc.target2}
                onChange={(v) => onChange({ ...data, npc: { ...data.npc, target2: v } })}
                options={NPC_TARGET_OPTIONS}
                disabled={readOnly}
              />
            </div>
          </div>
        </div>
      </FormSection>

      {/* 4. Accommodative & Vergence Facility */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
        <div className="lg:col-span-8">
          <FormSection title="Accommodative Facility" subtitle="Mention magnitude used">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <FieldLabel>OD</FieldLabel>
                <CompactInput
                  fieldPath="accommodativeFacility.odCpm"
                  value={data.accommodativeFacility.odCpm}
                  onChange={(v) =>
                    onChange({ ...data, accommodativeFacility: { ...data.accommodativeFacility, odCpm: v } })
                  }
                  unit="cpm"
                  disabled={readOnly}
                />
              </div>
              <div>
                <FieldLabel>OS</FieldLabel>
                <CompactInput
                  fieldPath="accommodativeFacility.osCpm"
                  value={data.accommodativeFacility.osCpm}
                  onChange={(v) =>
                    onChange({ ...data, accommodativeFacility: { ...data.accommodativeFacility, osCpm: v } })
                  }
                  unit="cpm"
                  disabled={readOnly}
                />
              </div>
              <div>
                <FieldLabel>OU</FieldLabel>
                <CompactInput
                  fieldPath="accommodativeFacility.ouCpm"
                  value={data.accommodativeFacility.ouCpm}
                  onChange={(v) =>
                    onChange({ ...data, accommodativeFacility: { ...data.accommodativeFacility, ouCpm: v } })
                  }
                  unit="cpm"
                  disabled={readOnly}
                />
              </div>
              <div>
                <FieldLabel>Flipper Used</FieldLabel>
                <CompactInput
                  fieldPath="accommodativeFacility.flipperUsedD"
                  value={data.accommodativeFacility.flipperUsedD}
                  onChange={(v) =>
                    onChange({
                      ...data,
                      accommodativeFacility: { ...data.accommodativeFacility, flipperUsedD: v },
                    })
                  }
                  prefix="+/-"
                  unit="D"
                  disabled={readOnly}
                />
              </div>
            </div>
          </FormSection>
        </div>

        <div className="lg:col-span-4">
          <FormSection title="Vergence Facility" subtitle="Mention magnitude used">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <FieldLabel>OU</FieldLabel>
                <CompactInput
                  fieldPath="vergenceFacility.ouCpm"
                  value={data.vergenceFacility.ouCpm}
                  onChange={(v) =>
                    onChange({ ...data, vergenceFacility: { ...data.vergenceFacility, ouCpm: v } })
                  }
                  unit="cpm"
                  disabled={readOnly}
                />
              </div>
              <div>
                <FieldLabel>Flipper Used</FieldLabel>
                <CompactInput
                  fieldPath="vergenceFacility.flipperUsedPrism"
                  value={data.vergenceFacility.flipperUsedPrism}
                  onChange={(v) =>
                    onChange({
                      ...data,
                      vergenceFacility: { ...data.vergenceFacility, flipperUsedPrism: v },
                    })
                  }
                  unit="Δ"
                  disabled={readOnly}
                />
              </div>
            </div>
          </FormSection>
        </div>
      </div>

      {/* 5. Fusion Vergence Range & VTS */}
      <FormSection title="Fusion Vergence Range & VTS">
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-3.5 items-start">
          <div className="xl:col-span-6 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <FieldLabel className="mb-0 whitespace-nowrap">With Prism Bar:</FieldLabel>
              <div className="w-56">
                <CompactSelect
                  fieldPath="fusionVergenceRange.withPrismBar"
                  value={data.fusionVergenceRange.withPrismBar}
                  onChange={(v) =>
                    onChange({ ...data, fusionVergenceRange: { ...data.fusionVergenceRange, withPrismBar: v } })
                  }
                  options={PRISM_BAR_OPTIONS}
                  disabled={readOnly}
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border border-slate-300/80 rounded-lg overflow-hidden">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="text-left px-2.5 py-1.5 font-semibold w-16">Range</th>
                    <th className="text-left px-2 py-1.5 font-semibold">Blur (Δ)</th>
                    <th className="text-left px-2 py-1.5 font-semibold">Break (Δ)</th>
                    <th className="text-left px-2 py-1.5 font-semibold">Recovery (Δ)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  <tr>
                    <td className="px-2.5 py-1.5 font-bold text-slate-800">NFV</td>
                    <td className="px-2 py-1.5">
                      <CompactInput
                        fieldPath="fusionVergenceRange.nfvBlur"
                        value={data.fusionVergenceRange.nfvBlur}
                        onChange={(v) =>
                          onChange({ ...data, fusionVergenceRange: { ...data.fusionVergenceRange, nfvBlur: v } })
                        }
                        unit="Δ"
                        disabled={readOnly}
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <CompactInput
                        fieldPath="fusionVergenceRange.nfvBreak"
                        value={data.fusionVergenceRange.nfvBreak}
                        onChange={(v) =>
                          onChange({ ...data, fusionVergenceRange: { ...data.fusionVergenceRange, nfvBreak: v } })
                        }
                        unit="Δ"
                        disabled={readOnly}
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <CompactInput
                        fieldPath="fusionVergenceRange.nfvRecovery"
                        value={data.fusionVergenceRange.nfvRecovery}
                        onChange={(v) =>
                          onChange({
                            ...data,
                            fusionVergenceRange: { ...data.fusionVergenceRange, nfvRecovery: v },
                          })
                        }
                        unit="Δ"
                        disabled={readOnly}
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="px-2.5 py-1.5 font-bold text-slate-800">PFV</td>
                    <td className="px-2 py-1.5">
                      <CompactInput
                        fieldPath="fusionVergenceRange.pfvBlur"
                        value={data.fusionVergenceRange.pfvBlur}
                        onChange={(v) =>
                          onChange({ ...data, fusionVergenceRange: { ...data.fusionVergenceRange, pfvBlur: v } })
                        }
                        unit="Δ"
                        disabled={readOnly}
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <CompactInput
                        fieldPath="fusionVergenceRange.pfvBreak"
                        value={data.fusionVergenceRange.pfvBreak}
                        onChange={(v) =>
                          onChange({ ...data, fusionVergenceRange: { ...data.fusionVergenceRange, pfvBreak: v } })
                        }
                        unit="Δ"
                        disabled={readOnly}
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <CompactInput
                        fieldPath="fusionVergenceRange.pfvRecovery"
                        value={data.fusionVergenceRange.pfvRecovery}
                        onChange={(v) =>
                          onChange({
                            ...data,
                            fusionVergenceRange: { ...data.fusionVergenceRange, pfvRecovery: v },
                          })
                        }
                        unit="Δ"
                        disabled={readOnly}
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* VTS */}
          <div className="xl:col-span-6 space-y-2.5 xl:border-l xl:border-slate-200 xl:pl-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800">VTS</span>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-slate-600">Working dist.</span>
                <CompactInput
                  fieldPath="vts.workingDistanceInches"
                  value={data.vts.workingDistanceInches}
                  onChange={(v) => onChange({ ...data, vts: { ...data.vts, workingDistanceInches: v } })}
                  unit="in"
                  className="w-24"
                  disabled={readOnly}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="rounded-lg border border-slate-300/80 p-2 space-y-1.5 bg-slate-50/40">
                <span className="text-[11px] font-bold text-slate-700">BI (Base In)</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <FieldLabel>Break</FieldLabel>
                    <CompactInput
                      fieldPath="vts.biBreak"
                      value={data.vts.biBreak}
                      onChange={(v) => onChange({ ...data, vts: { ...data.vts, biBreak: v } })}
                      unit="Δ"
                      disabled={readOnly}
                    />
                  </div>
                  <div>
                    <FieldLabel>Recovery</FieldLabel>
                    <CompactInput
                      fieldPath="vts.biRecovery"
                      value={data.vts.biRecovery}
                      onChange={(v) => onChange({ ...data, vts: { ...data.vts, biRecovery: v } })}
                      unit="Δ"
                      disabled={readOnly}
                    />
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-slate-300/80 p-2 space-y-1.5 bg-slate-50/40">
                <span className="text-[11px] font-bold text-slate-700">BO (Base Out)</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <FieldLabel>Break</FieldLabel>
                    <CompactInput
                      fieldPath="vts.boBreak"
                      value={data.vts.boBreak}
                      onChange={(v) => onChange({ ...data, vts: { ...data.vts, boBreak: v } })}
                      unit="Δ"
                      disabled={readOnly}
                    />
                  </div>
                  <div>
                    <FieldLabel>Recovery</FieldLabel>
                    <CompactInput
                      fieldPath="vts.boRecovery"
                      value={data.vts.boRecovery}
                      onChange={(v) => onChange({ ...data, vts: { ...data.vts, boRecovery: v } })}
                      unit="Δ"
                      disabled={readOnly}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div>
              <FieldLabel>VTS Notes</FieldLabel>
              <CompactTextarea
                fieldPath="vts.notes"
                value={data.vts.notes}
                onChange={(v) => onChange({ ...data, vts: { ...data.vts, notes: v } })}
                disabled={readOnly}
                rows={2}
              />
            </div>
          </div>
        </div>
      </FormSection>

      {/* 6. NRA / PRA, Spherical Adds & Investigations */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
        <div className="lg:col-span-5">
          <FormSection title="NRA / PRA & Spherical Adds">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <FieldLabel>NRA (+)</FieldLabel>
                <CompactInput
                  fieldPath="nra"
                  value={data.nra}
                  onChange={(v) => onChange({ ...data, nra: v })}
                  prefix="+"
                  disabled={readOnly}
                />
              </div>
              <div>
                <FieldLabel>PRA (-)</FieldLabel>
                <CompactInput
                  fieldPath="pra"
                  value={data.pra}
                  onChange={(v) => onChange({ ...data, pra: v })}
                  prefix="-"
                  disabled={readOnly}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100">
              <div className="space-y-2">
                <FieldLabel className="text-blue-700">Spherical Adds — OD</FieldLabel>
                <CompactInput
                  fieldPath="sphericalAdds.odPlus"
                  value={data.sphericalAdds.odPlus}
                  onChange={(v) =>
                    onChange({ ...data, sphericalAdds: { ...data.sphericalAdds, odPlus: v } })
                  }
                  prefix="+"
                  disabled={readOnly}
                />
                <CompactInput
                  fieldPath="sphericalAdds.odMinus"
                  value={data.sphericalAdds.odMinus}
                  onChange={(v) =>
                    onChange({ ...data, sphericalAdds: { ...data.sphericalAdds, odMinus: v } })
                  }
                  prefix="-"
                  disabled={readOnly}
                />
              </div>
              <div className="space-y-2">
                <FieldLabel className="text-emerald-700">Spherical Adds — OS</FieldLabel>
                <CompactInput
                  fieldPath="sphericalAdds.osPlus"
                  value={data.sphericalAdds.osPlus}
                  onChange={(v) =>
                    onChange({ ...data, sphericalAdds: { ...data.sphericalAdds, osPlus: v } })
                  }
                  prefix="+"
                  disabled={readOnly}
                />
                <CompactInput
                  fieldPath="sphericalAdds.osMinus"
                  value={data.sphericalAdds.osMinus}
                  onChange={(v) =>
                    onChange({ ...data, sphericalAdds: { ...data.sphericalAdds, osMinus: v } })
                  }
                  prefix="-"
                  disabled={readOnly}
                />
              </div>
            </div>
          </FormSection>
        </div>

        <div className="lg:col-span-7">
          <FormSection title="Other Investigations & Comments">
            <div>
              <FieldLabel>Other Investigations</FieldLabel>
              <CompactTextarea
                fieldPath="otherInvestigations"
                value={data.otherInvestigations}
                onChange={(v) => onChange({ ...data, otherInvestigations: v })}
                disabled={readOnly}
                rows={2}
              />
            </div>
            <div>
              <FieldLabel>Other Comments</FieldLabel>
              <CompactTextarea
                fieldPath="otherComments"
                value={data.otherComments}
                onChange={(v) => onChange({ ...data, otherComments: v })}
                disabled={readOnly}
                rows={2}
              />
            </div>
          </FormSection>
        </div>
      </div>
    </div>
  );
}
