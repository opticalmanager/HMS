import {
  OPD_WORKUP_REASONS,
  OPD_WORKUP_META,
  type OpdWorkupReason,
} from "@/lib/validations/opd-workup";
import { describeChoices } from "@/lib/eva/workup-choices";

/**
 * Compact, exact field-path specifications matching `lib/validations/opd-workup.ts`.
 * All compact schemas are injected (active sheet marked) so cross-sheet commands like
 * "Add Myopia sheet, myopia for 6 years and wearing spectacles for 2 years" succeed in a single shot.
 */
export const WORKUP_SCHEMA_SPECS: Record<OpdWorkupReason, string> = {
  GENERAL_OPD: `GENERAL_OPD: referredBy, place, chiefComplaint, durationValue (digits e.g. "4"), durationUnit ("days"|"weeks"|"months"), historyChecklist (string[], every past illness, allergy or habit by name), historyDetails ({"<history item>": string[]}, e.g. {"Surgery":["Cataract RE 2021"]}), customHistoryItems (set by the app), historyOthers, investigations ([{checked,name}]), unaided:{odDistance,odPh,odNear,osDistance,osPh,osNear}, aidedPgp:{odSph,odCyl,odAxis,odVa,osSph,osCyl,osAxis,osVa,addPower,addVa,wfdt,coverTest,stereoacuity,pupillaryResponse}, prescription:{odSph,odCyl,odAxis,odBcva,osSph,osCyl,osAxis,osBcva,addPower,addBcva}, remarks, ocularExamination, diagnosisSummary, planItems ([{name,setting("clinic"|"home"),eye("OU"|"OD"|"OS"),frequency,duration,notes}]), advice, followUpDate ("YYYY-MM-DD")`,

  REFRACTION: `REFRACTION: vaUnit ("Meter"|"Inch"|"Feet"|"LogMAR"), vaRe/vaLe:{unaidedDist,unaidedNear,aidedGlassesDist,aidedGlassesNear,aidedClDist,aidedClNear,pinhole,nvVal,nvRs,nvCms,nvChart,colorVision,tac,stereopsis,amsler,misc}, ishiharaRe, ishiharaLe, pgpEntries:[{id,reSph,reCyl,reAxis,reAdd,leSph,leCyl,leAxis,leAdd,lensType,remarks}], retinoscopyBlocks:[{id,re/le:{vPower,hPower,vAxis,hAxis,method,sph,cyl,axis,notes}}], fsrRe/fsrLe/gpRe/gpLe:{sph,cyl,axis,prism,base,bcva,addVal,addNv,remarks} (fsr = subjective refraction, use it for a plain spoken "right eye minus 3"; gp = glasses prescription, only when glasses are mentioned), intermediateVisionOpen(boolean), ivReAdd, ivLeAdd, ivWorkingDistanceCm, ivNotes, lensMaterial, lensType, lensTint, lensSurfaceCoating, modeOfWear, frameMaterial, specialityLens, specialInstruction, dispensingRemarks, refractionDiagnosis, refractionDiagnosisNotes`,

  CASE_SHEET: `CASE_SHEET: chiefComplaints (one row on screen) :[{id,complaint,eye("RE"|"LE"|"BE"),durationValue,durationUnit("Days"|"Weeks"|"Months"|"Years")}], chiefComplaintsNotes, heightCms, weightKgs, bmi, bpSystolic, bpDiastolic, historyPresentIllness, pastIllnesses:[{id,disease,durationValue,durationUnit}], historyPastIllnessNotes, familyHistoryRows:[{id,relation,disease}], familyHistoryNotes, surgeries:[{id,procedure,eye("RE"|"LE"|"BE"),date("YYYY-MM-DD"),remarks}], surgeriesNotes, allergies, currentTreatment, personalHistory, nutritionalAssessment("Malnourished"|"Normal"|"Obese"), differentlyAbled("No"|"Yes"), generalExamination, systemicExamination, psychosocialAssessment`,

  ORTHOPTICS_BV: `ORTHOPTICS_BV: chiefComplaints, distanceBcva:{right,left,both}, nearBcva:{right,left,both}, retinoscopyEntries:[{id,rightEye:{top,bottom,left,right,method,sph,cyl,axis,notes},leftEye:{top,bottom,left,right,method,sph,cyl,axis,notes}}], npa:{method,odCm,osCm,ouCm}, npc:{ouCm1,target1,ouCm2,target2}, accommodativeFacility:{odCpm,osCpm,ouCpm,flipperUsedD}, vergenceFacility:{ouCpm,flipperUsedPrism}, fusionVergenceRange:{withPrismBar,nfvBlur,nfvBreak,nfvRecovery,pfvBlur,pfvBreak,pfvRecovery}, vts:{workingDistanceInches,biBreak,biRecovery,boBreak,boRecovery,notes}, nra, pra, sphericalAdds:{odPlus,odMinus,osPlus,osMinus}, otherInvestigations, otherComments`,

  MYOPIA_CASE_SHEET: `MYOPIA_CASE_SHEET: notes, ageOfApparentOnsetYears (digits), myopiaSinceYears (digits), usingSpectaclesSinceYears (digits), usingContactLensYears (digits), currentSpectaclePower:{date,rightEye:{sph,cyl,axis,prism,base,bcva,addNear,remarks},leftEye:{sph,cyl,axis,prism,base,bcva,addNear,remarks}}, historicalSpectaclePowers:[{id,date,rightSph,rightCyl,rightAxis,rightRemarks,leftSph,leftCyl,leftAxis,leftRemarks}], antiMyopiaStrategy, antiMyopiaComments, familyHistory:{myopicParentsCount,myopicParentsType,myopicParentsNotes,myopicSiblingsCount,myopicSiblingsType,myopicSiblingsNotes}, lifestyle:{outdoorWeekdaysValue,outdoorWeekdaysUnit,outdoorWeekdaysNotes,outdoorWeekendsValue,outdoorWeekendsUnit,outdoorWeekendsNotes,nearWorkWeekdaysValue,nearWorkWeekdaysUnit,nearWorkWeekdaysNotes,nearWorkWeekendsValue,nearWorkWeekendsUnit,nearWorkWeekendsNotes,viewingDistanceType,viewingDistanceCm,hobbyOfReading,sleepQuality,readsWritesBeforeBed,usesSmartphoneBeforeSleep,bedLightOnWhileSleeping}, axialLengthEntries:[{id,rightEye,leftEye,date,comments}], relativePeripheralRefraction:{temporalRight,temporalLeft,nasalRight,nasalLeft}, others:{leadLagType,leadLagValue,leadLagUnit,leadLagNotes,phoriaDistanceType,phoriaDistanceNotes,phoriaNearType,phoriaNearNotes,miscellaneous}`,

  RGP_LENS: `RGP_LENS: insertedTrialsOd/Os:[{id,baseCurveMm,sph,cyl,axis,diameterMm,remarks,result}], fittingAssessmentOd/Os:{mode("dynamic"|"static"),position,stability,centration,movementType,movementAmountMm,movementSpeed,movementDirection,opticZoneCoveringPupil}, overRefractionOd/Os:{sph,cyl,axis}, overAcceptanceOd/Os:{sph,cyl,axis,bcva,nearVision}, sphericalEquivalenceOd/Os:{sph,bcva,nearVision}, finalParametersOd/Os:{baseCurveMm,power,diaMm,ozMm,tint,pcr1,pcr2,bcva,addNearValue,addNearSelect,remarks,notes}, careRegimenExplained(boolean), adviceToPatient`,

  SCLERAL_LENS: `SCLERAL_LENS: averageWearingTimeHrs, wearingRemarks, ageOfContactLensYears, ageOfContactLensMonths, wakingWearingTimeHrs, usageOfSaline, dailyCleaner, historySleepingWithCl, parameterTrials:[{id,od/os:{lensNumber,vault,dia,baseCurve,power,eccentricity,hapticInnerSurface,hapticOuterSurface,toricity,impression}}], visionUnit, distanceVisionOd/Os, nearVisionOd/Os, overAcceptanceOd/Os:{sph,cyl,axis,bcva,nearVision,addNear}, fittingAssessmentOd/Os:{vault,haptic,mhc,edgeLift,impingement,lensMovement,conjunctivalCrowding,frontSurfaceDebris,debriCollection}, corneaOdNotes, corneaOsNotes, impressionOfFitOd/Os, finalAdjustmentOd/Os, remarksOd/Os, preOrderTrainingSession, advice`,

  SOFT_CONTACT_LENS: `SOFT_CONTACT_LENS: insertedTrialsOd/Os:[{id,baseCurveMm,sph,cyl,axis,diameterMm,remarks,result}], fittingAssessmentOd/Os:{coverage,centrationXMm,centrationYMm,displacement,movementAmountMm,lagType,lagMm,tightnessPercent,fluting,rotationDeg,rotationDirection,impression}, overRefractionOd/Os:{sph,cyl,axis}, overAcceptanceOd/Os:{sph,cyl,axis,bcva,nearVision}, sphericalEquivalenceOd/Os:{sph,cyl,axis}, finalParametersOd/Os:{baseCurveMm,sph,cyl,axis,diameterMm,bcva,addNearValue,addNearSelect,remarks,notes}, careRegimenExplained(boolean), adviceToPatient`,
};

/**
 * What the fields mean, wherever the key alone is not enough. Each line names how people say
 * a finding and the field it belongs to, so it is not left in a notes box.
 */
export const WORKUP_FIELD_MEANINGS: Record<OpdWorkupReason, string> = {
  GENERAL_OPD: `referredBy = who sent the patient; place = town or address; chiefComplaint = the main problem in words, with its duration; durationValue + durationUnit = how long that problem has lasted (there is no years unit, so "2 years" is "24" and "months"); historyChecklist = past illness and habits (diabetes is "DM", high BP is "HTN"), with "since ..." and surgery details in historyDetails; unaided = vision without glasses; aidedPgp = vision and power with the glasses worn now (wfdt = Worth four dot, coverTest, stereoacuity, pupillaryResponse); prescription = the new glasses power, use it for a plain spoken power; ocularExamination = findings of lids, cornea, lens, fundus, slit lamp and eye pressure; diagnosisSummary = the diagnosis; planItems = each therapy, exercise or care routine in its own row (setting "clinic" when it is done in the clinic in sessions, "home" when the patient does it; duration such as "10 sessions" or "4 weeks"), only when it was spoken; advice = other things the patient is told to do; followUpDate = next visit; remarks = only frame, lens design, IPD and fitting notes`,

  REFRACTION: `unaidedDist / unaidedNear = vision without glasses, far / near; aidedGlassesDist / aidedGlassesNear = with glasses; aidedClDist / aidedClNear = with contact lenses; pinhole = PH vision; tac = Teller acuity cards; pgpEntries = the old glasses; retinoscopyBlocks = retinoscopy / objective power; lensMaterial, lensType, lensTint, lensSurfaceCoating, modeOfWear, frameMaterial = the glasses to be made; refractionDiagnosis = myopia, astigmatism and so on; dispensingRemarks = only what has no field above`,

  CASE_SHEET: `chiefComplaints = each problem with its eye and duration ("Years" is allowed); heightCms, weightKgs, bpSystolic / bpDiastolic ("120 over 80" is "120" and "80"); bmi is worked out by the app; historyPresentIllness = the story of the present problem; pastIllnesses = diabetes, hypertension, asthma and so on with their duration; familyHistoryRows = illness of father, mother, brother and so on; surgeries = operations and lasers with eye and date; allergies = drug, food or other allergy; currentTreatment = medicines and drops used now; personalHistory = smoking, alcohol, sleep, diet, occupation; generalExamination / systemicExamination = examination findings; the four ...Notes fields = only what fits no row of their own section`,

  ORTHOPTICS_BV: `chiefComplaints = symptoms such as headache, double vision, near blur; distanceBcva / nearBcva = best corrected vision, both = both eyes; npa = near point of accommodation in cm; npc = near point of convergence in cm (ouCm1 is the first reading or break, ouCm2 the second or recovery) with the target used; accommodativeFacility = flipper cycles per minute (cpm), flipperUsedD such as "+/-2.00"; vergenceFacility = prism flipper cpm; fusionVergenceRange: nfv = base in / negative, pfv = base out / positive, each blur, break and recovery; vts: bi = base in, bo = base out on the vision therapy system; nra / pra = negative / positive relative accommodation; sphericalAdds = plus and minus adds per eye; otherInvestigations = other tests done; otherComments = only what has no field above`,

  MYOPIA_CASE_SHEET: `ageOfApparentOnsetYears = the patient's AGE when myopia began ("since the age of 8" is "8"); myopiaSinceYears = HOW LONG the patient has had myopia ("myopia for 6 years", "suffering from the past 6 years" is "6"), the app works out the age from it, so never put a duration into ageOfApparentOnsetYears; usingSpectaclesSinceYears = years of wearing glasses; usingContactLensYears = years of wearing contact lenses; currentSpectaclePower = the present power, use it for a plain spoken power; historicalSpectaclePowers = older powers with their date; antiMyopiaStrategy = myopia control treatment: "Low-Dose Atropine (0.01% / 0.05%)" for atropine, "Orthokeratology (Ortho-K)", "DIMS / Defocus Spectacle Lenses (Miyosmart / Stellest)", "Multifocal Soft Contact Lenses", "Combination Therapy", or "None" only when the speaker says there is none, antiMyopiaComments = how it is going; familyHistory = myopic parents, brothers and sisters: count, type, notes; lifestyle: outdoor = hours outside, nearWork = hours of reading, study, phone and screens, each for weekdays and weekends with the number in Value and hours or minutes in Unit; viewingDistanceCm = reading distance; sleepQuality = sleep in words; axialLengthEntries = eye length in mm per eye; relativePeripheralRefraction = temporal and nasal; others: leadLag = lead or lag of accommodation, phoriaDistance / phoriaNear = eso or exo (the amount goes into ...Notes); notes = only what has no field above`,

  RGP_LENS: `insertedTrials = each trial lens put on the eye (baseCurveMm = BC, diameterMm = DIA); fittingAssessment = how the lens sits and moves; overRefraction = power over the lens; overAcceptance = accepted power with vision; sphericalEquivalence; finalParameters = the lens to be ordered (diaMm = diameter, ozMm = optic zone, pcr1 / pcr2 = peripheral curves, addNearValue = near add), its remarks and notes = only what has no field; careRegimenExplained = true when care was explained; adviceToPatient = cleaning, wearing time and other advice`,

  SCLERAL_LENS: `averageWearingTimeHrs = hours a day the lens is worn; wakingWearingTimeHrs = hours awake with the lens; ageOfContactLensYears / ageOfContactLensMonths = how old the present lens is; usageOfSaline, dailyCleaner = the cleaning product, historySleepingWithCl = sleeps with the lens; parameterTrials = trial lenses (dia = diameter, baseCurve = BC); distanceVision / nearVision = vision with the lens; overAcceptance = accepted power over the lens; fittingAssessment: vault = clearance over the cornea, mhc = mid-haptic compression, edgeLift, impingement, lensMovement, debris; corneaOdNotes / corneaOsNotes = corneal findings; impressionOfFit = the overall fit; finalAdjustment = changes for the final lens; preOrderTrainingSession = lens handling training; advice = what the patient is told; wearingRemarks and remarksOd/Os = only what has no field above`,

  SOFT_CONTACT_LENS: `insertedTrials = each trial lens put on the eye (baseCurveMm = BC, diameterMm = DIA); fittingAssessment: coverage, centration in mm, movementAmountMm = movement on blink, lag, tightnessPercent = push-up tightness, rotation in degrees (toric lenses); overRefraction = power over the lens; overAcceptance = accepted power with vision; finalParameters = the lens to be ordered (addNearValue = near add), its remarks and notes = only what has no field; careRegimenExplained = true when care was explained; adviceToPatient = cleaning, wearing time, replacement and other advice`,
};

/**
 * Boxes that take any text. A finding that lands here is checked once more against the
 * other fields of the form.
 */
export const WORKUP_CATCH_ALL_FIELDS: Record<OpdWorkupReason, readonly string[]> = {
  GENERAL_OPD: ["remarks", "historyOthers"],
  REFRACTION: ["dispensingRemarks", "refractionDiagnosisNotes"],
  CASE_SHEET: [
    "chiefComplaintsNotes",
    "historyPastIllnessNotes",
    "familyHistoryNotes",
    "surgeriesNotes",
  ],
  ORTHOPTICS_BV: ["otherComments"],
  MYOPIA_CASE_SHEET: ["notes", "others.miscellaneous"],
  RGP_LENS: [
    "finalParametersOd.remarks",
    "finalParametersOd.notes",
    "finalParametersOs.remarks",
    "finalParametersOs.notes",
  ],
  SCLERAL_LENS: ["wearingRemarks", "remarksOd", "remarksOs"],
  SOFT_CONTACT_LENS: [
    "finalParametersOd.remarks",
    "finalParametersOd.notes",
    "finalParametersOs.remarks",
    "finalParametersOs.notes",
  ],
};

/** One form as the model sees it: keys, meanings and usual answers. */
export function describeWorkupForm(reason: OpdWorkupReason): string {
  return `${OPD_WORKUP_META[reason].shortLabel} — ${WORKUP_SCHEMA_SPECS[reason]}\n  MEANINGS: ${WORKUP_FIELD_MEANINGS[reason]}\n  CHOICES (the form's usual answers, * = Od/Os or right/left): ${describeChoices(reason)}`;
}

/**
 * Builds the dynamic OPD workup schema prompt section:
 * injects every compact spec and names the open sheet. Forms can be filled by
 * voice from any page, and without the specs the model guesses field names that do not exist.
 */
export function buildActiveWorkupPromptSection(
  activeReason?: OpdWorkupReason | null,
  availableReasons?: OpdWorkupReason[]
): string {
  const reasons =
    availableReasons && availableReasons.length > 0 ? availableReasons : [...OPD_WORKUP_REASONS];

  const lines = reasons.map((r) => `* ${describeWorkupForm(r)}`);

  return [
    `OPD WORKUP SCHEMAS (use ONLY these exact keys, and place them INSIDE the "patch" object of patch_opd_workup — e.g. {"workupReason":"GENERAL_OPD","summary":"...","patch":{"chiefComplaint":"...","prescription":{"odSph":"-2.00"}}}. When targeting a non-active sheet, emit switch_or_add_opd_workup first AND patch_opd_workup with an explicit workupReason):`,
    `CHOICES RULE: write what was said. Use a listed option only when it means exactly the same, and never one that adds or changes a number, range, dose or grade: "8 hours" is "8", not "8-10", and "mild" is "mild", not "Present". Only fields marked "(only these)" must use a listed option; when none fits, leave the field out and put the spoken words in the form's notes or remarks.`,
    `FIELD RULE: every spoken finding goes into the field whose meaning it matches. People say "add in the notes", "write" or "mention" for anything they want recorded: this never means the notes field. A field described as "only what has no field" takes just the leftover words, and never repeats what is in another field.`,
    ...lines,
    `The open form is ${activeReason ?? "none"}.`,
  ].join("\n");
}
