"use client";

import * as React from "react";
import type { OrthopticsBvData } from "@/lib/validations/opd-workup";
import {
  NEAR_VA_OPTIONS,
  NPA_METHOD_OPTIONS,
  NPC_TARGET_OPTIONS,
  PRISM_BAR_OPTIONS,
  RETINOSCOPY_METHOD_OPTIONS,
  VA_OPTIONS,
} from "@/lib/opd/workup-options";
import { AddRowButton, FormSection } from "./ClinicalFormPrimitives";
import { ClinicalGrid, Field, eyeRows, type GridColumn, type GridRow } from "./ClinicalGrid";
import { formFields, nextRowId } from "./form-fields";
import { powerColumns } from "./power-columns";

interface OrthopticsBvFormProps {
  data: OrthopticsBvData;
  onChange: (next: OrthopticsBvData) => void;
  readOnly?: boolean;
}

const BLANK_EYE = {
  top: "",
  bottom: "",
  left: "",
  right: "",
  method: "",
  sph: "",
  cyl: "",
  axis: "",
  notes: "",
};

const RETINO_COLUMNS: GridColumn[] = [
  ...powerColumns("*.", "Result"),
  { key: "*.top", label: "Vertical", w: 72, group: "Optical cross" },
  { key: "*.left", label: "Horiz L", w: 68, group: "Optical cross" },
  { key: "*.right", label: "Horiz R", w: 68, group: "Optical cross" },
  { key: "*.bottom", label: "Axis °", w: 60, group: "Optical cross" },
  {
    key: "*.method",
    label: "Method",
    w: 132,
    left: true,
    options: RETINOSCOPY_METHOD_OPTIONS,
    group: "Details",
  },
  { key: "*.notes", label: "Notes", min: 150, left: true, group: "Details" },
];

/** Right, left and both eyes, each with the paths of its own values. */
const threeEyes = (paths: Record<string, [string, string, string | null]>): GridRow[] =>
  (["OD", "OS", "OU"] as const).map((label, i) => ({
    label,
    tone: (["od", "os", "plain"] as const)[i],
    at: (key) => paths[key][i],
  }));

const VISION_ROWS = threeEyes({
  distance: ["distanceBcva.right", "distanceBcva.left", "distanceBcva.both"],
  near: ["nearBcva.right", "nearBcva.left", "nearBcva.both"],
});

const ACCOMMODATION_ROWS = threeEyes({
  npa: ["npa.odCm", "npa.osCm", "npa.ouCm"],
  facility: [
    "accommodativeFacility.odCpm",
    "accommodativeFacility.osCpm",
    "accommodativeFacility.ouCpm",
  ],
  plus: ["sphericalAdds.odPlus", "sphericalAdds.osPlus", null],
  minus: ["sphericalAdds.odMinus", "sphericalAdds.osMinus", null],
});

const VERGENCE_ROWS: GridRow[] = [
  { label: "NFV", at: (key) => `fusionVergenceRange.nfv${key}` },
  { label: "PFV", at: (key) => `fusionVergenceRange.pfv${key}` },
  { label: "VTS base in", at: (key) => (key === "Blur" ? null : `vts.bi${key}`) },
  { label: "VTS base out", at: (key) => (key === "Blur" ? null : `vts.bo${key}`) },
];

export function OrthopticsBvForm({ data, onChange, readOnly }: OrthopticsBvFormProps) {
  const f = formFields(data, onChange, readOnly);

  return (
    <div className="space-y-2.5">
      <FormSection title="Complaints & Best Corrected Vision">
        <div className="grid grid-cols-1 md:grid-cols-[1fr_300px] gap-2.5 items-start">
          <Field f={f} path="chiefComplaints" label="Chief complaints" area />
          <ClinicalGrid
            f={f}
            framed
            label="Best corrected visual acuity"
            columns={[
              { key: "distance", label: "Distance BCVA", min: 100, options: VA_OPTIONS },
              { key: "near", label: "Near BCVA", min: 100, options: NEAR_VA_OPTIONS },
            ]}
            groups={[{ id: "bcva", rows: VISION_ROWS }]}
          />
        </div>
      </FormSection>

      <FormSection
        title="Retinoscopy"
        flush
        action={
          !readOnly ? (
            <AddRowButton
              label="Add Retinoscopy"
              onClick={() =>
                onChange({
                  ...data,
                  retinoscopyEntries: [
                    ...data.retinoscopyEntries,
                    {
                      id: nextRowId("ret", data.retinoscopyEntries),
                      rightEye: { ...BLANK_EYE },
                      leftEye: { ...BLANK_EYE },
                    },
                  ],
                })
              }
            />
          ) : null
        }
      >
        <ClinicalGrid
          f={f}
          label="Retinoscopy"
          columns={RETINO_COLUMNS}
          groups={data.retinoscopyEntries.map((entry, idx) => ({
            id: entry.id || String(idx),
            rows: eyeRows("rightEye", "leftEye", `retinoscopyEntries.${idx}.`),
            onRemove:
              data.retinoscopyEntries.length > 1
                ? () =>
                    onChange({
                      ...data,
                      retinoscopyEntries: data.retinoscopyEntries.filter((_, i) => i !== idx),
                    })
                : undefined,
          }))}
        />
      </FormSection>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 items-stretch">
        <FormSection title="Accommodation">
          <ClinicalGrid
            f={f}
            framed
            label="Accommodation"
            columns={[
              { key: "npa", label: "NPA", unit: "cm", min: 70 },
              { key: "facility", label: "Facility", unit: "cpm", min: 84 },
              { key: "plus", label: "Sph add +", min: 74 },
              { key: "minus", label: "Sph add −", min: 74 },
            ]}
            groups={[{ id: "acc", rows: ACCOMMODATION_ROWS }]}
          />
          <div className="grid grid-cols-2 sm:grid-cols-[1fr_120px_76px_76px] gap-2">
            <Field f={f} path="npa.method" label="NPA method" options={NPA_METHOD_OPTIONS} />
            <Field f={f} path="accommodativeFacility.flipperUsedD" label="Flipper (±)" unit="D" />
            <Field f={f} path="nra" label="NRA (+)" />
            <Field f={f} path="pra" label="PRA (−)" />
          </div>
        </FormSection>

        <FormSection title="Convergence (NPC) & Vergence Facility">
          <ClinicalGrid
            f={f}
            framed
            label="Near point of convergence, break and recovery"
            corner="NPC (break / recovery)"
            cornerWidth={144}
            columns={[
              { key: "ouCm", label: "OU", unit: "cm", w: 76 },
              { key: "target", label: "Target", min: 150, left: true, options: NPC_TARGET_OPTIONS },
            ]}
            groups={[
              {
                id: "npc",
                rows: [1, 2].map((n) => ({
                  label: `Reading ${n}`,
                  at: (key: string) => `npc.${key}${n}`,
                })),
              },
            ]}
          />
          <div className="grid grid-cols-2 gap-2">
            <Field f={f} path="vergenceFacility.ouCpm" label="Vergence facility (OU)" unit="cpm" />
            <Field f={f} path="vergenceFacility.flipperUsedPrism" label="Prism flipper" unit="Δ" />
          </div>
        </FormSection>
      </div>

      <FormSection title="Fusional Vergence Range & VTS">
        <div className="grid grid-cols-1 md:grid-cols-[minmax(0,420px)_1fr] gap-2.5 items-start">
          <ClinicalGrid
            f={f}
            framed
            label="Fusional vergence range and VTS"
            corner="Range"
            cornerWidth={104}
            columns={["Blur", "Break", "Recovery"].map((key) => ({
              key,
              label: key,
              unit: "Δ",
              min: 84,
            }))}
            groups={[{ id: "vergence", rows: VERGENCE_ROWS }]}
          />
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px] gap-2">
            <Field
              f={f}
              path="fusionVergenceRange.withPrismBar"
              label="Measured with"
              options={PRISM_BAR_OPTIONS}
            />
            <Field f={f} path="vts.workingDistanceInches" label="VTS distance" unit="in" />
            <Field f={f} path="vts.notes" label="VTS notes" area className="sm:col-span-2" />
          </div>
        </div>
      </FormSection>

      <FormSection title="Other Investigations & Comments">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          <Field f={f} path="otherInvestigations" label="Other investigations" area />
          <Field f={f} path="otherComments" label="Comments" area />
        </div>
      </FormSection>
    </div>
  );
}
