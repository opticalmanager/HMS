import {
  ANTI_MYOPIA_STRATEGIES,
  BASE_ORIENTATIONS,
  CENTRATION_OPTIONS,
  COLOR_VISION_OPTIONS,
  COMPLAINT_SUGGESTIONS,
  COVERAGE_OPTIONS,
  DIAGNOSIS_OPTIONS,
  DIFFERENTLY_ABLED_OPTIONS,
  DIRECTION_OPTIONS,
  DISPLACEMENT_OPTIONS,
  DURATION_UNITS,
  EYE_OPTIONS_SHORT,
  FAMILY_DISEASES,
  FAMILY_RELATIONS,
  FRAME_MATERIAL_OPTIONS,
  HAPTIC_OPTIONS,
  HISTORY_CHECKBOX_ITEMS,
  IMPRESSION_OPTIONS,
  INVESTIGATION_SUGGESTIONS,
  LAG_OPTIONS,
  LENS_COATING_OPTIONS,
  LENS_MATERIAL_OPTIONS,
  LENS_TINT_OPTIONS,
  LENS_TYPE_OPTIONS,
  MODE_OF_WEAR_OPTIONS,
  MOVEMENT_TYPE_OPTIONS,
  NPA_METHOD_OPTIONS,
  NPC_TARGET_OPTIONS,
  NUTRITIONAL_OPTIONS,
  PARENT_MYOPIA_OPTIONS,
  PAST_ILLNESS_DISEASES,
  PGP_LENS_TYPES,
  POSITION_OPTIONS,
  PRESENT_ABSENT,
  PRISM_BAR_OPTIONS,
  RETINOSCOPY_METHOD_OPTIONS,
  RETINO_METHODS,
  RGP_TRIAL_RESULT_OPTIONS,
  SIBLING_MYOPIA_OPTIONS,
  SOFT_TRIAL_RESULT_OPTIONS,
  SPECIALITY_LENS_OPTIONS,
  SPECIAL_INSTRUCTION_OPTIONS,
  SPEED_OPTIONS,
  STABILITY_OPTIONS,
  TAC_OPTIONS,
  THORINGTON_OPTIONS,
  TIME_UNIT_OPTIONS,
  VAULT_OPTIONS,
  VIEWING_DISTANCE_OPTIONS,
  VISION_UNIT_OPTIONS,
  WEARING_HRS_OPTIONS,
  YES_NO,
  YES_NO_NA,
} from "@/lib/opd/workup-options";
import type { OpdWorkupReason } from "@/lib/validations/opd-workup";

/**
 * Which choices each OPD form field offers, and how a spoken value finds its choice.
 *
 * A path uses `*` where the form repeats a field per eye, and leaves row numbers out:
 * `insertedTrials*.result` covers every trial of both eyes.
 */
export interface FieldChoices {
  options: readonly string[];
  /** Buttons can only show one of the options. Drop-downs also accept free text. */
  strict?: boolean;
}

const free = (options: readonly string[]): FieldChoices => ({ options });
const strict = (options: readonly string[]): FieldChoices => ({ options, strict: true });

export const WORKUP_FIELD_CHOICES: Record<OpdWorkupReason, Record<string, FieldChoices>> = {
  GENERAL_OPD: {
    historyChecklist: free(HISTORY_CHECKBOX_ITEMS),
    "investigations.name": free(INVESTIGATION_SUGGESTIONS),
  },
  REFRACTION: {
    "va*.colorVision": free(COLOR_VISION_OPTIONS),
    "va*.tac": free(TAC_OPTIONS),
    "pgpEntries.lensType": free(PGP_LENS_TYPES),
    "retinoscopyBlocks.*.method": free(RETINO_METHODS),
    "fsr*.base": free(BASE_ORIENTATIONS),
    "gp*.base": free(BASE_ORIENTATIONS),
    lensMaterial: free(LENS_MATERIAL_OPTIONS),
    lensType: free(LENS_TYPE_OPTIONS),
    lensTint: free(LENS_TINT_OPTIONS),
    lensSurfaceCoating: free(LENS_COATING_OPTIONS),
    modeOfWear: free(MODE_OF_WEAR_OPTIONS),
    frameMaterial: free(FRAME_MATERIAL_OPTIONS),
    specialityLens: free(SPECIALITY_LENS_OPTIONS),
    specialInstruction: free(SPECIAL_INSTRUCTION_OPTIONS),
    refractionDiagnosis: free(DIAGNOSIS_OPTIONS),
  },
  CASE_SHEET: {
    "chiefComplaints.complaint": free(COMPLAINT_SUGGESTIONS),
    "chiefComplaints.eye": free(EYE_OPTIONS_SHORT),
    "chiefComplaints.durationUnit": free(DURATION_UNITS),
    "pastIllnesses.disease": free(PAST_ILLNESS_DISEASES),
    "pastIllnesses.durationUnit": free(DURATION_UNITS),
    "familyHistoryRows.relation": free(FAMILY_RELATIONS),
    "familyHistoryRows.disease": free(FAMILY_DISEASES),
    "surgeries.eye": free(EYE_OPTIONS_SHORT),
    nutritionalAssessment: strict(NUTRITIONAL_OPTIONS),
    differentlyAbled: strict(DIFFERENTLY_ABLED_OPTIONS),
  },
  ORTHOPTICS_BV: {
    "retinoscopyEntries.*.method": free(RETINOSCOPY_METHOD_OPTIONS),
    "npa.method": free(NPA_METHOD_OPTIONS),
    "npc.target1": free(NPC_TARGET_OPTIONS),
    "npc.target2": free(NPC_TARGET_OPTIONS),
    "fusionVergenceRange.withPrismBar": free(PRISM_BAR_OPTIONS),
  },
  MYOPIA_CASE_SHEET: {
    antiMyopiaStrategy: free(ANTI_MYOPIA_STRATEGIES),
    "familyHistory.myopicParentsType": free(PARENT_MYOPIA_OPTIONS),
    "familyHistory.myopicSiblingsType": free(SIBLING_MYOPIA_OPTIONS),
    "lifestyle.outdoorWeekdaysUnit": free(TIME_UNIT_OPTIONS),
    "lifestyle.outdoorWeekendsUnit": free(TIME_UNIT_OPTIONS),
    "lifestyle.nearWorkWeekdaysUnit": free(TIME_UNIT_OPTIONS),
    "lifestyle.nearWorkWeekendsUnit": free(TIME_UNIT_OPTIONS),
    "lifestyle.viewingDistanceType": free(VIEWING_DISTANCE_OPTIONS),
    "lifestyle.hobbyOfReading": free(YES_NO_NA),
    "lifestyle.readsWritesBeforeBed": free(YES_NO_NA),
    "lifestyle.usesSmartphoneBeforeSleep": free(YES_NO_NA),
    "lifestyle.bedLightOnWhileSleeping": free(YES_NO_NA),
    "others.leadLagType": free(THORINGTON_OPTIONS),
    "others.phoriaDistanceType": free(THORINGTON_OPTIONS),
    "others.phoriaNearType": free(THORINGTON_OPTIONS),
  },
  RGP_LENS: {
    "insertedTrials*.result": free(RGP_TRIAL_RESULT_OPTIONS),
    "fittingAssessment*.position": free(POSITION_OPTIONS),
    "fittingAssessment*.stability": free(STABILITY_OPTIONS),
    "fittingAssessment*.centration": free(CENTRATION_OPTIONS),
    "fittingAssessment*.movementType": free(MOVEMENT_TYPE_OPTIONS),
    "fittingAssessment*.movementSpeed": free(SPEED_OPTIONS),
    "fittingAssessment*.movementDirection": free(DIRECTION_OPTIONS),
    "fittingAssessment*.opticZoneCoveringPupil": strict(YES_NO),
  },
  SCLERAL_LENS: {
    averageWearingTimeHrs: free(WEARING_HRS_OPTIONS),
    wakingWearingTimeHrs: free(WEARING_HRS_OPTIONS),
    usageOfSaline: strict(YES_NO),
    historySleepingWithCl: strict(YES_NO),
    visionUnit: free(VISION_UNIT_OPTIONS),
    "fittingAssessment*.vault": strict(VAULT_OPTIONS),
    "fittingAssessment*.haptic": strict(HAPTIC_OPTIONS),
    "fittingAssessment*.mhc": strict(PRESENT_ABSENT),
    "fittingAssessment*.edgeLift": strict(PRESENT_ABSENT),
    "fittingAssessment*.impingement": strict(PRESENT_ABSENT),
    "fittingAssessment*.lensMovement": strict(PRESENT_ABSENT),
    "fittingAssessment*.conjunctivalCrowding": strict(PRESENT_ABSENT),
    "fittingAssessment*.frontSurfaceDebris": strict(PRESENT_ABSENT),
    "fittingAssessment*.debriCollection": strict(PRESENT_ABSENT),
  },
  SOFT_CONTACT_LENS: {
    "insertedTrials*.result": free(SOFT_TRIAL_RESULT_OPTIONS),
    "fittingAssessment*.coverage": free(COVERAGE_OPTIONS),
    "fittingAssessment*.displacement": free(DISPLACEMENT_OPTIONS),
    "fittingAssessment*.lagType": free(LAG_OPTIONS),
    "fittingAssessment*.fluting": strict(YES_NO),
    "fittingAssessment*.rotationDirection": strict(["R", "L"]),
    "fittingAssessment*.impression": free(IMPRESSION_OPTIONS),
  },
};

/** `insertedTrialsOd[0].result` and `insertedTrialsOs.2.result` -> `insertedTrials*.result`. */
export function toChoicePath(path: string): string {
  return path
    .replace(/\[\d+\]/g, "")
    .split(".")
    .filter((segment) => !/^\d+$/.test(segment))
    .map((segment) =>
      /^(rightEye|leftEye|od|os|re|le)$/.test(segment)
        ? "*"
        : segment.replace(/(Od|Os|Re|Le)$/, "*")
    )
    .join(".");
}

export function getFieldChoices(reason: OpdWorkupReason, path: string): FieldChoices | undefined {
  return WORKUP_FIELD_CHOICES[reason][toChoicePath(path)];
}

/** Words that mean an option without being spelled like it. Checked only against real options. */
const SPOKEN_ALIASES: Record<string, readonly string[]> = {
  yes: ["yes", "present"],
  y: ["yes", "present"],
  true: ["yes", "present"],
  positive: ["yes", "present"],
  seen: ["present"],
  no: ["no", "absent", "none"],
  n: ["no", "absent"],
  false: ["no", "absent"],
  nil: ["none", "absent", "no"],
  none: ["none", "absent", "no"],
  negative: ["absent", "no"],
  "not present": ["absent"],
  "not seen": ["absent"],
  sometimes: ["occasional"],
  occasionally: ["occasional"],
  right: ["re", "r"],
  "right eye": ["re"],
  od: ["re"],
  left: ["le", "l"],
  "left eye": ["le"],
  os: ["le"],
  both: ["be"],
  "both eyes": ["be"],
  ou: ["be"],
  hr: ["hours"],
  hrs: ["hours"],
  min: ["minutes"],
  mins: ["minutes"],
  metre: ["meters", "meter"],
  metres: ["meters", "meter"],
  foot: ["feet"],
  ortho: ["orthophoria"],
  eso: ["esophoria"],
  exo: ["exophoria"],
  bu: ["base up"],
  bd: ["base down"],
  bi: ["base in"],
  bo: ["base out"],
  dm: ["diabetes mellitus"],
  diabetes: ["diabetes mellitus"],
  diabetic: ["diabetes mellitus"],
  sugar: ["diabetes mellitus"],
  htn: ["hypertension"],
  "high bp": ["hypertension"],
  bp: ["hypertension"],
  brother: ["sibling"],
  sister: ["sibling"],
  grandfather: ["grandparent"],
  grandmother: ["grandparent"],
};

const FILLER = new Set(["the", "is", "a", "an", "of", "with", "eye", "lens", "lenses", "fit", "fitting", "test", "type"]);

function clean(text: string): string {
  return text
    .toLowerCase()
    .replace(/\b(less than|below|under|upto|up to)\b/g, "<")
    .replace(/\b(more than|greater than|over|above)\b/g, ">")
    .replace(/(\d)\s*(?:to|-|–)\s*(?=\d)/g, "$1-")
    .replace(/([<>])\s*/g, "$1")
    .replace(/[^a-z0-9<>.\-%]+/g, " ")
    .replace(/(^|\s)[-.]+|[-.]+(?=\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function words(text: string): string[] {
  return clean(text)
    .split(/[\s-]+/)
    .filter((w) => w && !FILLER.has(w));
}

/** "superiorly" fits "superior", and "decentred" fits "decentered". */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const root = (w: string) => w.replace(/(ally|ly|ing|ed|s)$/, "");
  return a.length > 3 && b.length > 3 && root(a) === root(b);
}

/**
 * Finds the option a spoken value stands for, or undefined when it is not certain.
 *
 * It only matches when nothing that was said would be lost: "atropine" becomes the atropine
 * option, but "slightly loose" is not turned into "Loose", and a value with its own number
 * is never swapped for an option with other numbers.
 */
export function resolveChoice(value: string, options: readonly string[]): string | undefined {
  const spoken = clean(value);
  if (!spoken) return undefined;

  const exact = options.find((o) => clean(o) === spoken);
  if (exact) return exact;

  const alias = SPOKEN_ALIASES[spoken];
  if (alias) {
    for (const meaning of alias) {
      const match = options.find((o) => clean(o) === meaning);
      if (match) return match;
    }
  }

  // "Minimal (< 0.5 mm)" is also "minimal", and "Anti-Reflective (ARC)" is also "arc".
  const byPart = options.filter((o) =>
    o.split(/[()/]/).some((part) => clean(part) === spoken)
  );
  if (byPart.length === 1) return byPart[0];
  if (byPart.length > 1 || /\d/.test(spoken)) return undefined;

  const said = words(value);
  if (said.length === 0) return undefined;
  const candidates = options.filter((o) => {
    const offered = words(o);
    return said.every((w) => offered.some((x) => sameWord(w, x)));
  });
  return candidates.length === 1 ? candidates[0] : undefined;
}

/**
 * One line per form that tells the language model which choices its fields offer. Choices
 * with numbers are left out where free text is allowed: the model would round "8 hours" to
 * the option "8-10". `resolveChoice` still finds the option when it was really said.
 */
export function describeChoices(reason: OpdWorkupReason): string {
  return Object.entries(WORKUP_FIELD_CHOICES[reason])
    .map(([path, choices]): [string, FieldChoices] => [
      path,
      choices.strict
        ? choices
        : { ...choices, options: choices.options.filter((o) => !/\d/.test(o)) },
    ])
    .filter(([, { options }]) => options.length > 0)
    .map(([path, { options, strict: only }]) => `${path}${only ? " (only these)" : ""}: ${options.join(" | ")}`)
    .join("; ");
}
