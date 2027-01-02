import { z } from "zod";

export const OPD_WORKUP_REASONS = [
  "ORTHOPTICS_BV",
  "MYOPIA_CASE_SHEET",
  "RGP_LENS",
  "SCLERAL_LENS",
  "SOFT_CONTACT_LENS",
  "GENERAL_OPD",
  "REFRACTION",
  "CASE_SHEET",
] as const;

export type OpdWorkupReason = (typeof OPD_WORKUP_REASONS)[number];

export const opdWorkupReasonSchema = z.enum(OPD_WORKUP_REASONS);

export const OPD_WORKUP_META: Record<
  OpdWorkupReason,
  {
    code: OpdWorkupReason;
    label: string;
    shortLabel: string;
    description: string;
    badgeColor: string;
  }
> = {
  ORTHOPTICS_BV: {
    code: "ORTHOPTICS_BV",
    label: "Orthoptics & Vision Therapy (BV)",
    shortLabel: "Orthoptics / BV",
    description: "Binocular vision, retinoscopy, NPA/NPC, facility, prism bar & VTS workup",
    badgeColor: "bg-blue-50 text-blue-700 border-blue-200",
  },
  MYOPIA_CASE_SHEET: {
    code: "MYOPIA_CASE_SHEET",
    label: "Myopia Case Sheet",
    shortLabel: "Myopia Sheet",
    description: "Myopia onset, spectacle history, lifestyle, axial length & Thorington",
    badgeColor: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  RGP_LENS: {
    code: "RGP_LENS",
    label: "Rigid Gas Permeable (RGP) Lens",
    shortLabel: "RGP Lens",
    description: "RGP trial parameters, dynamic/static fit, over-refraction & final lens",
    badgeColor: "bg-blue-50 text-blue-700 border-blue-200",
  },
  SCLERAL_LENS: {
    code: "SCLERAL_LENS",
    label: "Scleral Lens Fitting Assessment",
    shortLabel: "Scleral Lens",
    description: "Wear history, scleral parameters, vault/haptic/edge lift & cornea tools",
    badgeColor: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  SOFT_CONTACT_LENS: {
    code: "SOFT_CONTACT_LENS",
    label: "Soft Contact Lens",
    shortLabel: "Soft Lens",
    description: "Inserted lens trial, coverage/centration/lag/rotation & final CL",
    badgeColor: "bg-blue-50 text-blue-700 border-blue-200",
  },
  GENERAL_OPD: {
    code: "GENERAL_OPD",
    label: "General OPD Consultation",
    shortLabel: "General OPD",
    description: "Chief complaints, history, examination, diagnosis & clinical plan",
    badgeColor: "bg-slate-100 text-slate-700 border-slate-200",
  },
  REFRACTION: {
    code: "REFRACTION",
    label: "Refraction",
    shortLabel: "Refraction",
    description: "Visual acuity, PGP, retinoscopy cross, subjective refraction, glasses Rx & dispensing remarks",
    badgeColor: "bg-blue-50 text-blue-700 border-blue-200",
  },
  CASE_SHEET: {
    code: "CASE_SHEET",
    label: "History Sheet",
    shortLabel: "History Sheet",
    description: "Elaborated history sheet, chief complaints, vitals & BMI, past/family history, surgeries/lasers & systemic exam",
    badgeColor: "bg-blue-50 text-blue-700 border-blue-200",
  },
};

export function inferWorkupReasonFromAppointmentType(
  appointmentTypeCode?: string | null,
  appointmentTypeName?: string | null
): OpdWorkupReason {
  const haystack = `${appointmentTypeCode || ""} ${appointmentTypeName || ""}`.toUpperCase();
  if (
    haystack.includes("VISION_THERAPY") ||
    haystack.includes("ORTHOPTIC") ||
    haystack.includes("AMBLYOPIA") ||
    haystack.includes("DIPLOPIA") ||
    haystack.includes("FOLLOWUP_VT") ||
    haystack.includes("NEURO_VISION") ||
    haystack.includes("BINOCULAR") ||
    haystack.includes("BV")
  ) {
    return "ORTHOPTICS_BV";
  }
  if (haystack.includes("MYOPIA")) {
    return "MYOPIA_CASE_SHEET";
  }
  if (haystack.includes("SCLERAL")) {
    return "SCLERAL_LENS";
  }
  if (haystack.includes("RGP") || haystack.includes("RIGID GAS")) {
    return "RGP_LENS";
  }
  if (haystack.includes("SOFT") && haystack.includes("LENS")) {
    return "SOFT_CONTACT_LENS";
  }
  if (haystack.includes("SPECIALTY_CONTACT_LENS") || haystack.includes("CONTACT_LENS")) {
    return "SCLERAL_LENS";
  }
  if (haystack.includes("REFRACT")) {
    return "REFRACTION";
  }
  if (
    haystack.includes("CASE_SHEET") ||
    haystack.includes("CASE HISTORY") ||
    haystack.includes("HISTORY_SHEET") ||
    haystack.includes("HISTORY SHEET")
  ) {
    return "CASE_SHEET";
  }
  return "GENERAL_OPD";
}

const str = z.string().default("");

// =============================================================================
// 1. Orthoptics & Vision Therapy Work Sheet (BV.pdf)
// =============================================================================
const retinoscopyEyeSchema = z.object({
  top: str,
  bottom: str,
  left: str,
  right: str,
  method: str,
  sph: str,
  cyl: str,
  axis: str,
  notes: str,
});

const retinoscopyEntrySchema = z.object({
  id: str,
  rightEye: retinoscopyEyeSchema,
  leftEye: retinoscopyEyeSchema,
});

export const orthopticsBvSchema = z.object({
  chiefComplaints: str,
  distanceBcva: z.object({ right: str, left: str, both: str }),
  nearBcva: z.object({ right: str, left: str, both: str }),
  retinoscopyEntries: z.array(retinoscopyEntrySchema).default([]),
  npa: z.object({ method: str, odCm: str, osCm: str, ouCm: str }),
  npc: z.object({
    ouCm1: str,
    target1: str,
    ouCm2: str,
    target2: str,
  }),
  accommodativeFacility: z.object({
    odCpm: str,
    osCpm: str,
    ouCpm: str,
    flipperUsedD: str,
  }),
  vergenceFacility: z.object({
    ouCpm: str,
    flipperUsedPrism: str,
  }),
  fusionVergenceRange: z.object({
    withPrismBar: str,
    nfvBlur: str,
    nfvBreak: str,
    nfvRecovery: str,
    pfvBlur: str,
    pfvBreak: str,
    pfvRecovery: str,
  }),
  vts: z.object({
    workingDistanceInches: str,
    biBreak: str,
    biRecovery: str,
    boBreak: str,
    boRecovery: str,
    notes: str,
  }),
  nra: str,
  pra: str,
  sphericalAdds: z.object({
    odPlus: str,
    odMinus: str,
    osPlus: str,
    osMinus: str,
  }),
  otherInvestigations: str,
  otherComments: str,
});

export type OrthopticsBvData = z.infer<typeof orthopticsBvSchema>;

// =============================================================================
// 2. Myopia Case Sheet (MYOPIA CASE SHEET_VEZ.pdf)
// =============================================================================
const myopiaSpectacleHistoryRowSchema = z.object({
  id: str,
  date: str,
  rightSph: str,
  rightCyl: str,
  rightAxis: str,
  rightRemarks: str,
  leftSph: str,
  leftCyl: str,
  leftAxis: str,
  leftRemarks: str,
});

const axialLengthEntrySchema = z.object({
  id: str,
  rightEye: str,
  leftEye: str,
  date: str,
  comments: str,
});

export const myopiaCaseSheetSchema = z.object({
  notes: str,
  ageOfApparentOnsetYears: str,
  usingSpectaclesSinceYears: str,
  usingContactLensYears: str,
  currentSpectaclePower: z.object({
    date: str,
    rightEye: z.object({
      sph: str,
      cyl: str,
      axis: str,
      prism: str,
      base: str,
      bcva: str,
      addNear: str,
      remarks: str,
    }),
    leftEye: z.object({
      sph: str,
      cyl: str,
      axis: str,
      prism: str,
      base: str,
      bcva: str,
      addNear: str,
      remarks: str,
    }),
  }),
  historicalSpectaclePowers: z.array(myopiaSpectacleHistoryRowSchema).default([]),
  antiMyopiaStrategy: str,
  antiMyopiaComments: str,
  familyHistory: z.object({
    myopicParentsCount: str,
    myopicParentsType: str,
    myopicParentsNotes: str,
    myopicSiblingsCount: str,
    myopicSiblingsType: str,
    myopicSiblingsNotes: str,
  }),
  lifestyle: z.object({
    outdoorWeekdaysValue: str,
    outdoorWeekdaysUnit: str,
    outdoorWeekdaysNotes: str,
    outdoorWeekendsValue: str,
    outdoorWeekendsUnit: str,
    outdoorWeekendsNotes: str,
    nearWorkWeekdaysValue: str,
    nearWorkWeekdaysUnit: str,
    nearWorkWeekdaysNotes: str,
    nearWorkWeekendsValue: str,
    nearWorkWeekendsUnit: str,
    nearWorkWeekendsNotes: str,
    viewingDistanceType: str,
    viewingDistanceCm: str,
    hobbyOfReading: str,
    sleepQuality: str,
    readsWritesBeforeBed: str,
    usesSmartphoneBeforeSleep: str,
    bedLightOnWhileSleeping: str,
  }),
  axialLengthEntries: z.array(axialLengthEntrySchema).default([]),
  relativePeripheralRefraction: z.object({
    temporalRight: str,
    temporalLeft: str,
    nasalRight: str,
    nasalLeft: str,
  }),
  others: z.object({
    leadLagType: str,
    leadLagValue: str,
    leadLagUnit: str,
    leadLagNotes: str,
    phoriaDistanceType: str,
    phoriaDistanceNotes: str,
    phoriaNearType: str,
    phoriaNearNotes: str,
    miscellaneous: str,
  }),
});

export type MyopiaCaseSheetData = z.infer<typeof myopiaCaseSheetSchema>;

// =============================================================================
// 3. Rigid Gas Permeable Lens (Doc2.pdf)
// =============================================================================
const insertedClTrialRowSchema = z.object({
  id: str,
  baseCurveMm: str,
  sph: str,
  cyl: str,
  axis: str,
  diameterMm: str,
  remarks: str,
  result: str,
});

const rgpFittingEyeSchema = z.object({
  mode: z.enum(["dynamic", "static"]).default("dynamic"),
  position: str,
  stability: str,
  centration: str,
  movementType: str,
  movementAmountMm: str,
  movementSpeed: str,
  movementDirection: str,
  opticZoneCoveringPupil: str,
});

const overClRefractionEyeSchema = z.object({
  sph: str,
  cyl: str,
  axis: str,
});

const overClAcceptanceEyeSchema = z.object({
  sph: str,
  cyl: str,
  axis: str,
  bcva: str,
  nearVision: str,
});

const rgpSphericalEquivalenceEyeSchema = z.object({
  sph: str,
  bcva: str,
  nearVision: str,
});

const rgpFinalEyeSchema = z.object({
  baseCurveMm: str,
  power: str,
  diaMm: str,
  ozMm: str,
  tint: str,
  pcr1: str,
  pcr2: str,
  bcva: str,
  addNearValue: str,
  addNearSelect: str,
  remarks: str,
  notes: str,
});

export const rgpLensSchema = z.object({
  insertedTrialsOd: z.array(insertedClTrialRowSchema).default([]),
  insertedTrialsOs: z.array(insertedClTrialRowSchema).default([]),
  fittingAssessmentOd: rgpFittingEyeSchema,
  fittingAssessmentOs: rgpFittingEyeSchema,
  overRefractionOd: overClRefractionEyeSchema,
  overRefractionOs: overClRefractionEyeSchema,
  overAcceptanceOd: overClAcceptanceEyeSchema,
  overAcceptanceOs: overClAcceptanceEyeSchema,
  sphericalEquivalenceOd: rgpSphericalEquivalenceEyeSchema,
  sphericalEquivalenceOs: rgpSphericalEquivalenceEyeSchema,
  finalParametersOd: rgpFinalEyeSchema,
  finalParametersOs: rgpFinalEyeSchema,
  careRegimenExplained: z.boolean().default(false),
  adviceToPatient: str,
});

export type RgpLensData = z.infer<typeof rgpLensSchema>;

// =============================================================================
// 4. Scleral Lens Fitting Assessment (Scleral Lens Fitting.pdf & Scleral Lens.pdf)
// =============================================================================
const scleralTrialParamsSchema = z.object({
  id: str,
  od: z.object({
    lensNumber: str,
    vault: str,
    dia: str,
    baseCurve: str,
    power: str,
    eccentricity: str,
    hapticInnerSurface: str,
    hapticOuterSurface: str,
    toricity: str,
    impression: str,
  }),
  os: z.object({
    lensNumber: str,
    vault: str,
    dia: str,
    baseCurve: str,
    power: str,
    eccentricity: str,
    hapticInnerSurface: str,
    hapticOuterSurface: str,
    toricity: str,
    impression: str,
  }),
});

const scleralFittingEyeSchema = z.object({
  vault: str,
  haptic: str,
  mhc: str,
  edgeLift: str,
  impingement: str,
  lensMovement: str,
  conjunctivalCrowding: str,
  frontSurfaceDebris: str,
  debriCollection: str,
});

export const scleralLensSchema = z.object({
  averageWearingTimeHrs: str,
  wearingRemarks: str,
  ageOfContactLensYears: str,
  ageOfContactLensMonths: str,
  wakingWearingTimeHrs: str,
  usageOfSaline: str,
  dailyCleaner: str,
  historySleepingWithCl: str,
  parameterTrials: z.array(scleralTrialParamsSchema).default([]),
  visionUnit: str,
  distanceVisionOd: str,
  distanceVisionOs: str,
  nearVisionOd: str,
  nearVisionOs: str,
  overAcceptanceOd: overClAcceptanceEyeSchema.extend({ addNear: str }),
  overAcceptanceOs: overClAcceptanceEyeSchema.extend({ addNear: str }),
  fittingAssessmentOd: scleralFittingEyeSchema,
  fittingAssessmentOs: scleralFittingEyeSchema,
  corneaOdNotes: str,
  corneaOsNotes: str,
  impressionOfFitOd: str,
  impressionOfFitOs: str,
  finalAdjustmentOd: str,
  finalAdjustmentOs: str,
  remarksOd: str,
  remarksOs: str,
  preOrderTrainingSession: str,
  advice: str,
});

export type ScleralLensData = z.infer<typeof scleralLensSchema>;

// =============================================================================
// 5. Soft Contact Lens (Soft Lens Parameter.pdf)
// =============================================================================
const softFittingEyeSchema = z.object({
  coverage: str,
  centrationXMm: str,
  centrationYMm: str,
  displacement: str,
  movementAmountMm: str,
  lagType: str,
  lagMm: str,
  tightnessPercent: str,
  fluting: str,
  rotationDeg: str,
  rotationDirection: str,
  impression: str,
});

const softFinalEyeSchema = z.object({
  baseCurveMm: str,
  sph: str,
  cyl: str,
  axis: str,
  diameterMm: str,
  bcva: str,
  addNearValue: str,
  addNearSelect: str,
  remarks: str,
  notes: str,
});

export const softContactLensSchema = z.object({
  insertedTrialsOd: z.array(insertedClTrialRowSchema).default([]),
  insertedTrialsOs: z.array(insertedClTrialRowSchema).default([]),
  fittingAssessmentOd: softFittingEyeSchema,
  fittingAssessmentOs: softFittingEyeSchema,
  overRefractionOd: overClRefractionEyeSchema,
  overRefractionOs: overClRefractionEyeSchema,
  overAcceptanceOd: overClAcceptanceEyeSchema,
  overAcceptanceOs: overClAcceptanceEyeSchema,
  sphericalEquivalenceOd: overClRefractionEyeSchema,
  sphericalEquivalenceOs: overClRefractionEyeSchema,
  finalParametersOd: softFinalEyeSchema,
  finalParametersOs: softFinalEyeSchema,
  careRegimenExplained: z.boolean().default(false),
  adviceToPatient: str,
});

export type SoftContactLensData = z.infer<typeof softContactLensSchema>;

// =============================================================================
// 6. General OPD Consultation (Visual Eyez Printed Pad Layout)
// =============================================================================
const generalInvestigationRowSchema = z.object({
  checked: z.boolean().default(false),
  name: str,
});

/** One row of Plan & Management. `setting` is empty until someone chooses Clinic or Tele. */
const generalPlanRowSchema = z.object({
  name: str,
  setting: z.enum(["", "clinic", "tele", "home"]).default(""),
  eye: str,
  frequency: str,
  duration: str,
  notes: str,
});

const generalUnaidedSchema = z.object({
  odDistance: str,
  odPh: str,
  odNear: str,
  osDistance: str,
  osPh: str,
  osNear: str,
});

const generalAidedPgpSchema = z.object({
  odSph: str,
  odCyl: str,
  odAxis: str,
  odVa: str,
  osSph: str,
  osCyl: str,
  osAxis: str,
  osVa: str,
  addPower: str,
  addVa: str,
  wfdt: str,
  coverTest: str,
  stereoacuity: str,
  pupillaryResponse: str,
});

const generalPrescriptionSchema = z.object({
  odSph: str,
  odCyl: str,
  odAxis: str,
  odBcva: str,
  osSph: str,
  osCyl: str,
  osAxis: str,
  osBcva: str,
  addPower: str,
  addBcva: str,
});

export const DEFAULT_GENERAL_INVESTIGATIONS = [
  { checked: false, name: "" },
  { checked: false, name: "" },
  { checked: false, name: "" },
  { checked: false, name: "" },
  { checked: false, name: "" },
  { checked: false, name: "" },
] as const;

export const generalOpdSchema = z.object({
  referredBy: str,
  place: str,
  chiefComplaint: str, // C/O
  durationValue: str,
  durationUnit: z.enum(["days", "weeks", "months"]).default("days"),
  historyChecklist: z.array(z.string()).default([]), // DM, HTN, Thyroid, Migraine, TBI, Stroke, Learning Issues, Surgery, Others
  customHistoryItems: z.array(z.string()).default([]),
  historyDetails: z.record(z.string(), z.array(z.string())).default({}),
  historyOthers: str,
  clinicalHistoryTags: z.array(z.string()).default([]),
  investigations: z
    .array(generalInvestigationRowSchema)
    .default(() => DEFAULT_GENERAL_INVESTIGATIONS.map((row) => ({ ...row }))),
  unaided: generalUnaidedSchema.default({
    odDistance: "",
    odPh: "",
    odNear: "",
    osDistance: "",
    osPh: "",
    osNear: "",
  }),
  aidedPgp: generalAidedPgpSchema.default({
    odSph: "",
    odCyl: "",
    odAxis: "",
    odVa: "",
    osSph: "",
    osCyl: "",
    osAxis: "",
    osVa: "",
    addPower: "",
    addVa: "",
    wfdt: "",
    coverTest: "",
    stereoacuity: "",
    pupillaryResponse: "",
  }),
  prescription: generalPrescriptionSchema.default({
    odSph: "",
    odCyl: "",
    odAxis: "",
    odBcva: "",
    osSph: "",
    osCyl: "",
    osAxis: "",
    osBcva: "",
    addPower: "",
    addBcva: "",
  }),
  remarks: str,
  ocularExamination: str,
  diagnosisSummary: str,
  planItems: z.array(generalPlanRowSchema).default([]),
  advice: str,
  followUpDate: str,
});

export type GeneralOpdData = z.infer<typeof generalOpdSchema>;

// =============================================================================
// 7. Refraction Clinical Form (emr_refraction_clinical_form.html)
// =============================================================================
const refractionEyeVaSchema = z.object({
  unaidedDist: str,
  unaidedNear: str,
  aidedGlassesDist: str,
  aidedGlassesNear: str,
  aidedClDist: str,
  aidedClNear: str,
  pinhole: str,
  nvVal: str,
  nvRs: str,
  nvCms: str,
  nvChart: str,
  colorVision: str,
  tac: str,
  stereopsis: str,
  amsler: str,
  misc: str,
});

const refractionPgpEntrySchema = z.object({
  id: str,
  reSph: str,
  reCyl: str,
  reAxis: str,
  reAdd: str,
  leSph: str,
  leCyl: str,
  leAxis: str,
  leAdd: str,
  lensType: str,
  remarks: str,
});

const refractionRetinoEyeSchema = z.object({
  vPower: str,
  hPower: str,
  vAxis: str,
  hAxis: str,
  method: str,
  sph: str,
  cyl: str,
  axis: str,
  notes: str,
});

const refractionRetinoBlockSchema = z.object({
  id: str,
  re: refractionRetinoEyeSchema,
  le: refractionRetinoEyeSchema,
});

const refractionTableEyeSchema = z.object({
  sph: str,
  cyl: str,
  axis: str,
  prism: str,
  base: str,
  bcva: str,
  addVal: str,
  addNv: str,
  remarks: str,
});

const EMPTY_REFRACTION_EYE_VA = {
  unaidedDist: "",
  unaidedNear: "",
  aidedGlassesDist: "",
  aidedGlassesNear: "",
  aidedClDist: "",
  aidedClNear: "",
  pinhole: "",
  nvVal: "",
  nvRs: "",
  nvCms: "",
  nvChart: "",
  colorVision: "",
  tac: "",
  stereopsis: "",
  amsler: "",
  misc: "",
};

const EMPTY_REFRACTION_RETINO_EYE = {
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

const EMPTY_REFRACTION_TABLE_EYE = {
  sph: "",
  cyl: "",
  axis: "",
  prism: "",
  base: "",
  bcva: "",
  addVal: "",
  addNv: "",
  remarks: "",
};

export const refractionSchema = z.object({
  vaUnit: z.enum(["Meter", "Inch", "Feet", "LogMAR"]).default("Meter"),
  vaRe: refractionEyeVaSchema.default({ ...EMPTY_REFRACTION_EYE_VA }),
  vaLe: refractionEyeVaSchema.default({ ...EMPTY_REFRACTION_EYE_VA }),
  ishiharaRe: str,
  ishiharaLe: str,
  pgpDistanceType: z.enum(["Distance", "Near", "Bifocal", "Progressive"]).default("Distance"),
  pgpEntries: z.array(refractionPgpEntrySchema).default([
    {
      id: "pgp-1",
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
    },
  ]),
  retinoscopyBlocks: z.array(refractionRetinoBlockSchema).default([
    {
      id: "retino-1",
      re: { ...EMPTY_REFRACTION_RETINO_EYE },
      le: { ...EMPTY_REFRACTION_RETINO_EYE },
    },
    {
      id: "retino-2",
      re: { ...EMPTY_REFRACTION_RETINO_EYE },
      le: { ...EMPTY_REFRACTION_RETINO_EYE },
    },
  ]),
  fsrRe: refractionTableEyeSchema.default({ ...EMPTY_REFRACTION_TABLE_EYE }),
  fsrLe: refractionTableEyeSchema.default({ ...EMPTY_REFRACTION_TABLE_EYE }),
  gpRe: refractionTableEyeSchema.default({ ...EMPTY_REFRACTION_TABLE_EYE, addVal: "0.00" }),
  gpLe: refractionTableEyeSchema.default({ ...EMPTY_REFRACTION_TABLE_EYE, addVal: "0.00" }),
  intermediateVisionOpen: z.boolean().default(false),
  ivReAdd: str,
  ivLeAdd: str,
  ivWorkingDistanceCm: str,
  ivNotes: str,
  lensMaterial: str,
  lensType: str,
  lensTint: str,
  lensSurfaceCoating: str,
  modeOfWear: str,
  frameMaterial: str,
  specialityLens: str,
  specialInstruction: str,
  dispensingRemarks: str,
  refractionDiagnosis: str,
  refractionDiagnosisNotes: str,
});

export type RefractionData = z.infer<typeof refractionSchema>;

// =============================================================================
// 8. Case Sheet — Case History
// =============================================================================

const caseSheetComplaintSchema = z.object({
  id: str,
  complaint: str,
  eye: str,
  durationValue: str,
  durationUnit: z.string().default("Days"),
});

const caseSheetPastIllnessSchema = z.object({
  id: str,
  disease: str,
  durationValue: str,
  durationUnit: z.string().default("Days"),
});

const caseSheetFamilyHistorySchema = z.object({
  id: str,
  relation: str,
  disease: str,
});

const caseSheetSurgerySchema = z.object({
  id: str,
  procedure: str,
  eye: str,
  date: str,
  remarks: str,
});

export const caseSheetSchema = z.object({
  chiefComplaints: z.array(caseSheetComplaintSchema).default([
    { id: "cc-1", complaint: "", eye: "", durationValue: "", durationUnit: "Days" },
  ]),
  chiefComplaintsNotes: str,
  heightCms: str,
  weightKgs: str,
  bmi: str,
  bpSystolic: str,
  bpDiastolic: str,
  historyPresentIllness: str,
  pastIllnesses: z.array(caseSheetPastIllnessSchema).default([
    { id: "pi-1", disease: "", durationValue: "", durationUnit: "Days" },
  ]),
  historyPastIllnessNotes: str,
  familyHistoryRows: z.array(caseSheetFamilyHistorySchema).default([
    { id: "fh-1", relation: "", disease: "" },
  ]),
  familyHistoryNotes: str,
  surgeries: z.array(caseSheetSurgerySchema).default([
    { id: "sx-1", procedure: "", eye: "", date: "", remarks: "" },
  ]),
  surgeriesNotes: str,
  allergies: str,
  currentTreatment: str,
  personalHistory: str,
  nutritionalAssessment: str,
  differentlyAbled: z.string().default("No"),
  generalExamination: str,
  systemicExamination: str,
  psychosocialAssessment: str,
});

export type CaseSheetData = z.infer<typeof caseSheetSchema>;

export type AnyOpdWorkupData =
  | OrthopticsBvData
  | MyopiaCaseSheetData
  | RgpLensData
  | ScleralLensData
  | SoftContactLensData
  | GeneralOpdData
  | RefractionData
  | CaseSheetData;

export function validateWorkupData(
  reason: OpdWorkupReason,
  rawData: unknown
): { success: true; data: AnyOpdWorkupData } | { success: false; error: z.ZodError } {
  const input = rawData && typeof rawData === "object" ? rawData : {};
  switch (reason) {
    case "ORTHOPTICS_BV":
      return orthopticsBvSchema.safeParse(input);
    case "MYOPIA_CASE_SHEET":
      return myopiaCaseSheetSchema.safeParse(input);
    case "RGP_LENS":
      return rgpLensSchema.safeParse(input);
    case "SCLERAL_LENS":
      return scleralLensSchema.safeParse(input);
    case "SOFT_CONTACT_LENS":
      return softContactLensSchema.safeParse(input);
    case "REFRACTION":
      return refractionSchema.safeParse(input);
    case "CASE_SHEET":
      return caseSheetSchema.safeParse(input);
    case "GENERAL_OPD":
    default:
      return generalOpdSchema.safeParse(input);
  }
}

export function createEmptyWorkupData(reason: OpdWorkupReason): AnyOpdWorkupData {
  switch (reason) {
    case "ORTHOPTICS_BV":
      return {
        chiefComplaints: "",
        distanceBcva: { right: "", left: "", both: "" },
        nearBcva: { right: "", left: "", both: "" },
        retinoscopyEntries: [
          {
            id: "ret-1",
            rightEye: { top: "", bottom: "", left: "", right: "", method: "", sph: "", cyl: "", axis: "", notes: "" },
            leftEye: { top: "", bottom: "", left: "", right: "", method: "", sph: "", cyl: "", axis: "", notes: "" },
          },
        ],
        npa: { method: "", odCm: "", osCm: "", ouCm: "" },
        npc: { ouCm1: "", target1: "", ouCm2: "", target2: "" },
        accommodativeFacility: { odCpm: "", osCpm: "", ouCpm: "", flipperUsedD: "" },
        vergenceFacility: { ouCpm: "", flipperUsedPrism: "" },
        fusionVergenceRange: {
          withPrismBar: "",
          nfvBlur: "",
          nfvBreak: "",
          nfvRecovery: "",
          pfvBlur: "",
          pfvBreak: "",
          pfvRecovery: "",
        },
        vts: { workingDistanceInches: "", biBreak: "", biRecovery: "", boBreak: "", boRecovery: "", notes: "" },
        nra: "",
        pra: "",
        sphericalAdds: { odPlus: "", odMinus: "", osPlus: "", osMinus: "" },
        otherInvestigations: "",
        otherComments: "",
      };
    case "MYOPIA_CASE_SHEET":
      return {
        notes: "",
        ageOfApparentOnsetYears: "",
        usingSpectaclesSinceYears: "",
        usingContactLensYears: "",
        currentSpectaclePower: {
          date: new Date().toISOString().slice(0, 10),
          rightEye: { sph: "", cyl: "", axis: "", prism: "", base: "0", bcva: "", addNear: "", remarks: "" },
          leftEye: { sph: "", cyl: "", axis: "", prism: "", base: "0", bcva: "", addNear: "", remarks: "" },
        },
        historicalSpectaclePowers: [
          { id: "spec-1", date: "", rightSph: "", rightCyl: "", rightAxis: "", rightRemarks: "", leftSph: "", leftCyl: "", leftAxis: "", leftRemarks: "" },
        ],
        antiMyopiaStrategy: "",
        antiMyopiaComments: "",
        familyHistory: {
          myopicParentsCount: "",
          myopicParentsType: "",
          myopicParentsNotes: "",
          myopicSiblingsCount: "",
          myopicSiblingsType: "",
          myopicSiblingsNotes: "",
        },
        lifestyle: {
          outdoorWeekdaysValue: "",
          outdoorWeekdaysUnit: "Hours",
          outdoorWeekdaysNotes: "",
          outdoorWeekendsValue: "",
          outdoorWeekendsUnit: "Hours",
          outdoorWeekendsNotes: "",
          nearWorkWeekdaysValue: "",
          nearWorkWeekdaysUnit: "Hours",
          nearWorkWeekdaysNotes: "",
          nearWorkWeekendsValue: "",
          nearWorkWeekendsUnit: "Hours",
          nearWorkWeekendsNotes: "",
          viewingDistanceType: "",
          viewingDistanceCm: "",
          hobbyOfReading: "",
          sleepQuality: "",
          readsWritesBeforeBed: "",
          usesSmartphoneBeforeSleep: "",
          bedLightOnWhileSleeping: "",
        },
        axialLengthEntries: [{ id: "ax-1", rightEye: "", leftEye: "", date: "", comments: "" }],
        relativePeripheralRefraction: { temporalRight: "", temporalLeft: "", nasalRight: "", nasalLeft: "" },
        others: {
          leadLagType: "",
          leadLagValue: "",
          leadLagUnit: "",
          leadLagNotes: "",
          phoriaDistanceType: "",
          phoriaDistanceNotes: "",
          phoriaNearType: "",
          phoriaNearNotes: "",
          miscellaneous: "",
        },
      };
    case "RGP_LENS":
      return {
        insertedTrialsOd: [{ id: "rgp-od-1", baseCurveMm: "", sph: "", cyl: "", axis: "", diameterMm: "", remarks: "", result: "" }],
        insertedTrialsOs: [{ id: "rgp-os-1", baseCurveMm: "", sph: "", cyl: "", axis: "", diameterMm: "", remarks: "", result: "" }],
        fittingAssessmentOd: { mode: "dynamic", position: "", stability: "", centration: "", movementType: "", movementAmountMm: "", movementSpeed: "", movementDirection: "", opticZoneCoveringPupil: "" },
        fittingAssessmentOs: { mode: "dynamic", position: "", stability: "", centration: "", movementType: "", movementAmountMm: "", movementSpeed: "", movementDirection: "", opticZoneCoveringPupil: "" },
        overRefractionOd: { sph: "", cyl: "", axis: "" },
        overRefractionOs: { sph: "", cyl: "", axis: "" },
        overAcceptanceOd: { sph: "", cyl: "", axis: "", bcva: "", nearVision: "" },
        overAcceptanceOs: { sph: "", cyl: "", axis: "", bcva: "", nearVision: "" },
        sphericalEquivalenceOd: { sph: "", bcva: "", nearVision: "" },
        sphericalEquivalenceOs: { sph: "", bcva: "", nearVision: "" },
        finalParametersOd: { baseCurveMm: "", power: "", diaMm: "", ozMm: "", tint: "", pcr1: "", pcr2: "", bcva: "", addNearValue: "", addNearSelect: "", remarks: "", notes: "" },
        finalParametersOs: { baseCurveMm: "", power: "", diaMm: "", ozMm: "", tint: "", pcr1: "", pcr2: "", bcva: "", addNearValue: "", addNearSelect: "", remarks: "", notes: "" },
        careRegimenExplained: false,
        adviceToPatient: "",
      };
    case "SCLERAL_LENS":
      return {
        averageWearingTimeHrs: "",
        wearingRemarks: "",
        ageOfContactLensYears: "",
        ageOfContactLensMonths: "",
        wakingWearingTimeHrs: "",
        usageOfSaline: "",
        dailyCleaner: "",
        historySleepingWithCl: "",
        parameterTrials: [
          {
            id: "scl-1",
            od: { lensNumber: "", vault: "", dia: "", baseCurve: "", power: "", eccentricity: "", hapticInnerSurface: "", hapticOuterSurface: "", toricity: "", impression: "" },
            os: { lensNumber: "", vault: "", dia: "", baseCurve: "", power: "", eccentricity: "", hapticInnerSurface: "", hapticOuterSurface: "", toricity: "", impression: "" },
          },
        ],
        visionUnit: "Feet",
        distanceVisionOd: "",
        distanceVisionOs: "",
        nearVisionOd: "",
        nearVisionOs: "",
        overAcceptanceOd: { sph: "", cyl: "", axis: "", bcva: "", nearVision: "", addNear: "" },
        overAcceptanceOs: { sph: "", cyl: "", axis: "", bcva: "", nearVision: "", addNear: "" },
        fittingAssessmentOd: { vault: "", haptic: "", mhc: "", edgeLift: "", impingement: "", lensMovement: "", conjunctivalCrowding: "", frontSurfaceDebris: "", debriCollection: "" },
        fittingAssessmentOs: { vault: "", haptic: "", mhc: "", edgeLift: "", impingement: "", lensMovement: "", conjunctivalCrowding: "", frontSurfaceDebris: "", debriCollection: "" },
        corneaOdNotes: "",
        corneaOsNotes: "",
        impressionOfFitOd: "",
        impressionOfFitOs: "",
        finalAdjustmentOd: "",
        finalAdjustmentOs: "",
        remarksOd: "",
        remarksOs: "",
        preOrderTrainingSession: "",
        advice: "",
      };
    case "SOFT_CONTACT_LENS":
      return {
        insertedTrialsOd: [{ id: "soft-od-1", baseCurveMm: "", sph: "", cyl: "", axis: "", diameterMm: "", remarks: "", result: "" }],
        insertedTrialsOs: [{ id: "soft-os-1", baseCurveMm: "", sph: "", cyl: "", axis: "", diameterMm: "", remarks: "", result: "" }],
        fittingAssessmentOd: { coverage: "", centrationXMm: "", centrationYMm: "", displacement: "", movementAmountMm: "", lagType: "", lagMm: "", tightnessPercent: "", fluting: "", rotationDeg: "", rotationDirection: "", impression: "" },
        fittingAssessmentOs: { coverage: "", centrationXMm: "", centrationYMm: "", displacement: "", movementAmountMm: "", lagType: "", lagMm: "", tightnessPercent: "", fluting: "", rotationDeg: "", rotationDirection: "", impression: "" },
        overRefractionOd: { sph: "", cyl: "", axis: "" },
        overRefractionOs: { sph: "", cyl: "", axis: "" },
        overAcceptanceOd: { sph: "", cyl: "", axis: "", bcva: "", nearVision: "" },
        overAcceptanceOs: { sph: "", cyl: "", axis: "", bcva: "", nearVision: "" },
        sphericalEquivalenceOd: { sph: "", cyl: "", axis: "" },
        sphericalEquivalenceOs: { sph: "", cyl: "", axis: "" },
        finalParametersOd: { baseCurveMm: "", sph: "", cyl: "", axis: "", diameterMm: "", bcva: "", addNearValue: "", addNearSelect: "", remarks: "", notes: "" },
        finalParametersOs: { baseCurveMm: "", sph: "", cyl: "", axis: "", diameterMm: "", bcva: "", addNearValue: "", addNearSelect: "", remarks: "", notes: "" },
        careRegimenExplained: false,
        adviceToPatient: "",
      };
    case "REFRACTION":
      return {
        vaUnit: "Meter",
        vaRe: { ...EMPTY_REFRACTION_EYE_VA },
        vaLe: { ...EMPTY_REFRACTION_EYE_VA },
        ishiharaRe: "",
        ishiharaLe: "",
        pgpDistanceType: "Distance",
        pgpEntries: [
          {
            id: "pgp-1",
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
          },
        ],
        retinoscopyBlocks: [
          {
            id: "retino-1",
            re: { ...EMPTY_REFRACTION_RETINO_EYE },
            le: { ...EMPTY_REFRACTION_RETINO_EYE },
          },
          {
            id: "retino-2",
            re: { ...EMPTY_REFRACTION_RETINO_EYE },
            le: { ...EMPTY_REFRACTION_RETINO_EYE },
          },
        ],
        fsrRe: { ...EMPTY_REFRACTION_TABLE_EYE },
        fsrLe: { ...EMPTY_REFRACTION_TABLE_EYE },
        gpRe: { ...EMPTY_REFRACTION_TABLE_EYE, addVal: "0.00" },
        gpLe: { ...EMPTY_REFRACTION_TABLE_EYE, addVal: "0.00" },
        intermediateVisionOpen: false,
        ivReAdd: "",
        ivLeAdd: "",
        ivWorkingDistanceCm: "",
        ivNotes: "",
        lensMaterial: "",
        lensType: "",
        lensTint: "",
        lensSurfaceCoating: "",
        modeOfWear: "",
        frameMaterial: "",
        specialityLens: "",
        specialInstruction: "",
        dispensingRemarks: "",
        refractionDiagnosis: "",
        refractionDiagnosisNotes: "",
      };
    case "CASE_SHEET":
      return {
        chiefComplaints: [
          { id: "cc-1", complaint: "", eye: "", durationValue: "", durationUnit: "Days" },
        ],
        chiefComplaintsNotes: "",
        heightCms: "",
        weightKgs: "",
        bmi: "",
        bpSystolic: "",
        bpDiastolic: "",
        historyPresentIllness: "",
        pastIllnesses: [
          { id: "pi-1", disease: "", durationValue: "", durationUnit: "Days" },
        ],
        historyPastIllnessNotes: "",
        familyHistoryRows: [{ id: "fh-1", relation: "", disease: "" }],
        familyHistoryNotes: "",
        surgeries: [{ id: "sx-1", procedure: "", eye: "", date: "", remarks: "" }],
        surgeriesNotes: "",
        allergies: "",
        currentTreatment: "",
        personalHistory: "",
        nutritionalAssessment: "",
        differentlyAbled: "No",
        generalExamination: "",
        systemicExamination: "",
        psychosocialAssessment: "",
      };
    case "GENERAL_OPD":
    default:
      return {
        referredBy: "",
        place: "",
        chiefComplaint: "",
        durationValue: "",
        durationUnit: "days",
        historyChecklist: [],
        customHistoryItems: [],
        historyDetails: {},
        historyOthers: "",
        clinicalHistoryTags: [],
        investigations: DEFAULT_GENERAL_INVESTIGATIONS.map((row) => ({ ...row })),
        unaided: {
          odDistance: "",
          odPh: "",
          odNear: "",
          osDistance: "",
          osPh: "",
          osNear: "",
        },
        aidedPgp: {
          odSph: "",
          odCyl: "",
          odAxis: "",
          odVa: "",
          osSph: "",
          osCyl: "",
          osAxis: "",
          osVa: "",
          addPower: "",
          addVa: "",
          wfdt: "",
          coverTest: "",
          stereoacuity: "",
          pupillaryResponse: "",
        },
        prescription: {
          odSph: "",
          odCyl: "",
          odAxis: "",
          odBcva: "",
          osSph: "",
          osCyl: "",
          osAxis: "",
          osBcva: "",
          addPower: "",
          addBcva: "",
        },
        remarks: "",
        ocularExamination: "",
        diagnosisSummary: "",
        planItems: [],
        advice: "",
        followUpDate: "",
      };
  }
}

export const upsertOpdConsultationSchema = z.object({
  appointmentId: z.string().uuid().optional().nullable(),
  patientId: z.string().uuid(),
  doctorId: z.string().uuid().optional().nullable(),
  workupReason: opdWorkupReasonSchema,
  workupData: z.record(z.string(), z.unknown()),
  chiefComplaints: z.array(z.string()).optional(),
  physicalExamination: z.string().optional().nullable(),
  advice: z.string().optional().nullable(),
  followUpDate: z.string().optional().nullable(),
  /** `updatedAt` of the version the edits started from, null for a new form. */
  expectedUpdatedAt: z.string().datetime().optional().nullable(),
  /** Saved while typing. Never changes a finalized form. */
  autosave: z.boolean().optional(),
});
