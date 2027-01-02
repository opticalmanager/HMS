"use client";

import * as React from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import {
  createEmptyWorkupData,
  type RefractionData,
} from "@/lib/validations/opd-workup";
import {
  BASE_ORIENTATIONS,
  COLOR_VISION_OPTIONS,
  DIAGNOSIS_OPTIONS,
  FRAME_MATERIAL_OPTIONS,
  LENS_COATING_OPTIONS,
  LENS_MATERIAL_OPTIONS,
  LENS_TINT_OPTIONS,
  LENS_TYPE_OPTIONS,
  MODE_OF_WEAR_OPTIONS,
  NEAR_OPTIONS,
  NEAR_VISION_SUGGESTIONS,
  PGP_LENS_TYPES,
  PIN_HOLE_OPTIONS,
  RETINO_METHODS,
  SNELLEN_BCVA,
  SNELLEN_FULL,
  SPECIALITY_LENS_OPTIONS,
  SPECIAL_INSTRUCTION_OPTIONS,
  TAC_OPTIONS,
} from "@/lib/opd/workup-options";
import { AddRowButton, FormSection, PRISM_SUGGESTIONS } from "./ClinicalFormPrimitives";
import {
  ChoiceButtons,
  ClinicalGrid,
  Field,
  ResetFormButton,
  eyeRows,
  type GridColumn,
} from "./ClinicalGrid";
import { formFields, hasContent, nextRowId, removeRow } from "./form-fields";
import { addColumn, powerColumns } from "./power-columns";

interface RefractionFormProps {
  data: RefractionData;
  onChange: (next: RefractionData) => void;
  readOnly?: boolean;
}

const STEREOPSIS_SUGGESTIONS = [
  "20 sec",
  "40 sec",
  "50 sec",
  "60 sec",
  "100 sec",
  "200 sec",
  "400 sec",
  "800 sec",
  "Nil",
  "Not Done",
] as const;
const REMARKS_SUGGESTIONS = [
  "Accepted comfortably",
  "Full correction given",
  "Undercorrected for adaptation",
  "Constant wear advised",
  "Distance wear only",
  "Near / reading wear only",
  "Review after cycloplegic refraction",
  "Trial frame accepted",
] as const;
const ISHIHARA_SUGGESTIONS = [
  "21/21",
  "17/17",
  "14/14",
  "12/14",
  "8/14",
  "0/21",
  "Normal",
  "Red-Green Deficient",
  "Not Done",
] as const;
const RETINO_NOTES_SUGGESTIONS = [
  "Dry Retinoscopy",
  "Cycloplegic Retinoscopy",
  "Good glow",
  "Dull reflex",
  "Scissor reflex",
  "Patient cooperative",
] as const;

const VISION_COLUMNS: GridColumn[] = [
  { key: "va*.unaidedDist", label: "Distance", w: 80, options: SNELLEN_FULL },
  { key: "va*.unaidedNear", label: "Near", w: 72, options: NEAR_OPTIONS },
  { key: "va*.pinhole", label: "Pin hole", w: 80, options: PIN_HOLE_OPTIONS },
  { key: "va*.nvVal", label: "Near vision", min: 120, options: NEAR_VISION_SUGGESTIONS },
  { key: "va*.colorVision", label: "Colour vision", w: 104, options: COLOR_VISION_OPTIONS },
  { key: "ishihara*", label: "Ishihara", unit: "plates", w: 116, options: ISHIHARA_SUGGESTIONS },
  { key: "va*.tac", label: "TAC", w: 92, options: TAC_OPTIONS },
  { key: "va*.stereopsis", label: "Stereopsis", w: 96, options: STEREOPSIS_SUGGESTIONS },
];

const PGP_TAIL: GridColumn[] = [
  { key: "lensType", label: "Type of lens", w: 190, left: true, options: PGP_LENS_TYPES },
  { key: "remarks", label: "Remarks", min: 180, left: true, options: REMARKS_SUGGESTIONS },
];

const RETINO_COLUMNS: GridColumn[] = [
  ...powerColumns("*.", "Result"),
  { key: "*.vPower", label: "Vertical", w: 72, group: "Optical cross" },
  { key: "*.vAxis", label: "at °", w: 56, group: "Optical cross" },
  { key: "*.hPower", label: "Horizontal", w: 76, group: "Optical cross" },
  { key: "*.hAxis", label: "at °", w: 56, group: "Optical cross" },
  { key: "*.method", label: "Method", w: 128, left: true, options: RETINO_METHODS, group: "Details" },
  {
    key: "*.notes",
    label: "Notes",
    min: 160,
    left: true,
    options: RETINO_NOTES_SUGGESTIONS,
    group: "Details",
  },
];

const finalRefractionColumns = (table: "fsr" | "gp"): GridColumn[] => [
  ...powerColumns(`${table}*.`),
  addColumn(`${table}*.addVal`),
  { key: `${table}*.prism`, label: "PRISM", w: 72, options: PRISM_SUGGESTIONS },
  { key: `${table}*.base`, label: "BASE", w: 92, options: BASE_ORIENTATIONS },
  { key: `${table}*.bcva`, label: "BCVA", w: 72, options: SNELLEN_BCVA },
  { key: `${table}*.remarks`, label: "Remarks", min: 180, left: true, options: REMARKS_SUGGESTIONS },
];

const LENS_FIELDS = [
  { path: "lensMaterial", label: "Lens material", options: LENS_MATERIAL_OPTIONS },
  { path: "lensType", label: "Lens type", options: LENS_TYPE_OPTIONS },
  { path: "lensTint", label: "Tint", options: LENS_TINT_OPTIONS },
  { path: "lensSurfaceCoating", label: "Coating", options: LENS_COATING_OPTIONS },
  { path: "modeOfWear", label: "Mode of wear", options: MODE_OF_WEAR_OPTIONS },
  { path: "frameMaterial", label: "Frame", options: FRAME_MATERIAL_OPTIONS },
  { path: "specialityLens", label: "Speciality lens", options: SPECIALITY_LENS_OPTIONS },
  { path: "specialInstruction", label: "Special instruction", options: SPECIAL_INSTRUCTION_OPTIONS },
] as const;

const INTERMEDIATE_FIELDS = ["ivReAdd", "ivLeAdd", "ivWorkingDistanceCm", "ivNotes"] as const;

const BLANK_PGP = {
  reSph: "",
  reCyl: "",
  reAxis: "",
  reAdd: "",
  leSph: "",
  leCyl: "",
  leAxis: "",
  leAdd: "",
  lensType: "",
  remarks: "",
};
const BLANK_RETINO_EYE = {
  vPower: "",
  hPower: "",
  vAxis: "",
  hAxis: "",
  method: "",
  sph: "",
  cyl: "",
  axis: "",
  notes: "",
};

export function RefractionForm({ data, onChange, readOnly }: RefractionFormProps) {
  const defaults = React.useMemo(
    () => createEmptyWorkupData("REFRACTION") as RefractionData,
    []
  );
  const formData: RefractionData = {
    ...defaults,
    ...data,
    vaRe: { ...defaults.vaRe, ...data?.vaRe },
    vaLe: { ...defaults.vaLe, ...data?.vaLe },
    pgpEntries: data?.pgpEntries?.length ? data.pgpEntries : defaults.pgpEntries,
    retinoscopyBlocks: data?.retinoscopyBlocks?.length
      ? data.retinoscopyBlocks
      : defaults.retinoscopyBlocks,
    fsrRe: { ...defaults.fsrRe, ...data?.fsrRe },
    fsrLe: { ...defaults.fsrLe, ...data?.fsrLe },
    gpRe: { ...defaults.gpRe, ...data?.gpRe },
    gpLe: { ...defaults.gpLe, ...data?.gpLe },
  };
  const f = formFields(formData, onChange, readOnly);

  // A new form stores a second, empty retinoscopy. It takes space only once it is wanted.
  const [allRetino, setAllRetino] = React.useState(false);
  const retinoFields = formFields(
    formData,
    (next) => {
      setAllRetino(true);
      onChange(next);
    },
    readOnly
  );
  const retinoShown = formData.retinoscopyBlocks
    .map((block, idx) => ({ block, idx }))
    .filter(({ block, idx }) => idx === 0 || allRetino || hasContent(block));

  const addRetinoscopy = () => {
    setAllRetino(true);
    if (retinoShown.length < formData.retinoscopyBlocks.length) return;
    onChange({
      ...formData,
      retinoscopyBlocks: [
        ...formData.retinoscopyBlocks,
        {
          id: nextRowId("retino", formData.retinoscopyBlocks),
          re: { ...BLANK_RETINO_EYE },
          le: { ...BLANK_RETINO_EYE },
        },
      ],
    });
  };

  const copySubjectiveToGlasses = () => {
    onChange({
      ...formData,
      gpRe: { ...formData.fsrRe, addVal: formData.fsrRe.addVal.trim() || "0.00" },
      gpLe: { ...formData.fsrLe, addVal: formData.fsrLe.addVal.trim() || "0.00" },
    });
    toast.success("Copied the subjective refraction to Glasses Prescribed.");
  };

  const showIntermediate =
    formData.intermediateVisionOpen ||
    INTERMEDIATE_FIELDS.some((key) => formData[key].trim() !== "");

  return (
    <div className="space-y-2.5">
      <FormSection
        title="Visual Acuity"
        flush
        action={
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-slate-600">Unit</span>
            <ChoiceButtons
              ariaLabel="Visual acuity unit"
              value={formData.vaUnit === "Inch" ? "Inch" : "Meter"}
              options={["Meter", "Inch"]}
              required
              disabled={readOnly}
              onChange={(v) => onChange({ ...formData, vaUnit: v === "Inch" ? "Inch" : "Meter" })}
            />
            {!readOnly ? (
              <ResetFormButton
                formName="Refraction"
                onReset={() => {
                  setAllRetino(false);
                  onChange(createEmptyWorkupData("REFRACTION") as RefractionData);
                }}
              />
            ) : null}
          </div>
        }
      >
        <ClinicalGrid
          f={f}
          label="Visual acuity"
          columns={VISION_COLUMNS}
          groups={[{ id: "va", rows: eyeRows("Re", "Le") }]}
        />
      </FormSection>

      <FormSection
        title="PGP (Previous Glass Prescription)"
        flush
        action={
          !readOnly ? (
            <AddRowButton
              label="Add PGP"
              onClick={() =>
                onChange({
                  ...formData,
                  pgpEntries: [
                    ...formData.pgpEntries,
                    { id: nextRowId("pgp", formData.pgpEntries), ...BLANK_PGP },
                  ],
                })
              }
            />
          ) : null
        }
      >
        <ClinicalGrid
          f={f}
          label="Previous glass prescription"
          columns={[
            ...powerColumns("*").map((col) => ({
              ...col,
              key: { "*sph": "*Sph", "*cyl": "*Cyl", "*axis": "*Axis" }[col.key] ?? col.key,
            })),
            addColumn("*Add"),
          ]}
          tail={PGP_TAIL}
          groups={formData.pgpEntries.map((entry, idx) => ({
            id: entry.id || String(idx),
            rows: eyeRows("re", "le", `pgpEntries.${idx}.`),
            at: (key) => `pgpEntries.${idx}.${key}`,
            onRemove:
              formData.pgpEntries.length > 1
                ? () =>
                    onChange({
                      ...formData,
                      pgpEntries: removeRow(formData.pgpEntries, idx, BLANK_PGP),
                    })
                : undefined,
          }))}
        />
      </FormSection>

      <FormSection
        title="Retinoscopy"
        flush
        action={
          !readOnly ? <AddRowButton label="Add Retinoscopy" onClick={addRetinoscopy} /> : null
        }
      >
        <ClinicalGrid
          f={retinoFields}
          label="Retinoscopy"
          columns={RETINO_COLUMNS}
          groups={retinoShown.map(({ block, idx }) => ({
            id: block.id || String(idx),
            rows: eyeRows("re", "le", `retinoscopyBlocks.${idx}.`),
            onRemove:
              idx > 0
                ? () =>
                    onChange({
                      ...formData,
                      retinoscopyBlocks: formData.retinoscopyBlocks.filter((_, i) => i !== idx),
                    })
                : undefined,
          }))}
        />
      </FormSection>

      <FormSection title="Final Subjective Refraction" flush>
        <ClinicalGrid
          f={f}
          label="Final subjective refraction"
          columns={finalRefractionColumns("fsr")}
          groups={[{ id: "fsr", rows: eyeRows("Re", "Le") }]}
        />
      </FormSection>

      <FormSection
        title="Glasses Prescribed"
        flush
        action={
          !readOnly ? (
            <button
              type="button"
              onClick={copySubjectiveToGlasses}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-blue-300 bg-white px-2.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-50 cursor-pointer"
            >
              <Copy className="h-3 w-3" />
              Copy from subjective
            </button>
          ) : null
        }
      >
        <ClinicalGrid
          f={f}
          label="Glasses prescribed"
          columns={finalRefractionColumns("gp")}
          groups={[{ id: "gp", rows: eyeRows("Re", "Le") }]}
        />
      </FormSection>

      {/* Intermediate vision only takes space on the form when it was recorded. */}
      {showIntermediate ? (
        <FormSection title="Intermediate Vision">
          <div className="grid grid-cols-2 md:grid-cols-[110px_110px_150px_1fr] gap-2">
            <Field f={f} path="ivReAdd" label="OD add" />
            <Field f={f} path="ivLeAdd" label="OS add" />
            <Field f={f} path="ivWorkingDistanceCm" label="Working distance" unit="cm" />
            <Field f={f} path="ivNotes" label="Notes" />
          </div>
        </FormSection>
      ) : null}

      <FormSection title="Lens, Diagnosis & Remarks">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-x-2.5 gap-y-2">
          {LENS_FIELDS.map((field) => (
            <Field key={field.path} f={f} {...field} />
          ))}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-x-2.5 gap-y-2">
          <Field
            f={f}
            path="refractionDiagnosis"
            label="Refractive diagnosis"
            options={DIAGNOSIS_OPTIONS}
          />
          <Field f={f} path="refractionDiagnosisNotes" label="Diagnosis notes" />
          <Field
            f={f}
            path="dispensingRemarks"
            label="Remarks for dispensing"
            area
            className="md:col-span-2"
          />
        </div>
      </FormSection>
    </div>
  );
}
