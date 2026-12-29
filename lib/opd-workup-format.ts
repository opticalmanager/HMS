/**
 * Shared formatting helpers for OPD workup data.
 *
 * Workup payloads are nested objects/arrays (e.g. `distanceBcva: { right, left, both }`,
 * `retinoscopyEntries: [{ rightEye: {...}, leftEye: {...} }]`). These helpers render
 * them into human-readable labels/values for patient cards, document modals and printouts.
 */

export const WORKUP_INTERNAL_KEYS = new Set<string>([
  "internalDictationTranscript",
  "source",
  "capturedAt",
]);

export const WORKUP_KEY_LABELS: Record<string, string> = {
  // Internal / metadata keys (never rendered)
  id: "",
  internalDictationTranscript: "",
  source: "",
  capturedAt: "",

  // Orthoptics & Binocular Vision
  chiefComplaints: "Chief Complaints",
  distanceBcva: "Distance BCVA",
  nearBcva: "Near BCVA",
  retinoscopyEntries: "Retinoscopy Entries",
  npa: "NPA",
  npc: "NPC",
  accommodativeFacility: "Accommodative Facility",
  vergenceFacility: "Vergence Facility",
  fusionVergenceRange: "Fusion Vergence Range",
  vts: "VTS",
  nra: "NRA",
  pra: "PRA",
  sphericalAdds: "Spherical Adds",
  otherInvestigations: "Other Investigations",
  otherComments: "Other Comments",

  // Shared eye / refraction keys
  right: "Right",
  left: "Left",
  both: "Both",
  top: "Top",
  bottom: "Bottom",
  method: "Method",
  sph: "SPH",
  cyl: "CYL",
  axis: "Axis",
  notes: "Notes",
  rightEye: "Right Eye",
  leftEye: "Left Eye",
  od: "OD",
  os: "OS",
  ou: "OU",
  odCm: "OD (cm)",
  osCm: "OS (cm)",
  ouCm: "OU (cm)",
  ouCm1: "OU (cm) #1",
  target1: "Target #1",
  ouCm2: "OU (cm) #2",
  target2: "Target #2",
  odCpm: "OD (cpm)",
  osCpm: "OS (cpm)",
  ouCpm: "OU (cpm)",
  flipperUsedD: "Flipper Used (D)",
  flipperUsedPrism: "Flipper Used (Prism)",
  withPrismBar: "With Prism Bar",
  nfvBlur: "NFV Blur",
  nfvBreak: "NFV Break",
  nfvRecovery: "NFV Recovery",
  pfvBlur: "PFV Blur",
  pfvBreak: "PFV Break",
  pfvRecovery: "PFV Recovery",
  workingDistanceInches: "Working Distance (inches)",
  biBreak: "BI Break",
  biRecovery: "BI Recovery",
  boBreak: "BO Break",
  boRecovery: "BO Recovery",
  odPlus: "OD Plus",
  odMinus: "OD Minus",
  osPlus: "OS Plus",
  osMinus: "OS Minus",

  // Myopia case sheet
  ageOfApparentOnsetYears: "Age of Apparent Onset (years)",
  usingSpectaclesSinceYears: "Using Spectacles Since (years)",
  usingContactLensYears: "Using Contact Lens (years)",
  currentSpectaclePower: "Current Spectacle Power",
  historicalSpectaclePowers: "Historical Spectacle Powers",
  antiMyopiaStrategy: "Anti-Myopia Strategy",
  antiMyopiaComments: "Anti-Myopia Comments",
  familyHistory: "Family History",
  lifestyle: "Lifestyle",
  axialLengthEntries: "Axial Length Entries",
  relativePeripheralRefraction: "Relative Peripheral Refraction",
  others: "Others",
  date: "Date",
  prism: "Prism",
  base: "Base",
  bcva: "BCVA",
  addNear: "Add Near",
  remarks: "Remarks",
  rightSph: "Right SPH",
  rightCyl: "Right CYL",
  rightAxis: "Right Axis",
  rightRemarks: "Right Remarks",
  leftSph: "Left SPH",
  leftCyl: "Left CYL",
  leftAxis: "Left Axis",
  leftRemarks: "Left Remarks",
  comments: "Comments",
  myopicParentsCount: "Myopic Parents Count",
  myopicParentsType: "Myopic Parents Type",
  myopicParentsNotes: "Myopic Parents Notes",
  myopicSiblingsCount: "Myopic Siblings Count",
  myopicSiblingsType: "Myopic Siblings Type",
  myopicSiblingsNotes: "Myopic Siblings Notes",
  outdoorWeekdaysValue: "Outdoor Weekdays Value",
  outdoorWeekdaysUnit: "Outdoor Weekdays Unit",
  outdoorWeekdaysNotes: "Outdoor Weekdays Notes",
  outdoorWeekendsValue: "Outdoor Weekends Value",
  outdoorWeekendsUnit: "Outdoor Weekends Unit",
  outdoorWeekendsNotes: "Outdoor Weekends Notes",
  nearWorkWeekdaysValue: "Near Work Weekdays Value",
  nearWorkWeekdaysUnit: "Near Work Weekdays Unit",
  nearWorkWeekdaysNotes: "Near Work Weekdays Notes",
  nearWorkWeekendsValue: "Near Work Weekends Value",
  nearWorkWeekendsUnit: "Near Work Weekends Unit",
  nearWorkWeekendsNotes: "Near Work Weekends Notes",
  viewingDistanceType: "Viewing Distance Type",
  viewingDistanceCm: "Viewing Distance (cm)",
  hobbyOfReading: "Hobby of Reading",
  sleepQuality: "Sleep Quality",
  readsWritesBeforeBed: "Reads/Writes Before Bed",
  usesSmartphoneBeforeSleep: "Uses Smartphone Before Sleep",
  bedLightOnWhileSleeping: "Bed Light On While Sleeping",
  temporalRight: "Temporal Right",
  temporalLeft: "Temporal Left",
  nasalRight: "Nasal Right",
  nasalLeft: "Nasal Left",
  leadLagType: "Lead/Lag Type",
  leadLagValue: "Lead/Lag Value",
  leadLagUnit: "Lead/Lag Unit",
  leadLagNotes: "Lead/Lag Notes",
  phoriaDistanceType: "Phoria Distance Type",
  phoriaDistanceNotes: "Phoria Distance Notes",
  phoriaNearType: "Phoria Near Type",
  phoriaNearNotes: "Phoria Near Notes",
  miscellaneous: "Miscellaneous",

  // RGP / Soft contact lens
  insertedTrialsOd: "Inserted Trials (OD)",
  insertedTrialsOs: "Inserted Trials (OS)",
  fittingAssessmentOd: "Fitting Assessment (OD)",
  fittingAssessmentOs: "Fitting Assessment (OS)",
  overRefractionOd: "Over-Refraction (OD)",
  overRefractionOs: "Over-Refraction (OS)",
  overAcceptanceOd: "Over-Acceptance (OD)",
  overAcceptanceOs: "Over-Acceptance (OS)",
  sphericalEquivalenceOd: "Spherical Equivalence (OD)",
  sphericalEquivalenceOs: "Spherical Equivalence (OS)",
  finalParametersOd: "Final Parameters (OD)",
  finalParametersOs: "Final Parameters (OS)",
  careRegimenExplained: "Care Regimen Explained",
  adviceToPatient: "Advice to Patient",
  baseCurveMm: "Base Curve (mm)",
  diameterMm: "Diameter (mm)",
  result: "Result",
  mode: "Mode",
  position: "Position",
  stability: "Stability",
  centration: "Centration",
  movementType: "Movement Type",
  movementAmountMm: "Movement Amount (mm)",
  movementSpeed: "Movement Speed",
  movementDirection: "Movement Direction",
  opticZoneCoveringPupil: "Optic Zone Covering Pupil",
  nearVision: "Near Vision",
  power: "Power",
  diaMm: "DIA (mm)",
  ozMm: "OZ (mm)",
  tint: "Tint",
  pcr1: "PCR1",
  pcr2: "PCR2",
  rgp: "RGP",
  cl: "CL",
  addNearValue: "Add Near Value",
  addNearSelect: "Add Near Select",

  // Scleral lens
  averageWearingTimeHrs: "Average Wearing Time (hrs)",
  wearingRemarks: "Wearing Remarks",
  ageOfContactLensYears: "Age of Contact Lens (years)",
  ageOfContactLensMonths: "Age of Contact Lens (months)",
  wakingWearingTimeHrs: "Waking Wearing Time (hrs)",
  usageOfSaline: "Usage of Saline",
  dailyCleaner: "Daily Cleaner",
  historySleepingWithCl: "History of Sleeping with CL",
  parameterTrials: "Parameter Trials",
  visionUnit: "Vision Unit",
  distanceVisionOd: "Distance Vision (OD)",
  distanceVisionOs: "Distance Vision (OS)",
  nearVisionOd: "Near Vision (OD)",
  nearVisionOs: "Near Vision (OS)",
  corneaOdNotes: "Cornea Notes (OD)",
  corneaOsNotes: "Cornea Notes (OS)",
  impressionOfFitOd: "Impression of Fit (OD)",
  impressionOfFitOs: "Impression of Fit (OS)",
  finalAdjustmentOd: "Final Adjustment (OD)",
  finalAdjustmentOs: "Final Adjustment (OS)",
  remarksOd: "Remarks (OD)",
  remarksOs: "Remarks (OS)",
  preOrderTrainingSession: "Pre-Order Training Session",
  advice: "Advice",
  lensNumber: "Lens Number",
  vault: "Vault",
  dia: "DIA",
  baseCurve: "Base Curve",
  eccentricity: "Eccentricity",
  hapticInnerSurface: "Haptic Inner Surface",
  hapticOuterSurface: "Haptic Outer Surface",
  toricity: "Toricity",
  impression: "Impression",
  haptic: "Haptic",
  mhc: "MHC",
  edgeLift: "Edge Lift",
  impingement: "Impingement",
  lensMovement: "Lens Movement",
  conjunctivalCrowding: "Conjunctival Crowding",
  frontSurfaceDebris: "Front Surface Debris",
  debriCollection: "Debris Collection",

  // Soft contact lens fitting
  coverage: "Coverage",
  centrationXMm: "Centration X (mm)",
  centrationYMm: "Centration Y (mm)",
  displacement: "Displacement",
  lagType: "Lag Type",
  lagMm: "Lag (mm)",
  tightnessPercent: "Tightness (%)",
  fluting: "Fluting",
  rotationDeg: "Rotation (deg)",
  rotationDirection: "Rotation Direction",

  // General OPD (Visual Eyez Pad)
  referredBy: "Ref By",
  place: "Place",
  chiefComplaint: "C/O (Chief Complaints)",
  durationValue: "Duration",
  durationUnit: "Duration Unit",
  historyChecklist: "H/O (Medical History)",
  customHistoryItems: "Additional H/O Items",
  historyDetails: "H/O Item Details",
  historyOthers: "H/O Others",
  clinicalHistoryTags: "Clinical History Tags",
  investigations: "Investigations",
  checked: "Ordered",
  name: "Test",
  unaided: "Unaided Vision",
  odDistance: "OD Distance",
  odPh: "OD PH",
  odNear: "OD Near",
  osDistance: "OS Distance",
  osPh: "OS PH",
  osNear: "OS Near",
  aidedPgp: "Aided (PGP) & Binocular Screen",
  odSph: "OD Sph",
  odCyl: "OD Cyl",
  odAxis: "OD Axis",
  odVa: "OD VA",
  osSph: "OS Sph",
  osCyl: "OS Cyl",
  osAxis: "OS Axis",
  osVa: "OS VA",
  addPower: "Add",
  addVa: "Add VA",
  wfdt: "WFDT",
  coverTest: "Cover Test",
  stereoacuity: "Stereoacuity",
  pupillaryResponse: "Pupillary Response",
  prescription: "Optical Prescription",
  odBcva: "OD BCVA",
  osBcva: "OS BCVA",
  addBcva: "Add BCVA",
  ocularExamination: "Ocular Examination",
  diagnosisSummary: "Diagnosis Summary",
  followUpDate: "Follow-Up Date",

  // Refraction EMR Form
  vaUnit: "VA Unit",
  vaRe: "Visual Acuity (RE)",
  vaLe: "Visual Acuity (LE)",
  unaidedDist: "Unaided Distance",
  unaidedNear: "Unaided Near",
  aidedGlassesDist: "Aided Glasses (Dist)",
  aidedGlassesNear: "Aided Glasses (Near)",
  aidedClDist: "Aided CL (Dist)",
  aidedClNear: "Aided CL (Near)",
  pinhole: "Pin Hole",
  nvVal: "Near Vision",
  nvRs: "Near RS",
  nvCms: "Near Distance (cm)",
  nvChart: "Near Chart",
  colorVision: "Color Vision",
  tac: "TAC",
  stereopsis: "Stereopsis",
  amsler: "Amsler Grid",
  misc: "Miscellaneous",
  ishiharaRe: "Ishihara (RE)",
  ishiharaLe: "Ishihara (LE)",
  pgpDistanceType: "PGP Distance Type",
  pgpEntries: "PGP Entries",
  reSph: "RE Sph",
  reCyl: "RE Cyl",
  reAxis: "RE Axis",
  reAdd: "RE Add",
  leSph: "LE Sph",
  leCyl: "LE Cyl",
  leAxis: "LE Axis",
  leAdd: "LE Add",
  retinoscopyBlocks: "Retinoscopy Blocks",
  re: "Right Eye",
  le: "Left Eye",
  vPower: "Vertical Power",
  hPower: "Horizontal Power",
  vAxis: "Vertical Axis",
  hAxis: "Horizontal Axis",
  fsrRe: "Final Subjective Refraction (RE)",
  fsrLe: "Final Subjective Refraction (LE)",
  gpRe: "Glasses Prescribed (RE)",
  gpLe: "Glasses Prescribed (LE)",
  addVal: "Add",
  addNv: "Add Near Vision",
  intermediateVisionOpen: "Intermediate Vision Enabled",
  ivReAdd: "Intermediate RE Add",
  ivLeAdd: "Intermediate LE Add",
  ivWorkingDistanceCm: "Intermediate Working Distance (cm)",
  ivNotes: "Intermediate Vision Notes",
  lensMaterial: "Lens Material",
  lensType: "Lens Type",
  lensTint: "Lens Tint",
  lensSurfaceCoating: "Lens Surface Coating",
  modeOfWear: "Mode of Wear",
  frameMaterial: "Frame Material",
  specialityLens: "Speciality Lens",
  specialInstruction: "Special Instruction",
  dispensingRemarks: "Dispensing Remarks",
  refractionDiagnosis: "Refraction Diagnosis",
  refractionDiagnosisNotes: "Diagnosis Notes",

  // Case Sheet
  complaint: "Complaint",
  eye: "Eye",
  chiefComplaintsNotes: "Chief Complaints Notes",
  heightCms: "Height (cm)",
  weightKgs: "Weight (kg)",
  bmi: "BMI",
  bpSystolic: "BP Systolic (mmHg)",
  bpDiastolic: "BP Diastolic (mmHg)",
  historyPresentIllness: "History of Present Illness",
  pastIllnesses: "History of Past Illness",
  disease: "Disease",
  historyPastIllnessNotes: "Past Illness Notes",
  familyHistoryRows: "Family History Entries",
  relation: "Relation",
  familyHistoryNotes: "Family History Notes",
  surgeries: "Surgeries / Lasers",
  procedure: "Procedure",
  surgeriesNotes: "Surgeries / Lasers Notes",
  allergies: "Allergies",
  currentTreatment: "Current Treatment",
  personalHistory: "Personal History",
  nutritionalAssessment: "Nutritional Assessment",
  differentlyAbled: "Differently Abled",
  generalExamination: "General Examination",
  systemicExamination: "Systemic Examination",
  psychosocialAssessment: "Psychosocial Assessment",
};

export function formatWorkupKey(key: string): string {
  if (Object.prototype.hasOwnProperty.call(WORKUP_KEY_LABELS, key)) {
    return WORKUP_KEY_LABELS[key];
  }
  return key
    .replace(/([A-Z])/g, " $1")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function isEmptyWorkupValue(val: unknown): boolean {
  if (val === null || val === undefined) return true;
  if (typeof val === "string") return val.trim() === "";
  if (Array.isArray(val)) return val.every((item) => isEmptyWorkupValue(item));
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    if ("checked" in obj && "name" in obj && obj.checked === false) {
      return true;
    }
    return Object.entries(obj).every(([k, v]) =>
      k === "id" ? true : isEmptyWorkupValue(v)
    );
  }
  return false;
}

export function formatWorkupValue(val: unknown): string {
  if (isEmptyWorkupValue(val)) return "—";
  if (typeof val === "boolean") return val ? "Yes" : "No";
  if (Array.isArray(val)) {
    const parts = val
      .map((item) => formatWorkupValue(item))
      .filter((part) => part && part !== "—");
    if (parts.length === 0) return "—";
    const hasObjectItems = val.some(
      (item) => item !== null && typeof item === "object" && !Array.isArray(item)
    );
    return hasObjectItems
      ? parts.map((part, idx) => `Row ${idx + 1}: ${part}`).join("; ")
      : parts.join(", ");
  }
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    if ("checked" in obj && "name" in obj && typeof obj.checked === "boolean") {
      if (!obj.checked) return "—";
      return typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : "Yes";
    }
    const parts = Object.entries(obj)
      .filter(([k]) => k !== "id")
      .map(([k, v]) => {
        if (isEmptyWorkupValue(v)) return null;
        const label = formatWorkupKey(k);
        if (!label) return null;
        return `${label}: ${formatWorkupValue(v)}`;
      })
      .filter((part): part is string => Boolean(part));
    return parts.length > 0 ? parts.join(" | ") : "—";
  }
  return String(val);
}

function hasAnyClinicalEntryIgnoringDefaults(
  obj: unknown,
  ignoreKeys: Set<string>,
  visited: Set<object> = new Set()
): boolean {
  if (obj === null || obj === undefined) return false;
  if (typeof obj === "string") return obj.trim().length > 0;
  if (typeof obj === "boolean") return obj;
  if (typeof obj === "number") return obj !== 0;
  if (typeof obj === "object") {
    if (visited.has(obj)) return false;
    visited.add(obj);
  }
  if (Array.isArray(obj)) {
    return obj.some((item) => hasAnyClinicalEntryIgnoringDefaults(item, ignoreKeys, visited));
  }
  if (typeof obj === "object") {
    const rec = obj as Record<string, unknown>;
    if ("checked" in rec && "name" in rec && rec.checked === false) {
      return false;
    }
    return Object.entries(rec).some(([k, v]) => {
      if (k === "id" || ignoreKeys.has(k)) return false;
      if (k === "addVal" && String(v || "").trim() === "0.00") return false;
      if (k === "base" && String(v || "").trim() === "0") return false;
      if (k === "differentlyAbled" && String(v || "").trim() === "No") return false;
      if (k === "mode" && String(v || "").trim() === "dynamic") return false;
      if (k === "careRegimenExplained" && v === false) return false;
      if (k === "date") return false;
      return hasAnyClinicalEntryIgnoringDefaults(v, ignoreKeys, visited);
    });
  }
  return false;
}

const DEFAULT_SCAFFOLD_KEYS = new Set([
  ...Array.from(WORKUP_INTERNAL_KEYS),
  "durationUnit",
  "vaUnit",
  "pgpDistanceType",
  "visionUnit",
  "outdoorWeekdaysUnit",
  "outdoorWeekendsUnit",
  "nearWorkWeekdaysUnit",
  "nearWorkWeekendsUnit",
]);

/**
 * Determines whether a workup form JSON payload contains actual clinical input
 * (ignoring empty default scaffold values like `durationUnit: "days"`, `vaUnit: "Meter"`,
 * unchecked investigation checkboxes, `addVal: "0.00"`, `differentlyAbled: "No"`, etc.)
 * and extracts formatted printable `{ label, value }` rows.
 */
export function buildClinicalFindingsForWorkup(
  workupJson: Record<string, unknown> | null | undefined,
  extraExcludedKeys?: string[]
): {
  isFilled: boolean;
  findings: Array<{ label: string; value: string }>;
} {
  if (!workupJson || typeof workupJson !== "object") {
    return { isFilled: false, findings: [] };
  }
  const hasRealContent = hasAnyClinicalEntryIgnoringDefaults(
    workupJson,
    new Set([...DEFAULT_SCAFFOLD_KEYS, "clinicalSummary"])
  );
  if (!hasRealContent) {
    return { isFilled: false, findings: [] };
  }

  const excluded = new Set<string>([
    ...Array.from(WORKUP_INTERNAL_KEYS),
    "clinicalSummary",
    "therapies",
    ...(extraExcludedKeys || []),
  ]);

  const findings: Array<{ label: string; value: string }> = [];
  for (const [k, v] of Object.entries(workupJson)) {
    if (excluded.has(k)) continue;
    if (k === "durationUnit" && !String(workupJson.durationValue || "").trim()) continue;
    if (k === "vaUnit" || k === "visionUnit") continue;
    if (k === "pgpDistanceType" && isEmptyWorkupValue(workupJson.pgpEntries)) continue;
    if (k === "differentlyAbled" && String(v || "").trim() === "No") continue;
    if (k === "intermediateVisionOpen" && v === false) continue;
    if (k === "careRegimenExplained" && v === false) continue;
    if (
      k === "gpRe" ||
      k === "gpLe" ||
      k === "currentSpectaclePower" ||
      k === "lifestyle" ||
      k === "fittingAssessmentOd" ||
      k === "fittingAssessmentOs"
    ) {
      if (!hasAnyClinicalEntryIgnoringDefaults(v, DEFAULT_SCAFFOLD_KEYS)) continue;
    }

    const formatted = formatWorkupValue(v);
    if (!formatted || formatted === "—") continue;
    const label = formatWorkupKey(k);
    if (!label) continue;
    findings.push({ label, value: formatted });
  }

  return { isFilled: true, findings };
}