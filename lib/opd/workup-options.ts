/**
 * The choices offered by the drop-downs and buttons of the OPD workup forms.
 *
 * The forms and Eva AI both read them from here, so a choice added to a form is known to
 * the assistant straight away. Keep this file free of React so that the server can use it.
 */
import type { OpdWorkupReason } from "@/lib/validations/opd-workup";

// --- Shared by several forms ---
export const VA_OPTIONS = [
  "6/6",
  "6/6p",
  "6/9",
  "6/9p",
  "6/12",
  "6/18",
  "6/24",
  "6/36",
  "6/60",
  "CF 3m",
  "CF 1m",
  "HM+",
  "PL+",
  "N6",
  "N8",
  "N10",
  "N12",
  "N18",
  "N24",
  "N36",
] as const;
export const NEAR_VA_OPTIONS = ["N5", "N6", "N8", "N10", "N12", "N18", "N24", "N36"] as const;

// --- Case Sheet ---
export const COMPLAINT_SUGGESTIONS = [
  "Diminution of vision",
  "Watering",
  "Redness",
  "Pain",
  "Itching",
  "Discharge",
  "Headache",
  "Foreign body sensation",
] as const;
export const DURATION_UNITS = ["Days", "Weeks", "Months", "Years"] as const;
export const EYE_OPTIONS_VERBOSE = [
  { value: "RE", label: "RE (Right Eye)" },
  { value: "LE", label: "LE (Left Eye)" },
  { value: "BE", label: "BE (Both Eyes)" },
] as const;
export const EYE_OPTIONS_SHORT = ["RE", "LE", "BE"] as const;
export const PAST_ILLNESS_DISEASES = [
  "Diabetes Mellitus",
  "Hypertension",
  "Asthma",
  "Cardiac Disease",
  "Thyroid Disorder",
  "Other",
] as const;
export const FAMILY_RELATIONS = [
  "Father",
  "Mother",
  "Sibling",
  "Grandparent",
  "Other",
] as const;
export const FAMILY_DISEASES = [
  "Diabetes Mellitus",
  "Hypertension",
  "Glaucoma",
  "Cataract",
  "Other",
] as const;
export const NUTRITIONAL_OPTIONS = ["Malnourished", "Normal", "Obese"] as const;
export const DIFFERENTLY_ABLED_OPTIONS = ["No", "Yes"] as const;

// --- General OPD ---
export const HISTORY_CHECKBOX_ITEMS = [
  "DM",
  "HTN",
  "Thyroid",
  "Migraine",
  "TBI",
  "Stroke",
  "Learning Issues",
  "Surgery",
] as const;
/** The quick tests of the OPD form and of the prescription. One list, so that the names match. */
export const INVESTIGATION_SUGGESTIONS = [
  "OCT Macula",
  "OCT RNFL",
  "Visual Field / Perimetry",
  "Corneal Topography",
  "Tonometry (IOP)",
  "Fundus Photo",
  "Dilated Fundoscopy",
  "Slit-Lamp Exam",
  "A-Scan / Biometry",
  "B-Scan",
  "Retinoscopy",
  "Subjective Refraction",
  "BV Assessment",
  "Color Vision",
  "Dry Eye Workup",
  "Schirmer's Test",
  "CBC",
  "FBS / PPBS",
  "HbA1c",
] as const;

// --- Myopia Case Sheet ---
export const ANTI_MYOPIA_STRATEGIES = [
  "None",
  "Low-Dose Atropine (0.01% / 0.05%)",
  "DIMS / Defocus Spectacle Lenses (Miyosmart / Stellest)",
  "Orthokeratology (Ortho-K)",
  "Multifocal Soft Contact Lenses",
  "Combination Therapy",
];
export const YES_NO_NA = ["Yes", "No", "Occasional"];
export const PARENT_MYOPIA_OPTIONS = ["None", "Mother Only", "Father Only", "Both Parents", "Unknown"];
export const SIBLING_MYOPIA_OPTIONS = ["Siblings", "Cousins", "Both", "None"];
export const TIME_UNIT_OPTIONS = ["Hours", "Minutes"];
export const VIEWING_DISTANCE_OPTIONS = ["< 20 cm (Very Close)", "20 - 30 cm", "30 - 40 cm (Normal)", "> 40 cm"];
export const THORINGTON_OPTIONS = ["Orthophoria", "Esophoria", "Exophoria", "Lead", "Lag", "Not Tested"];

// --- Orthoptics & BV ---
export const RETINOSCOPY_METHOD_OPTIONS = ["Dry", "Wet / Cycloplegic", "Dynamic", "Mohindra", "MEM"];
export const NPA_METHOD_OPTIONS = ["RAF Rule", "Push-Up", "Push-Down", "Minus Lens"];
export const NPC_TARGET_OPTIONS = ["Accommodative Target", "Penlight", "Penlight + Red/Green"];
export const PRISM_BAR_OPTIONS = ["Horizontal Prism Bar", "Vertical Prism Bar", "Rotary Prism"];

// --- Refraction ---
export const SNELLEN_FULL = [
  "6/3",
  "6/4",
  "6/5",
  "6/6",
  "6/6p",
  "6/9",
  "6/9p",
  "6/12",
  "6/12p",
  "6/18",
  "6/18p",
  "6/24",
  "6/24p",
  "6/36",
  "6/36p",
  "6/60",
  "CF",
  "HM",
  "PL",
  "No PL",
] as const;
export const SNELLEN_BCVA = [
  "6/3",
  "6/4",
  "6/5",
  "6/6",
  "6/6p",
  "6/9",
  "6/9p",
  "6/12",
  "6/12p",
  "6/18",
  "6/18p",
  "6/24",
  "6/24p",
  "6/36",
  "6/36p",
  "6/60",
] as const;
export const PIN_HOLE_OPTIONS = ["NI", ...SNELLEN_BCVA] as const;
export const NEAR_OPTIONS = [
  "N5",
  "N6",
  "N8",
  "N10",
  "N12",
  "N14",
  "N18",
  "N24",
  "N36",
  "N 05",
  "N 06",
  "N 08",
  "N 10",
  "N 12",
  "Defer",
] as const;
export const NEAR_VISION_SUGGESTIONS = [
  "N6 in RE",
  "N6 in LE",
  "N6 in BE",
  "N8 in RE",
  "N8 in LE",
  "Snellen",
  "Jaeger",
  "LogMAR",
] as const;
export const COLOR_VISION_OPTIONS = ["Normal", "Defective", "Not Done"] as const;
export const TAC_OPTIONS = ["Normal", "Abnormal", "Not Done"] as const;
export const PGP_LENS_TYPES = [
  "Single Vision - Distance",
  "Single Vision - Near",
  "Bifocal",
  "Progressive",
] as const;
export const RETINO_METHODS = [
  "Dry",
  "Atropine",
  "Homatropine",
  "Tropicamide",
  "Cyclopentolate",
  "AR",
] as const;
export const BASE_ORIENTATIONS = [
  "Base Up",
  "Base Down",
  "Base In",
  "Base Out",
] as const;
export const LENS_MATERIAL_OPTIONS = [
  "CR-39",
  "Polycarbonate",
  "High Index 1.67",
  "High Index 1.74",
  "Trivex",
  "Glass",
] as const;
export const LENS_TYPE_OPTIONS = [
  "Single Vision",
  "Bifocal",
  "Kryptok",
  "D-Bifocal",
  "Progressive",
  "Executive",
] as const;
export const LENS_TINT_OPTIONS = [
  "Clear",
  "Photochromic",
  "Grey",
  "Brown",
  "Green",
  "Blue Block",
] as const;
export const LENS_COATING_OPTIONS = [
  "Hard Coat",
  "Anti-Reflective (ARC)",
  "Blue Cut",
  "Hydrophobic",
  "UV 400",
] as const;
export const MODE_OF_WEAR_OPTIONS = [
  "Constant",
  "Distance Only",
  "Near / Reading Only",
  "Computer / Task",
] as const;
export const FRAME_MATERIAL_OPTIONS = [
  "Full Rim Plastic / Acetate",
  "Full Rim Metal",
  "Supra / Semi-Rimless",
  "Rimless",
  "Titanium",
] as const;
export const SPECIALITY_LENS_OPTIONS = [
  "None",
  "Myopia Control (DIMS/HAL)",
  "Prism Lens",
  "Low Vision Aid",
  "Sports Protective",
] as const;
export const SPECIAL_INSTRUCTION_OPTIONS = [
  "None",
  "High Index Recommended",
  "Edge Polish",
  "Aspheric Design",
  "Check Vertex Distance",
] as const;
export const DIAGNOSIS_OPTIONS = [
  "Emmetropia",
  "Simple Myopia",
  "Compound Myopic Astigmatism",
  "Hypermetropia",
  "Presbyopia",
] as const;

// --- RGP Lens ---
export const RGP_TRIAL_RESULT_OPTIONS = ["Optimal", "Acceptable", "Steep", "Flat", "Rejected"];
export const POSITION_OPTIONS = ["Central", "Superior", "Inferior", "Nasal", "Temporal"];
export const STABILITY_OPTIONS = ["Stable", "Unstable", "Moderate"];
export const CENTRATION_OPTIONS = ["Well Centered", "Decentered Superior", "Decentered Inferior", "Decentered Lateral"];
export const MOVEMENT_TYPE_OPTIONS = ["Smooth", "Rapid", "Sluggish", "Jerky"];
export const SPEED_OPTIONS = ["Slow", "Moderate", "Fast"];
export const DIRECTION_OPTIONS = ["Vertical", "Oblique", "Horizontal", "With Blink"];

// --- Scleral Lens ---
export const WEARING_HRS_OPTIONS = ["< 2", "2-4", "4-6", "6-8", "8-10", "10-12", "12-14", "> 14"];
export const VISION_UNIT_OPTIONS = ["Feet", "Meters", "LogMAR"];
export const VAULT_OPTIONS = ["Less", "Adequate", "Good", "Generous"];
export const HAPTIC_OPTIONS = ["Tight", "Loose", "Acceptable", "Good"];
export const PRESENT_ABSENT = ["Present", "Absent"];
export const YES_NO = ["Yes", "No"];

// --- Soft Contact Lens ---
export const SOFT_TRIAL_RESULT_OPTIONS = ["Optimal", "Acceptable", "Tight", "Loose", "Rejected"];
export const COVERAGE_OPTIONS = ["Full Limbal Coverage", "Adequate", "Incomplete"];
export const DISPLACEMENT_OPTIONS = ["Centered", "Superior", "Inferior", "Nasal", "Temporal"];
export const LAG_OPTIONS = ["Minimal (< 0.5 mm)", "Moderate (0.5 - 1.0 mm)", "Excessive (> 1.0 mm)"];
export const IMPRESSION_OPTIONS = ["Optimal Fit", "Acceptable Fit", "Tight Fit", "Loose Fit"];

// --- Details without a box of their own ---
export const DURATION_UNIT_OPTIONS = ["days", "weeks", "months"] as const;

const EXTRA_VISION_KEYS = [
  "aidedGlassesDist",
  "aidedGlassesNear",
  "aidedClDist",
  "aidedClNear",
  "nvRs",
  "nvCms",
  "nvChart",
  "amsler",
  "misc",
];

/** Stored by the form's schema but not drawn by the form. Shown under it once filled. */
export const UNLISTED_WORKUP_FIELDS: Partial<Record<OpdWorkupReason, readonly string[]>> = {
  GENERAL_OPD: ["durationValue"],
  REFRACTION: [
    ...["vaRe", "vaLe"].flatMap((eye) => EXTRA_VISION_KEYS.map((key) => `${eye}.${key}`)),
    ...["fsrRe", "fsrLe", "gpRe", "gpLe"].map((eye) => `${eye}.addNv`),
  ],
  MYOPIA_CASE_SHEET: ["others.leadLagUnit"],
  RGP_LENS: ["finalParametersOd.addNearSelect", "finalParametersOs.addNearSelect"],
  SOFT_CONTACT_LENS: ["finalParametersOd.addNearSelect", "finalParametersOs.addNearSelect"],
  SCLERAL_LENS: ["overAcceptanceOd.nearVision", "overAcceptanceOs.nearVision"],
};
