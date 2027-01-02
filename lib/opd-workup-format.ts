/**
 * Shared formatting helpers for OPD workup data.
 *
 * Workup payloads are nested objects/arrays (e.g. `distanceBcva: { right, left, both }`,
 * `retinoscopyEntries: [{ rightEye: {...}, leftEye: {...} }]`). These helpers render
 * them into human-readable labels/values for patient cards, document modals and printouts.
 */
import type {
  PrintableWorkupSection,
  PrintableWorkupSectionItem,
} from "@/components/print/PrintoutEngine";
import { plannedItems } from "@/lib/opd/therapy-plan";
import type {
  CaseSheetData,
  GeneralOpdData,
  MyopiaCaseSheetData,
  OpdWorkupReason,
  OrthopticsBvData,
  RefractionData,
  RgpLensData,
  ScleralLensData,
  SoftContactLensData,
} from "@/lib/validations/opd-workup";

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
  chiefComplaint: "Chief Complaint",
  durationValue: "Duration",
  durationUnit: "Duration Unit",
  historyChecklist: "H/O (Medical History)",
  customHistoryItems: "Additional H/O Items",
  historyDetails: "H/O Item Details",
  historyOthers: "H/O Others",
  clinicalHistoryTags: "Clinical History Tags",
  investigations: "Investigations",
  planItems: "Plan & Management",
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

function cleanStr(val: unknown): string {
  if (val === null || val === undefined) return "";
  return String(val).trim();
}

function kvItem(id: string, label: string, val: unknown): PrintableWorkupSectionItem | null {
  const s = cleanStr(val);
  return s ? { id, label, value: s } : null;
}

function compactKv(items: Array<PrintableWorkupSectionItem | null | false | undefined>): PrintableWorkupSectionItem[] {
  return items.filter((item): item is PrintableWorkupSectionItem => Boolean(item && item.value.trim()));
}

function pushExtraRecordedSection(
  sections: PrintableWorkupSection[],
  rawJson: Record<string, unknown>,
  handledKeys: Set<string>
) {
  const extraItems: PrintableWorkupSectionItem[] = [];
  for (const [k, v] of Object.entries(rawJson)) {
    if (handledKeys.has(k) || WORKUP_INTERNAL_KEYS.has(k)) continue;
    if (k === "vaUnit" || k === "visionUnit") continue;
    if (!hasAnyClinicalEntryIgnoringDefaults(v, DEFAULT_SCAFFOLD_KEYS)) continue;
    const formatted = formatWorkupValue(v);
    if (!formatted || formatted === "—") continue;
    const label = formatWorkupKey(k);
    if (!label) continue;
    extraItems.push({ id: `extra-${k}`, label, value: formatted });
  }
  if (extraItems.length > 0) {
    sections.push({
      id: "additionalFields",
      title: "Additional Recorded Findings",
      kind: "kv",
      items: extraItems,
    });
  }
}

/**
 * Builds complete, structured clinical sections & tables for any OPD form payload
 * so print previews and full-history modals render every filled section/field cleanly.
 */
export function buildStructuredWorkupSections(
  reason: OpdWorkupReason | string,
  workupJson: Record<string, unknown> | null | undefined
): PrintableWorkupSection[] {
  if (!workupJson || typeof workupJson !== "object") return [];
  const raw = workupJson;
  const sections: PrintableWorkupSection[] = [];
  const handled = new Set<string>(["therapies", ...Array.from(WORKUP_INTERNAL_KEYS)]);

  if (reason === "GENERAL_OPD") {
    const g = raw as unknown as Partial<GeneralOpdData>;
    handled.add("referredBy");
    handled.add("place");
    handled.add("chiefComplaint");
    handled.add("durationValue");
    handled.add("durationUnit");
    handled.add("historyChecklist");
    handled.add("customHistoryItems");
    handled.add("historyDetails");
    handled.add("historyOthers");
    handled.add("clinicalHistoryTags");
    handled.add("investigations");
    handled.add("unaided");
    handled.add("aidedPgp");
    handled.add("prescription");
    handled.add("remarks");
    handled.add("ocularExamination");
    handled.add("diagnosisSummary");
    handled.add("planItems");
    handled.add("advice");
    handled.add("followUpDate");
    handled.add("clinicalSummary");

    const visitMeta = compactKv([
      kvItem("referredBy", "Referred By", g.referredBy),
      kvItem("place", "Place / City", g.place),
    ]);
    if (visitMeta.length > 0) {
      sections.push({ id: "visitMeta", title: "Referral & Visit Details", kind: "kv", items: visitMeta });
    }

    if (cleanStr(g.chiefComplaint)) {
      const dur = cleanStr(g.durationValue) ? `${cleanStr(g.durationValue)} ${cleanStr(g.durationUnit) || "days"}` : "";
      sections.push({
        id: "chiefComplaint",
        title: "C/O (Chief Complaints)",
        kind: "kv",
        items: compactKv([
          { id: "complaint", label: "Chief Complaint", value: cleanStr(g.chiefComplaint) },
          dur ? { id: "duration", label: "Duration", value: dur } : null,
        ]),
      });
    }

    const historyItems: PrintableWorkupSectionItem[] = [];
    const checklist = Array.isArray(g.historyChecklist) ? g.historyChecklist : [];
    const customHist = Array.isArray(g.customHistoryItems) ? g.customHistoryItems : [];
    const allHistLabels = Array.from(new Set([...checklist, ...customHist].map(cleanStr).filter(Boolean)));
    const detailsMap = g.historyDetails && typeof g.historyDetails === "object" ? g.historyDetails : {};
    for (const label of allHistLabels) {
      const subDetails = Array.isArray(detailsMap[label])
        ? detailsMap[label].map(cleanStr).filter(Boolean)
        : [];
      historyItems.push({
        id: `ho-${label}`,
        label,
        value: subDetails.length > 0 ? subDetails.join("; ") : "Yes",
      });
    }
    for (const [key, list] of Object.entries(detailsMap)) {
      if (allHistLabels.includes(key)) continue;
      const subDetails = Array.isArray(list) ? list.map(cleanStr).filter(Boolean) : [];
      if (subDetails.length > 0) {
        historyItems.push({ id: `ho-detail-${key}`, label: key, value: subDetails.join("; ") });
      }
    }
    if (cleanStr(g.historyOthers)) {
      historyItems.push({ id: "historyOthers", label: "H/O Others", value: cleanStr(g.historyOthers) });
    }
    if (Array.isArray(g.clinicalHistoryTags) && g.clinicalHistoryTags.length > 0) {
      const tags = g.clinicalHistoryTags.map(cleanStr).filter(Boolean);
      if (tags.length > 0) {
        historyItems.push({ id: "clinicalHistoryTags", label: "History Tags", value: tags.join(", ") });
      }
    }
    if (historyItems.length > 0) {
      sections.push({ id: "history", title: "H/O (Medical & Surgical History)", kind: "kv", items: historyItems });
    }

    const invItems = (Array.isArray(g.investigations) ? g.investigations : [])
      .filter((row) => row?.checked && cleanStr(row?.name))
      .map((row, idx) => ({ id: `inv-${idx}`, label: `Test ${idx + 1}`, value: cleanStr(row.name) }));
    if (invItems.length > 0) {
      sections.push({ id: "investigations", title: "Investigations Ordered", kind: "kv", items: invItems });
    }

    const ua = g.unaided;
    if (ua && [ua.odDistance, ua.odPh, ua.odNear, ua.osDistance, ua.osPh, ua.osNear].some((v) => cleanStr(v))) {
      sections.push({
        id: "unaided",
        title: "Unaided Vision",
        kind: "table",
        columns: ["Eye", "Distance", "PH", "Near"],
        rows: [
          ["OD (Right)", cleanStr(ua.odDistance) || "—", cleanStr(ua.odPh) || "—", cleanStr(ua.odNear) || "—"],
          ["OS (Left)", cleanStr(ua.osDistance) || "—", cleanStr(ua.osPh) || "—", cleanStr(ua.osNear) || "—"],
        ],
      });
    }

    const pgp = g.aidedPgp;
    if (
      pgp &&
      [pgp.odSph, pgp.odCyl, pgp.odAxis, pgp.odVa, pgp.osSph, pgp.osCyl, pgp.osAxis, pgp.osVa, pgp.addPower, pgp.addVa].some((v) => cleanStr(v))
    ) {
      const pgpRows: string[][] = [
        ["OD (Right)", cleanStr(pgp.odSph) || "—", cleanStr(pgp.odCyl) || "—", cleanStr(pgp.odAxis) || "—", cleanStr(pgp.odVa) || "—"],
        ["OS (Left)", cleanStr(pgp.osSph) || "—", cleanStr(pgp.osCyl) || "—", cleanStr(pgp.osAxis) || "—", cleanStr(pgp.osVa) || "—"],
      ];
      if (cleanStr(pgp.addPower) || cleanStr(pgp.addVa)) {
        pgpRows.push(["Near Add", cleanStr(pgp.addPower) || "—", "—", "—", cleanStr(pgp.addVa) || "—"]);
      }
      sections.push({
        id: "aidedPgp",
        title: "Aided (PGP)",
        kind: "table",
        columns: ["Eye", "SPH", "CYL", "AXIS", "VA"],
        rows: pgpRows,
      });
    }

    const binoItems = pgp
      ? compactKv([
          kvItem("wfdt", "WFDT", pgp.wfdt),
          kvItem("coverTest", "Cover Test", pgp.coverTest),
          kvItem("stereoacuity", "Stereoacuity", pgp.stereoacuity),
          kvItem("pupillaryResponse", "Pupillary Response", pgp.pupillaryResponse),
        ])
      : [];
    if (binoItems.length > 0) {
      sections.push({ id: "binocularScreen", title: "Binocular & Pupillary Screen", kind: "kv", items: binoItems });
    }

    const rx = g.prescription;
    if (
      rx &&
      [rx.odSph, rx.odCyl, rx.odAxis, rx.odBcva, rx.osSph, rx.osCyl, rx.osAxis, rx.osBcva, rx.addPower, rx.addBcva].some((v) => cleanStr(v))
    ) {
      const rxRows: string[][] = [
        ["OD (Right)", cleanStr(rx.odSph) || "—", cleanStr(rx.odCyl) || "—", cleanStr(rx.odAxis) || "—", cleanStr(rx.odBcva) || "—"],
        ["OS (Left)", cleanStr(rx.osSph) || "—", cleanStr(rx.osCyl) || "—", cleanStr(rx.osAxis) || "—", cleanStr(rx.osBcva) || "—"],
      ];
      if (cleanStr(rx.addPower) || cleanStr(rx.addBcva)) {
        rxRows.push(["ADD", cleanStr(rx.addPower) || "—", "—", "—", cleanStr(rx.addBcva) || "—"]);
      }
      sections.push({
        id: "prescription",
        title: "Optical Prescription",
        kind: "table",
        columns: ["Eye", "SPH", "CYL", "AXIS", "BCVA"],
        rows: rxRows,
      });
    }

    const planItems = plannedItems(g).map((item, idx) => ({
      id: `plan-${idx}`,
      label: item.therapyName,
      value:
        [item.frequency, item.duration, item.instructions].filter(Boolean).join(" · ") ||
        (item.setting === "clinic" ? "At clinic" : "Teleconsultation"),
    }));
    if (planItems.length > 0) {
      sections.push({ id: "planItems", title: "Plan & Management", kind: "kv", items: planItems });
    }

    const notesItems = compactKv([
      kvItem("ocularExamination", "Ocular Examination", g.ocularExamination),
      kvItem("diagnosisSummary", "Diagnosis", g.diagnosisSummary),
      kvItem("remarks", "Remarks", g.remarks),
      kvItem("advice", "Advice", g.advice),
      kvItem("followUpDate", "Follow-Up Date", g.followUpDate),
    ]);
    if (notesItems.length > 0) {
      sections.push({ id: "clinicalPlan", title: "Examination, Diagnosis & Advice", kind: "kv", items: notesItems });
    }

    pushExtraRecordedSection(sections, raw, handled);
    return sections;
  }

  if (reason === "REFRACTION") {
    const r = raw as unknown as Partial<RefractionData>;
    for (const k of [
      "vaUnit", "vaRe", "vaLe", "ishiharaRe", "ishiharaLe", "pgpDistanceType", "pgpEntries",
      "retinoscopyBlocks", "fsrRe", "fsrLe", "gpRe", "gpLe", "intermediateVisionOpen",
      "ivReAdd", "ivLeAdd", "ivWorkingDistanceCm", "ivNotes", "lensMaterial", "lensType",
      "lensTint", "lensSurfaceCoating", "modeOfWear", "frameMaterial", "specialityLens",
      "specialInstruction", "dispensingRemarks", "refractionDiagnosis", "refractionDiagnosisNotes",
      "clinicalSummary",
    ]) {
      handled.add(k);
    }

    const vaFields: Array<[keyof RefractionData["vaRe"], string]> = [
      ["unaidedDist", "Unaided Distance"],
      ["unaidedNear", "Unaided Near"],
      ["aidedGlassesDist", "Aided Glasses (Dist)"],
      ["aidedGlassesNear", "Aided Glasses (Near)"],
      ["aidedClDist", "Aided CL (Dist)"],
      ["aidedClNear", "Aided CL (Near)"],
      ["pinhole", "Pin Hole"],
      ["nvVal", "Near Vision"],
      ["nvRs", "Near RS"],
      ["nvCms", "Near Distance (cm)"],
      ["nvChart", "Near Chart"],
      ["colorVision", "Color Vision"],
      ["tac", "TAC"],
      ["stereopsis", "Stereopsis"],
      ["amsler", "Amsler Grid"],
      ["misc", "Miscellaneous"],
    ];
    const vaRows: string[][] = [];
    for (const [key, label] of vaFields) {
      const reVal = cleanStr(r.vaRe?.[key]);
      const leVal = cleanStr(r.vaLe?.[key]);
      if (reVal || leVal) {
        vaRows.push([label, reVal || "—", leVal || "—"]);
      }
    }
    if (cleanStr(r.ishiharaRe) || cleanStr(r.ishiharaLe)) {
      vaRows.push(["Ishihara Test", cleanStr(r.ishiharaRe) || "—", cleanStr(r.ishiharaLe) || "—"]);
    }
    if (vaRows.length > 0) {
      sections.push({
        id: "visualAcuity",
        title: `Visual Acuity (${cleanStr(r.vaUnit) || "Meter"})`,
        kind: "table",
        columns: ["Measurement", "OD (Right Eye)", "OS (Left Eye)"],
        rows: vaRows,
      });
    }

    const pgpEntries = Array.isArray(r.pgpEntries) ? r.pgpEntries : [];
    const filledPgp = pgpEntries.filter((p) =>
      [p.reSph, p.reCyl, p.reAxis, p.reAdd, p.leSph, p.leCyl, p.leAxis, p.leAdd, p.lensType, p.remarks].some((v) => cleanStr(v))
    );
    if (filledPgp.length > 0) {
      sections.push({
        id: "pgp",
        title: `PGP — Previous Glass Prescription (${cleanStr(r.pgpDistanceType) || "Distance"})`,
        kind: "table",
        columns: ["#", "RE (SPH / CYL / AXIS / ADD)", "LE (SPH / CYL / AXIS / ADD)", "Lens Type", "Remarks"],
        rows: filledPgp.map((p, i) => [
          String(i + 1),
          [p.reSph, p.reCyl, p.reAxis, p.reAdd ? `Add ${p.reAdd}` : ""].map(cleanStr).filter(Boolean).join(" / ") || "—",
          [p.leSph, p.leCyl, p.leAxis, p.leAdd ? `Add ${p.leAdd}` : ""].map(cleanStr).filter(Boolean).join(" / ") || "—",
          cleanStr(p.lensType) || "—",
          cleanStr(p.remarks) || "—",
        ]),
      });
    }

    const retinoBlocks = Array.isArray(r.retinoscopyBlocks) ? r.retinoscopyBlocks : [];
    const retinoRows: string[][] = [];
    retinoBlocks.forEach((b, idx) => {
      const hasRe = b?.re && [b.re.vPower, b.re.hPower, b.re.vAxis, b.re.hAxis, b.re.method, b.re.sph, b.re.cyl, b.re.axis, b.re.notes].some((v) => cleanStr(v));
      const hasLe = b?.le && [b.le.vPower, b.le.hPower, b.le.vAxis, b.le.hAxis, b.le.method, b.le.sph, b.le.cyl, b.le.axis, b.le.notes].some((v) => cleanStr(v));
      if (hasRe) {
        retinoRows.push([
          `#${idx + 1} OD`,
          cleanStr(b.re.method) || "—",
          [b.re.vPower, b.re.hPower].some(cleanStr) ? `V:${cleanStr(b.re.vPower) || "—"} H:${cleanStr(b.re.hPower) || "—"}` : "—",
          [b.re.vAxis, b.re.hAxis].some(cleanStr) ? `V:${cleanStr(b.re.vAxis) || "—"} H:${cleanStr(b.re.hAxis) || "—"}` : "—",
          cleanStr(b.re.sph) || "—",
          cleanStr(b.re.cyl) || "—",
          cleanStr(b.re.axis) || "—",
          cleanStr(b.re.notes) || "—",
        ]);
      }
      if (hasLe) {
        retinoRows.push([
          `#${idx + 1} OS`,
          cleanStr(b.le.method) || "—",
          [b.le.vPower, b.le.hPower].some(cleanStr) ? `V:${cleanStr(b.le.vPower) || "—"} H:${cleanStr(b.le.hPower) || "—"}` : "—",
          [b.le.vAxis, b.le.hAxis].some(cleanStr) ? `V:${cleanStr(b.le.vAxis) || "—"} H:${cleanStr(b.le.hAxis) || "—"}` : "—",
          cleanStr(b.le.sph) || "—",
          cleanStr(b.le.cyl) || "—",
          cleanStr(b.le.axis) || "—",
          cleanStr(b.le.notes) || "—",
        ]);
      }
    });
    if (retinoRows.length > 0) {
      sections.push({
        id: "retinoscopy",
        title: "Retinoscopy",
        kind: "table",
        columns: ["Eye", "Method", "Cross Power", "Cross Axis", "SPH", "CYL", "AXIS", "Notes"],
        rows: retinoRows,
      });
    }

    const buildRefrTable = (id: string, title: string, re?: RefractionData["fsrRe"], le?: RefractionData["fsrLe"], ignoreZeroAdd = false) => {
      const hasRow = (row?: RefractionData["fsrRe"]) =>
        Boolean(
          row &&
            [
              row.sph,
              row.cyl,
              row.axis,
              row.prism,
              row.base,
              row.bcva,
              ignoreZeroAdd && cleanStr(row.addVal) === "0.00" ? "" : row.addVal,
              row.addNv,
              row.remarks,
            ].some((v) => cleanStr(v))
        );
      if (!hasRow(re) && !hasRow(le)) return;
      const toRow = (label: string, row?: RefractionData["fsrRe"]) => [
        label,
        cleanStr(row?.sph) || "—",
        cleanStr(row?.cyl) || "—",
        cleanStr(row?.axis) || "—",
        cleanStr(row?.prism) || "—",
        cleanStr(row?.base) || "—",
        cleanStr(row?.bcva) || "—",
        cleanStr(row?.addVal) || "—",
        cleanStr(row?.addNv) || "—",
        cleanStr(row?.remarks) || "—",
      ];
      sections.push({
        id,
        title,
        kind: "table",
        columns: ["Eye", "SPH", "CYL", "AXIS", "Prism", "Base", "BCVA", "ADD", "Add NV", "Remarks"],
        rows: [toRow("OD (Right)", re), toRow("OS (Left)", le)],
      });
    };

    buildRefrTable("fsr", "Final Subjective Refraction (FSR)", r.fsrRe, r.fsrLe, false);
    buildRefrTable("gp", "Glasses Prescribed", r.gpRe, r.gpLe, true);

    if (r.intermediateVisionOpen || [r.ivReAdd, r.ivLeAdd, r.ivWorkingDistanceCm, r.ivNotes].some(cleanStr)) {
      const ivItems = compactKv([
        kvItem("ivReAdd", "RE Add", r.ivReAdd),
        kvItem("ivLeAdd", "LE Add", r.ivLeAdd),
        kvItem("ivWorkingDistanceCm", "Working Distance (cm)", r.ivWorkingDistanceCm),
        kvItem("ivNotes", "Intermediate Notes", r.ivNotes),
      ]);
      if (ivItems.length > 0) {
        sections.push({ id: "intermediateVision", title: "Intermediate Vision", kind: "kv", items: ivItems });
      }
    }

    const specItems = compactKv([
      kvItem("lensMaterial", "Lens Material", r.lensMaterial),
      kvItem("lensType", "Lens Type", r.lensType),
      kvItem("lensTint", "Lens Tint", r.lensTint),
      kvItem("lensSurfaceCoating", "Surface Coating", r.lensSurfaceCoating),
      kvItem("modeOfWear", "Mode of Wear", r.modeOfWear),
      kvItem("frameMaterial", "Frame Material", r.frameMaterial),
      kvItem("specialityLens", "Speciality Lens", r.specialityLens),
      kvItem("specialInstruction", "Special Instruction", r.specialInstruction),
      kvItem("dispensingRemarks", "Dispensing Remarks", r.dispensingRemarks),
    ]);
    if (specItems.length > 0) {
      sections.push({ id: "opticalSpecs", title: "Optical Specifications & Dispensing", kind: "kv", items: specItems });
    }

    const diagItems = compactKv([
      kvItem("refractionDiagnosis", "Refraction Diagnosis", r.refractionDiagnosis),
      kvItem("refractionDiagnosisNotes", "Diagnosis Notes", r.refractionDiagnosisNotes),
    ]);
    if (diagItems.length > 0) {
      sections.push({ id: "refractionDiagnosis", title: "Diagnosis & Notes", kind: "kv", items: diagItems });
    }

    pushExtraRecordedSection(sections, raw, handled);
    return sections;
  }

  if (reason === "CASE_SHEET") {
    const cs = raw as unknown as Partial<CaseSheetData>;
    for (const k of [
      "chiefComplaints", "chiefComplaintsNotes", "heightCms", "weightKgs", "bmi",
      "bpSystolic", "bpDiastolic", "historyPresentIllness", "pastIllnesses",
      "historyPastIllnessNotes", "familyHistoryRows", "familyHistoryNotes",
      "surgeries", "surgeriesNotes", "allergies", "currentTreatment",
      "personalHistory", "nutritionalAssessment", "differentlyAbled",
      "generalExamination", "systemicExamination", "psychosocialAssessment",
      "clinicalSummary",
    ]) {
      handled.add(k);
    }

    const complaints = (Array.isArray(cs.chiefComplaints) ? cs.chiefComplaints : []).filter((c) =>
      [c.complaint, c.eye, c.durationValue].some(cleanStr)
    );
    if (complaints.length > 0) {
      sections.push({
        id: "chiefComplaints",
        title: "Chief Complaints",
        kind: "table",
        columns: ["#", "Complaint", "Eye", "Duration"],
        rows: complaints.map((c, idx) => [
          String(idx + 1),
          cleanStr(c.complaint) || "—",
          cleanStr(c.eye) || "—",
          cleanStr(c.durationValue) ? `${cleanStr(c.durationValue)} ${cleanStr(c.durationUnit) || "Days"}` : "—",
        ]),
      });
    }
    if (cleanStr(cs.chiefComplaintsNotes)) {
      sections.push({ id: "chiefComplaintsNotes", title: "Chief Complaints Notes", kind: "text", text: cleanStr(cs.chiefComplaintsNotes) });
    }

    const vitalsItems = compactKv([
      kvItem("heightCms", "Height (cm)", cs.heightCms),
      kvItem("weightKgs", "Weight (kg)", cs.weightKgs),
      kvItem("bmi", "BMI", cs.bmi),
      cleanStr(cs.bpSystolic) || cleanStr(cs.bpDiastolic)
        ? { id: "bp", label: "BP (mmHg)", value: `${cleanStr(cs.bpSystolic) || "—"}/${cleanStr(cs.bpDiastolic) || "—"}` }
        : null,
    ]);
    if (vitalsItems.length > 0) {
      sections.push({ id: "vitals", title: "Weight, Height & BP", kind: "kv", items: vitalsItems });
    }

    if (cleanStr(cs.historyPresentIllness)) {
      sections.push({ id: "historyPresentIllness", title: "History of Present Illness", kind: "text", text: cleanStr(cs.historyPresentIllness) });
    }

    const past = (Array.isArray(cs.pastIllnesses) ? cs.pastIllnesses : []).filter((p) =>
      [p.disease, p.durationValue].some(cleanStr)
    );
    if (past.length > 0 || cleanStr(cs.historyPastIllnessNotes)) {
      if (past.length > 0) {
        sections.push({
          id: "pastIllnesses",
          title: "History of Past Illness",
          kind: "table",
          columns: ["#", "Disease", "Duration"],
          rows: past.map((p, i) => [
            String(i + 1),
            cleanStr(p.disease) || "—",
            cleanStr(p.durationValue) ? `${cleanStr(p.durationValue)} ${cleanStr(p.durationUnit) || "Days"}` : "—",
          ]),
        });
      }
      if (cleanStr(cs.historyPastIllnessNotes)) {
        sections.push({ id: "historyPastIllnessNotes", title: "Past Illness Notes", kind: "text", text: cleanStr(cs.historyPastIllnessNotes) });
      }
    }

    const fam = (Array.isArray(cs.familyHistoryRows) ? cs.familyHistoryRows : []).filter((f) =>
      [f.relation, f.disease].some(cleanStr)
    );
    if (fam.length > 0 || cleanStr(cs.familyHistoryNotes)) {
      if (fam.length > 0) {
        sections.push({
          id: "familyHistory",
          title: "Family History",
          kind: "table",
          columns: ["#", "Relation", "Disease"],
          rows: fam.map((f, i) => [String(i + 1), cleanStr(f.relation) || "—", cleanStr(f.disease) || "—"]),
        });
      }
      if (cleanStr(cs.familyHistoryNotes)) {
        sections.push({ id: "familyHistoryNotes", title: "Family History Notes", kind: "text", text: cleanStr(cs.familyHistoryNotes) });
      }
    }

    const sx = (Array.isArray(cs.surgeries) ? cs.surgeries : []).filter((s) =>
      [s.procedure, s.eye, s.date, s.remarks].some(cleanStr)
    );
    if (sx.length > 0 || cleanStr(cs.surgeriesNotes)) {
      if (sx.length > 0) {
        sections.push({
          id: "surgeries",
          title: "Surgeries / Lasers",
          kind: "table",
          columns: ["#", "Procedure", "Eye", "Date", "Remarks"],
          rows: sx.map((s, i) => [
            String(i + 1),
            cleanStr(s.procedure) || "—",
            cleanStr(s.eye) || "—",
            cleanStr(s.date) || "—",
            cleanStr(s.remarks) || "—",
          ]),
        });
      }
      if (cleanStr(cs.surgeriesNotes)) {
        sections.push({ id: "surgeriesNotes", title: "Surgeries / Lasers Notes", kind: "text", text: cleanStr(cs.surgeriesNotes) });
      }
    }

    const medExtras = compactKv([
      kvItem("allergies", "Allergies", cs.allergies),
      kvItem("currentTreatment", "Current Treatment", cs.currentTreatment),
      kvItem("personalHistory", "Personal History", cs.personalHistory),
      kvItem("nutritionalAssessment", "Nutritional Assessment", cs.nutritionalAssessment),
      cleanStr(cs.differentlyAbled) && cleanStr(cs.differentlyAbled) !== "No"
        ? { id: "differentlyAbled", label: "Differently Abled", value: cleanStr(cs.differentlyAbled) }
        : null,
    ]);
    if (medExtras.length > 0) {
      sections.push({ id: "medicalProfile", title: "Allergies, Treatment & Assessments", kind: "kv", items: medExtras });
    }

    const exams = compactKv([
      kvItem("generalExamination", "General Examination", cs.generalExamination),
      kvItem("systemicExamination", "Systemic Examination", cs.systemicExamination),
      kvItem("psychosocialAssessment", "Psychosocial Assessment", cs.psychosocialAssessment),
    ]);
    if (exams.length > 0) {
      sections.push({ id: "examinations", title: "General, Systemic & Psychosocial Examination", kind: "kv", items: exams });
    }

    pushExtraRecordedSection(sections, raw, handled);
    return sections;
  }

  if (reason === "ORTHOPTICS_BV") {
    const o = raw as unknown as Partial<OrthopticsBvData>;
    for (const k of [
      "chiefComplaints", "distanceBcva", "nearBcva", "retinoscopyEntries",
      "npa", "npc", "accommodativeFacility", "vergenceFacility",
      "fusionVergenceRange", "vts", "nra", "pra", "sphericalAdds",
      "otherInvestigations", "otherComments", "clinicalSummary",
    ]) {
      handled.add(k);
    }

    if (cleanStr(o.chiefComplaints)) {
      sections.push({ id: "chiefComplaints", title: "Chief Complaints", kind: "text", text: cleanStr(o.chiefComplaints) });
    }
    const bcvaRows: string[][] = [];
    if (o.distanceBcva && [o.distanceBcva.right, o.distanceBcva.left, o.distanceBcva.both].some(cleanStr)) {
      bcvaRows.push(["Distance BCVA", cleanStr(o.distanceBcva.right) || "—", cleanStr(o.distanceBcva.left) || "—", cleanStr(o.distanceBcva.both) || "—"]);
    }
    if (o.nearBcva && [o.nearBcva.right, o.nearBcva.left, o.nearBcva.both].some(cleanStr)) {
      bcvaRows.push(["Near BCVA", cleanStr(o.nearBcva.right) || "—", cleanStr(o.nearBcva.left) || "—", cleanStr(o.nearBcva.both) || "—"]);
    }
    if (bcvaRows.length > 0) {
      sections.push({ id: "bcva", title: "Visual Acuity (BCVA)", kind: "table", columns: ["Type", "Right (OD)", "Left (OS)", "Both (OU)"], rows: bcvaRows });
    }

    const retEntries = Array.isArray(o.retinoscopyEntries) ? o.retinoscopyEntries : [];
    const retRows: string[][] = [];
    retEntries.forEach((entry, idx) => {
      for (const [eyeLabel, eye] of [["OD", entry.rightEye], ["OS", entry.leftEye]] as const) {
        if (eye && [eye.method, eye.top, eye.bottom, eye.left, eye.right, eye.sph, eye.cyl, eye.axis, eye.notes].some(cleanStr)) {
          retRows.push([
            `#${idx + 1} ${eyeLabel}`,
            cleanStr(eye.method) || "—",
            [eye.top, eye.bottom, eye.left, eye.right].some(cleanStr)
              ? `T:${cleanStr(eye.top) || "—"} B:${cleanStr(eye.bottom) || "—"} L:${cleanStr(eye.left) || "—"} R:${cleanStr(eye.right) || "—"}`
              : "—",
            cleanStr(eye.sph) || "—",
            cleanStr(eye.cyl) || "—",
            cleanStr(eye.axis) || "—",
            cleanStr(eye.notes) || "—",
          ]);
        }
      }
    });
    if (retRows.length > 0) {
      sections.push({ id: "retinoscopy", title: "Retinoscopy", kind: "table", columns: ["Eye", "Method", "Cross", "SPH", "CYL", "AXIS", "Notes"], rows: retRows });
    }

    const bvMetrics = compactKv([
      o.npa && [o.npa.method, o.npa.odCm, o.npa.osCm, o.npa.ouCm].some(cleanStr)
        ? { id: "npa", label: "NPA", value: [o.npa.method ? `Method: ${o.npa.method}` : "", o.npa.odCm ? `OD: ${o.npa.odCm} cm` : "", o.npa.osCm ? `OS: ${o.npa.osCm} cm` : "", o.npa.ouCm ? `OU: ${o.npa.ouCm} cm` : ""].filter(Boolean).join(" | ") }
        : null,
      o.npc && [o.npc.ouCm1, o.npc.target1, o.npc.ouCm2, o.npc.target2].some(cleanStr)
        ? { id: "npc", label: "NPC", value: [o.npc.ouCm1 ? `#1: ${o.npc.ouCm1} cm (${cleanStr(o.npc.target1) || "—"})` : "", o.npc.ouCm2 ? `#2: ${o.npc.ouCm2} cm (${cleanStr(o.npc.target2) || "—"})` : ""].filter(Boolean).join(" | ") }
        : null,
      o.accommodativeFacility && [o.accommodativeFacility.odCpm, o.accommodativeFacility.osCpm, o.accommodativeFacility.ouCpm, o.accommodativeFacility.flipperUsedD].some(cleanStr)
        ? { id: "accFacility", label: "Accommodative Facility", value: [o.accommodativeFacility.odCpm ? `OD: ${o.accommodativeFacility.odCpm} cpm` : "", o.accommodativeFacility.osCpm ? `OS: ${o.accommodativeFacility.osCpm} cpm` : "", o.accommodativeFacility.ouCpm ? `OU: ${o.accommodativeFacility.ouCpm} cpm` : "", o.accommodativeFacility.flipperUsedD ? `Flipper: ${o.accommodativeFacility.flipperUsedD} D` : ""].filter(Boolean).join(" | ") }
        : null,
      o.vergenceFacility && [o.vergenceFacility.ouCpm, o.vergenceFacility.flipperUsedPrism].some(cleanStr)
        ? { id: "vergenceFacility", label: "Vergence Facility", value: [o.vergenceFacility.ouCpm ? `OU: ${o.vergenceFacility.ouCpm} cpm` : "", o.vergenceFacility.flipperUsedPrism ? `Prism: ${o.vergenceFacility.flipperUsedPrism}` : ""].filter(Boolean).join(" | ") }
        : null,
      kvItem("nra", "NRA", o.nra),
      kvItem("pra", "PRA", o.pra),
      o.sphericalAdds && [o.sphericalAdds.odPlus, o.sphericalAdds.odMinus, o.sphericalAdds.osPlus, o.sphericalAdds.osMinus].some(cleanStr)
        ? { id: "sphericalAdds", label: "Spherical Adds", value: [o.sphericalAdds.odPlus ? `OD +: ${o.sphericalAdds.odPlus}` : "", o.sphericalAdds.odMinus ? `OD -: ${o.sphericalAdds.odMinus}` : "", o.sphericalAdds.osPlus ? `OS +: ${o.sphericalAdds.osPlus}` : "", o.sphericalAdds.osMinus ? `OS -: ${o.sphericalAdds.osMinus}` : ""].filter(Boolean).join(" | ") }
        : null,
    ]);
    if (bvMetrics.length > 0) {
      sections.push({ id: "bvMetrics", title: "Accommodation, Vergence & Facility Testing", kind: "kv", items: bvMetrics });
    }

    if (o.fusionVergenceRange && [o.fusionVergenceRange.withPrismBar, o.fusionVergenceRange.nfvBlur, o.fusionVergenceRange.nfvBreak, o.fusionVergenceRange.nfvRecovery, o.fusionVergenceRange.pfvBlur, o.fusionVergenceRange.pfvBreak, o.fusionVergenceRange.pfvRecovery].some(cleanStr)) {
      sections.push({
        id: "fusionVergenceRange",
        title: `Fusion Vergence Range${cleanStr(o.fusionVergenceRange.withPrismBar) ? ` (${cleanStr(o.fusionVergenceRange.withPrismBar)})` : ""}`,
        kind: "table",
        columns: ["Range", "Blur", "Break", "Recovery"],
        rows: [
          ["NFV (BI)", cleanStr(o.fusionVergenceRange.nfvBlur) || "—", cleanStr(o.fusionVergenceRange.nfvBreak) || "—", cleanStr(o.fusionVergenceRange.nfvRecovery) || "—"],
          ["PFV (BO)", cleanStr(o.fusionVergenceRange.pfvBlur) || "—", cleanStr(o.fusionVergenceRange.pfvBreak) || "—", cleanStr(o.fusionVergenceRange.pfvRecovery) || "—"],
        ],
      });
    }

    if (o.vts && [o.vts.workingDistanceInches, o.vts.biBreak, o.vts.biRecovery, o.vts.boBreak, o.vts.boRecovery, o.vts.notes].some(cleanStr)) {
      const vtsItems = compactKv([
        kvItem("vtsDist", "Working Distance (in)", o.vts.workingDistanceInches),
        kvItem("vtsBi", "BI Break / Recovery", [o.vts.biBreak, o.vts.biRecovery].some(cleanStr) ? `${cleanStr(o.vts.biBreak) || "—"} / ${cleanStr(o.vts.biRecovery) || "—"}` : ""),
        kvItem("vtsBo", "BO Break / Recovery", [o.vts.boBreak, o.vts.boRecovery].some(cleanStr) ? `${cleanStr(o.vts.boBreak) || "—"} / ${cleanStr(o.vts.boRecovery) || "—"}` : ""),
        kvItem("vtsNotes", "VTS Notes", o.vts.notes),
      ]);
      sections.push({ id: "vts", title: "VTS Testing", kind: "kv", items: vtsItems });
    }

    const otherOrtho = compactKv([
      kvItem("otherInvestigations", "Other Investigations", o.otherInvestigations),
      kvItem("otherComments", "Other Comments", o.otherComments),
    ]);
    if (otherOrtho.length > 0) {
      sections.push({ id: "otherOrtho", title: "Investigations & Comments", kind: "kv", items: otherOrtho });
    }

    pushExtraRecordedSection(sections, raw, handled);
    return sections;
  }

  if (reason === "MYOPIA_CASE_SHEET") {
    const m = raw as unknown as Partial<MyopiaCaseSheetData>;
    for (const k of [
      "notes", "ageOfApparentOnsetYears", "usingSpectaclesSinceYears", "usingContactLensYears",
      "currentSpectaclePower", "historicalSpectaclePowers", "antiMyopiaStrategy", "antiMyopiaComments",
      "familyHistory", "lifestyle", "axialLengthEntries", "relativePeripheralRefraction", "others", "clinicalSummary",
    ]) {
      handled.add(k);
    }

    const onsetItems = compactKv([
      kvItem("ageOnset", "Age of Apparent Onset (yrs)", m.ageOfApparentOnsetYears),
      kvItem("specSince", "Using Spectacles Since (yrs)", m.usingSpectaclesSinceYears),
      kvItem("clSince", "Using Contact Lens (yrs)", m.usingContactLensYears),
      kvItem("antiMyopiaStrategy", "Anti-Myopia Strategy", m.antiMyopiaStrategy),
      kvItem("antiMyopiaComments", "Strategy Comments", m.antiMyopiaComments),
      kvItem("notes", "Clinical Notes", m.notes),
    ]);
    if (onsetItems.length > 0) {
      sections.push({ id: "myopiaOverview", title: "Myopia Onset & Management Strategy", kind: "kv", items: onsetItems });
    }

    const curSpec = m.currentSpectaclePower;
    if (curSpec && (hasAnyClinicalEntryIgnoringDefaults(curSpec.rightEye, DEFAULT_SCAFFOLD_KEYS) || hasAnyClinicalEntryIgnoringDefaults(curSpec.leftEye, DEFAULT_SCAFFOLD_KEYS))) {
      sections.push({
        id: "currentSpectaclePower",
        title: `Current Spectacle Power${cleanStr(curSpec.date) ? ` (${cleanStr(curSpec.date)})` : ""}`,
        kind: "table",
        columns: ["Eye", "SPH", "CYL", "AXIS", "Prism / Base", "BCVA", "Add Near", "Remarks"],
        rows: [
          ["OD", cleanStr(curSpec.rightEye?.sph) || "—", cleanStr(curSpec.rightEye?.cyl) || "—", cleanStr(curSpec.rightEye?.axis) || "—", [curSpec.rightEye?.prism, curSpec.rightEye?.base !== "0" ? curSpec.rightEye?.base : ""].map(cleanStr).filter(Boolean).join("/") || "—", cleanStr(curSpec.rightEye?.bcva) || "—", cleanStr(curSpec.rightEye?.addNear) || "—", cleanStr(curSpec.rightEye?.remarks) || "—"],
          ["OS", cleanStr(curSpec.leftEye?.sph) || "—", cleanStr(curSpec.leftEye?.cyl) || "—", cleanStr(curSpec.leftEye?.axis) || "—", [curSpec.leftEye?.prism, curSpec.leftEye?.base !== "0" ? curSpec.leftEye?.base : ""].map(cleanStr).filter(Boolean).join("/") || "—", cleanStr(curSpec.leftEye?.bcva) || "—", cleanStr(curSpec.leftEye?.addNear) || "—", cleanStr(curSpec.leftEye?.remarks) || "—"],
        ],
      });
    }

    const histSpecs = (Array.isArray(m.historicalSpectaclePowers) ? m.historicalSpectaclePowers : []).filter((row) =>
      [row.date, row.rightSph, row.rightCyl, row.rightAxis, row.leftSph, row.leftCyl, row.leftAxis].some(cleanStr)
    );
    if (histSpecs.length > 0) {
      sections.push({
        id: "historicalSpectaclePowers",
        title: "Historical Spectacle Powers",
        kind: "table",
        columns: ["Date", "OD (SPH/CYL/AXIS)", "OD Remarks", "OS (SPH/CYL/AXIS)", "OS Remarks"],
        rows: histSpecs.map((r) => [
          cleanStr(r.date) || "—",
          [r.rightSph, r.rightCyl, r.rightAxis].map(cleanStr).filter(Boolean).join(" / ") || "—",
          cleanStr(r.rightRemarks) || "—",
          [r.leftSph, r.leftCyl, r.leftAxis].map(cleanStr).filter(Boolean).join(" / ") || "—",
          cleanStr(r.leftRemarks) || "—",
        ]),
      });
    }

    const axial = (Array.isArray(m.axialLengthEntries) ? m.axialLengthEntries : []).filter((a) =>
      [a.rightEye, a.leftEye, a.date, a.comments].some(cleanStr)
    );
    if (axial.length > 0) {
      sections.push({
        id: "axialLengthEntries",
        title: "Axial Length Measurements",
        kind: "table",
        columns: ["Date", "Right Eye (OD)", "Left Eye (OS)", "Comments"],
        rows: axial.map((a) => [cleanStr(a.date) || "—", cleanStr(a.rightEye) || "—", cleanStr(a.leftEye) || "—", cleanStr(a.comments) || "—"]),
      });
    }

    if (m.relativePeripheralRefraction && [m.relativePeripheralRefraction.temporalRight, m.relativePeripheralRefraction.temporalLeft, m.relativePeripheralRefraction.nasalRight, m.relativePeripheralRefraction.nasalLeft].some(cleanStr)) {
      sections.push({
        id: "relativePeripheralRefraction",
        title: "Relative Peripheral Refraction",
        kind: "kv",
        items: compactKv([
          kvItem("tempOd", "Temporal Right", m.relativePeripheralRefraction.temporalRight),
          kvItem("tempOs", "Temporal Left", m.relativePeripheralRefraction.temporalLeft),
          kvItem("nasalOd", "Nasal Right", m.relativePeripheralRefraction.nasalRight),
          kvItem("nasalOs", "Nasal Left", m.relativePeripheralRefraction.nasalLeft),
        ]),
      });
    }

    if (m.familyHistory && hasAnyClinicalEntryIgnoringDefaults(m.familyHistory, DEFAULT_SCAFFOLD_KEYS)) {
      sections.push({
        id: "familyHistory",
        title: "Myopia Family History",
        kind: "kv",
        items: compactKv([
          kvItem("parentsCount", "Myopic Parents Count", m.familyHistory.myopicParentsCount),
          kvItem("parentsType", "Myopic Parents Type", m.familyHistory.myopicParentsType),
          kvItem("parentsNotes", "Parents Notes", m.familyHistory.myopicParentsNotes),
          kvItem("siblingsCount", "Myopic Siblings Count", m.familyHistory.myopicSiblingsCount),
          kvItem("siblingsType", "Myopic Siblings Type", m.familyHistory.myopicSiblingsType),
          kvItem("siblingsNotes", "Siblings Notes", m.familyHistory.myopicSiblingsNotes),
        ]),
      });
    }

    if (m.lifestyle && hasAnyClinicalEntryIgnoringDefaults(m.lifestyle, DEFAULT_SCAFFOLD_KEYS)) {
      const l = m.lifestyle;
      sections.push({
        id: "lifestyle",
        title: "Lifestyle & Environment",
        kind: "kv",
        items: compactKv([
          cleanStr(l.outdoorWeekdaysValue) ? { id: "outWk", label: "Outdoor (Weekdays)", value: `${cleanStr(l.outdoorWeekdaysValue)} ${cleanStr(l.outdoorWeekdaysUnit)} ${cleanStr(l.outdoorWeekdaysNotes)}`.trim() } : null,
          cleanStr(l.outdoorWeekendsValue) ? { id: "outWend", label: "Outdoor (Weekends)", value: `${cleanStr(l.outdoorWeekendsValue)} ${cleanStr(l.outdoorWeekendsUnit)} ${cleanStr(l.outdoorWeekendsNotes)}`.trim() } : null,
          cleanStr(l.nearWorkWeekdaysValue) ? { id: "nwWk", label: "Near Work (Weekdays)", value: `${cleanStr(l.nearWorkWeekdaysValue)} ${cleanStr(l.nearWorkWeekdaysUnit)} ${cleanStr(l.nearWorkWeekdaysNotes)}`.trim() } : null,
          cleanStr(l.nearWorkWeekendsValue) ? { id: "nwWend", label: "Near Work (Weekends)", value: `${cleanStr(l.nearWorkWeekendsValue)} ${cleanStr(l.nearWorkWeekendsUnit)} ${cleanStr(l.nearWorkWeekendsNotes)}`.trim() } : null,
          kvItem("viewDistType", "Viewing Distance Type", l.viewingDistanceType),
          kvItem("viewDistCm", "Viewing Distance (cm)", l.viewingDistanceCm),
          kvItem("hobbyReading", "Hobby of Reading", l.hobbyOfReading),
          kvItem("sleepQuality", "Sleep Quality", l.sleepQuality),
          kvItem("readsBeforeBed", "Reads/Writes Before Bed", l.readsWritesBeforeBed),
          kvItem("phoneBeforeSleep", "Smartphone Before Sleep", l.usesSmartphoneBeforeSleep),
          kvItem("bedLight", "Bed Light On While Sleeping", l.bedLightOnWhileSleeping),
        ]),
      });
    }

    if (m.others && hasAnyClinicalEntryIgnoringDefaults(m.others, DEFAULT_SCAFFOLD_KEYS)) {
      const oth = m.others;
      sections.push({
        id: "others",
        title: "Accommodative Lead/Lag & Phoria",
        kind: "kv",
        items: compactKv([
          cleanStr(oth.leadLagValue) || cleanStr(oth.leadLagType) ? { id: "leadLag", label: "Lead/Lag", value: [oth.leadLagType, oth.leadLagValue ? `${oth.leadLagValue} ${cleanStr(oth.leadLagUnit)}` : "", oth.leadLagNotes].map(cleanStr).filter(Boolean).join(" · ") } : null,
          cleanStr(oth.phoriaDistanceType) || cleanStr(oth.phoriaDistanceNotes) ? { id: "phoriaDist", label: "Distance Phoria", value: [oth.phoriaDistanceType, oth.phoriaDistanceNotes].map(cleanStr).filter(Boolean).join(" · ") } : null,
          cleanStr(oth.phoriaNearType) || cleanStr(oth.phoriaNearNotes) ? { id: "phoriaNear", label: "Near Phoria", value: [oth.phoriaNearType, oth.phoriaNearNotes].map(cleanStr).filter(Boolean).join(" · ") } : null,
          kvItem("misc", "Miscellaneous", oth.miscellaneous),
        ]),
      });
    }

    pushExtraRecordedSection(sections, raw, handled);
    return sections;
  }

  if (reason === "RGP_LENS" || reason === "SOFT_CONTACT_LENS") {
    const cl = raw as unknown as Partial<RgpLensData & SoftContactLensData>;
    for (const k of [
      "insertedTrialsOd", "insertedTrialsOs", "fittingAssessmentOd", "fittingAssessmentOs",
      "overRefractionOd", "overRefractionOs", "overAcceptanceOd", "overAcceptanceOs",
      "sphericalEquivalenceOd", "sphericalEquivalenceOs", "finalParametersOd", "finalParametersOs",
      "careRegimenExplained", "adviceToPatient", "clinicalSummary",
    ]) {
      handled.add(k);
    }

    const trialsOd = (Array.isArray(cl.insertedTrialsOd) ? cl.insertedTrialsOd : []).filter((t) =>
      [t.baseCurveMm, t.sph, t.cyl, t.axis, t.diameterMm, t.remarks, t.result].some(cleanStr)
    );
    const trialsOs = (Array.isArray(cl.insertedTrialsOs) ? cl.insertedTrialsOs : []).filter((t) =>
      [t.baseCurveMm, t.sph, t.cyl, t.axis, t.diameterMm, t.remarks, t.result].some(cleanStr)
    );
    if (trialsOd.length > 0 || trialsOs.length > 0) {
      sections.push({
        id: "insertedTrials",
        title: "Inserted Lens Trials",
        kind: "table",
        columns: ["Eye", "BC (mm)", "SPH", "CYL", "AXIS", "DIA (mm)", "Result", "Remarks"],
        rows: [
          ...trialsOd.map((t, i) => [`OD #${i + 1}`, cleanStr(t.baseCurveMm) || "—", cleanStr(t.sph) || "—", cleanStr(t.cyl) || "—", cleanStr(t.axis) || "—", cleanStr(t.diameterMm) || "—", cleanStr(t.result) || "—", cleanStr(t.remarks) || "—"]),
          ...trialsOs.map((t, i) => [`OS #${i + 1}`, cleanStr(t.baseCurveMm) || "—", cleanStr(t.sph) || "—", cleanStr(t.cyl) || "—", cleanStr(t.axis) || "—", cleanStr(t.diameterMm) || "—", cleanStr(t.result) || "—", cleanStr(t.remarks) || "—"]),
        ],
      });
    }

    if (
      hasAnyClinicalEntryIgnoringDefaults(cl.fittingAssessmentOd, DEFAULT_SCAFFOLD_KEYS) ||
      hasAnyClinicalEntryIgnoringDefaults(cl.fittingAssessmentOs, DEFAULT_SCAFFOLD_KEYS)
    ) {
      const fitOd = (cl.fittingAssessmentOd || {}) as Record<string, unknown>;
      const fitOs = (cl.fittingAssessmentOs || {}) as Record<string, unknown>;
      const allFitKeys = Array.from(new Set([...Object.keys(fitOd), ...Object.keys(fitOs)]));
      const fitRows = allFitKeys
        .filter((k) => cleanStr(fitOd[k]) || cleanStr(fitOs[k]))
        .filter((k) => !(k === "mode" && cleanStr(fitOd[k]) === "dynamic" && cleanStr(fitOs[k]) === "dynamic"))
        .map((k) => [formatWorkupKey(k), cleanStr(fitOd[k]) || "—", cleanStr(fitOs[k]) || "—"]);
      if (fitRows.length > 0) {
        sections.push({ id: "fittingAssessment", title: "Fitting Assessment", kind: "table", columns: ["Parameter", "OD (Right)", "OS (Left)"], rows: fitRows });
      }
    }

    const refRows: string[][] = [];
    if (cl.overRefractionOd && [cl.overRefractionOd.sph, cl.overRefractionOd.cyl, cl.overRefractionOd.axis].some(cleanStr)) {
      refRows.push(["Over-Refraction OD", cleanStr(cl.overRefractionOd.sph) || "—", cleanStr(cl.overRefractionOd.cyl) || "—", cleanStr(cl.overRefractionOd.axis) || "—", "—", "—"]);
    }
    if (cl.overRefractionOs && [cl.overRefractionOs.sph, cl.overRefractionOs.cyl, cl.overRefractionOs.axis].some(cleanStr)) {
      refRows.push(["Over-Refraction OS", cleanStr(cl.overRefractionOs.sph) || "—", cleanStr(cl.overRefractionOs.cyl) || "—", cleanStr(cl.overRefractionOs.axis) || "—", "—", "—"]);
    }
    if (cl.overAcceptanceOd && [cl.overAcceptanceOd.sph, cl.overAcceptanceOd.cyl, cl.overAcceptanceOd.axis, cl.overAcceptanceOd.bcva, cl.overAcceptanceOd.nearVision].some(cleanStr)) {
      refRows.push(["Over-Acceptance OD", cleanStr(cl.overAcceptanceOd.sph) || "—", cleanStr(cl.overAcceptanceOd.cyl) || "—", cleanStr(cl.overAcceptanceOd.axis) || "—", cleanStr(cl.overAcceptanceOd.bcva) || "—", cleanStr(cl.overAcceptanceOd.nearVision) || "—"]);
    }
    if (cl.overAcceptanceOs && [cl.overAcceptanceOs.sph, cl.overAcceptanceOs.cyl, cl.overAcceptanceOs.axis, cl.overAcceptanceOs.bcva, cl.overAcceptanceOs.nearVision].some(cleanStr)) {
      refRows.push(["Over-Acceptance OS", cleanStr(cl.overAcceptanceOs.sph) || "—", cleanStr(cl.overAcceptanceOs.cyl) || "—", cleanStr(cl.overAcceptanceOs.axis) || "—", cleanStr(cl.overAcceptanceOs.bcva) || "—", cleanStr(cl.overAcceptanceOs.nearVision) || "—"]);
    }
    if (refRows.length > 0) {
      sections.push({ id: "overRefraction", title: "Over-Refraction & Acceptance", kind: "table", columns: ["Stage / Eye", "SPH", "CYL", "AXIS", "BCVA", "Near"], rows: refRows });
    }

    const finOd = (cl.finalParametersOd || {}) as Record<string, unknown>;
    const finOs = (cl.finalParametersOs || {}) as Record<string, unknown>;
    const finKeys = Array.from(new Set([...Object.keys(finOd), ...Object.keys(finOs)]));
    const finRows = finKeys
      .filter((k) => cleanStr(finOd[k]) || cleanStr(finOs[k]))
      .map((k) => [formatWorkupKey(k), cleanStr(finOd[k]) || "—", cleanStr(finOs[k]) || "—"]);
    if (finRows.length > 0) {
      sections.push({ id: "finalParameters", title: "Final Lens Parameters", kind: "table", columns: ["Parameter", "OD (Right)", "OS (Left)"], rows: finRows });
    }

    const careItems = compactKv([
      cl.careRegimenExplained ? { id: "careRegimen", label: "Care Regimen Explained", value: "Yes" } : null,
      kvItem("adviceToPatient", "Advice to Patient", cl.adviceToPatient),
    ]);
    if (careItems.length > 0) {
      sections.push({ id: "careAndAdvice", title: "Care Regimen & Advice", kind: "kv", items: careItems });
    }

    pushExtraRecordedSection(sections, raw, handled);
    return sections;
  }

  if (reason === "SCLERAL_LENS") {
    const sc = raw as unknown as Partial<ScleralLensData>;
    for (const k of [
      "averageWearingTimeHrs", "wearingRemarks", "ageOfContactLensYears", "ageOfContactLensMonths",
      "wakingWearingTimeHrs", "usageOfSaline", "dailyCleaner", "historySleepingWithCl",
      "parameterTrials", "visionUnit", "distanceVisionOd", "distanceVisionOs", "nearVisionOd", "nearVisionOs",
      "overAcceptanceOd", "overAcceptanceOs", "fittingAssessmentOd", "fittingAssessmentOs",
      "corneaOdNotes", "corneaOsNotes", "impressionOfFitOd", "impressionOfFitOs",
      "finalAdjustmentOd", "finalAdjustmentOs", "remarksOd", "remarksOs",
      "preOrderTrainingSession", "advice", "clinicalSummary",
    ]) {
      handled.add(k);
    }

    const wearItems = compactKv([
      kvItem("avgWear", "Avg Wearing Time (hrs)", sc.averageWearingTimeHrs),
      kvItem("wakingWear", "Waking Wearing Time (hrs)", sc.wakingWearingTimeHrs),
      kvItem("clAgeYrs", "CL Age (years)", sc.ageOfContactLensYears),
      kvItem("clAgeMos", "CL Age (months)", sc.ageOfContactLensMonths),
      kvItem("saline", "Usage of Saline", sc.usageOfSaline),
      kvItem("cleaner", "Daily Cleaner", sc.dailyCleaner),
      kvItem("sleepCl", "Sleeping with CL", sc.historySleepingWithCl),
      kvItem("wearRemarks", "Wearing Remarks", sc.wearingRemarks),
    ]);
    if (wearItems.length > 0) {
      sections.push({ id: "wearHistory", title: "Contact Lens Wear & Care History", kind: "kv", items: wearItems });
    }

    const paramTrials = Array.isArray(sc.parameterTrials) ? sc.parameterTrials : [];
    const trialRows: string[][] = [];
    paramTrials.forEach((tr, i) => {
      for (const [eyeLabel, eye] of [["OD", tr.od], ["OS", tr.os]] as const) {
        if (eye && Object.values(eye).some(cleanStr)) {
          trialRows.push([
            `#${i + 1} ${eyeLabel}`,
            cleanStr(eye.lensNumber) || "—",
            cleanStr(eye.vault) || "—",
            cleanStr(eye.dia) || "—",
            cleanStr(eye.baseCurve) || "—",
            cleanStr(eye.power) || "—",
            cleanStr(eye.toricity) || "—",
            cleanStr(eye.impression) || "—",
          ]);
        }
      }
    });
    if (trialRows.length > 0) {
      sections.push({ id: "parameterTrials", title: "Scleral Parameter Trials", kind: "table", columns: ["Eye", "Lens #", "Vault", "DIA", "BC", "Power", "Toricity", "Impression"], rows: trialRows });
    }

    if ([sc.distanceVisionOd, sc.distanceVisionOs, sc.nearVisionOd, sc.nearVisionOs].some(cleanStr)) {
      sections.push({
        id: "vision",
        title: `Scleral Vision (${cleanStr(sc.visionUnit) || "Feet"})`,
        kind: "table",
        columns: ["Vision", "OD (Right)", "OS (Left)"],
        rows: [
          ["Distance Vision", cleanStr(sc.distanceVisionOd) || "—", cleanStr(sc.distanceVisionOs) || "—"],
          ["Near Vision", cleanStr(sc.nearVisionOd) || "—", cleanStr(sc.nearVisionOs) || "—"],
        ],
      });
    }

    const fitOd = (sc.fittingAssessmentOd || {}) as Record<string, unknown>;
    const fitOs = (sc.fittingAssessmentOs || {}) as Record<string, unknown>;
    const fitRows = Array.from(new Set([...Object.keys(fitOd), ...Object.keys(fitOs)]))
      .filter((k) => cleanStr(fitOd[k]) || cleanStr(fitOs[k]))
      .map((k) => [formatWorkupKey(k), cleanStr(fitOd[k]) || "—", cleanStr(fitOs[k]) || "—"]);
    if (fitRows.length > 0) {
      sections.push({ id: "fittingAssessment", title: "Scleral Fitting Assessment", kind: "table", columns: ["Parameter", "OD (Right)", "OS (Left)"], rows: fitRows });
    }

    const notesItems = compactKv([
      kvItem("corneaOd", "Cornea Notes (OD)", sc.corneaOdNotes),
      kvItem("corneaOs", "Cornea Notes (OS)", sc.corneaOsNotes),
      kvItem("impOd", "Impression of Fit (OD)", sc.impressionOfFitOd),
      kvItem("impOs", "Impression of Fit (OS)", sc.impressionOfFitOs),
      kvItem("adjOd", "Final Adjustment (OD)", sc.finalAdjustmentOd),
      kvItem("adjOs", "Final Adjustment (OS)", sc.finalAdjustmentOs),
      kvItem("remOd", "Remarks (OD)", sc.remarksOd),
      kvItem("remOs", "Remarks (OS)", sc.remarksOs),
      kvItem("preOrder", "Pre-Order Training", sc.preOrderTrainingSession),
      kvItem("advice", "Advice", sc.advice),
    ]);
    if (notesItems.length > 0) {
      sections.push({ id: "scleralNotes", title: "Impression, Adjustments & Advice", kind: "kv", items: notesItems });
    }

    pushExtraRecordedSection(sections, raw, handled);
    return sections;
  }

  pushExtraRecordedSection(sections, raw, handled);
  return sections;
}