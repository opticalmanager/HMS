import {
  OPD_WORKUP_REASONS,
  OPD_WORKUP_META,
  type OpdWorkupReason,
} from "@/lib/validations/opd-workup";
import { describeChoices } from "@/lib/eva/workup-choices";

/**
 * Compact, exact field-path specifications matching `lib/validations/opd-workup.ts`.
 * All compact schemas are injected (active sheet marked) so cross-sheet commands like
 * "Add Myopia sheet and mark suffering from myopia for 24 years and wearing spectacles
 * for 2 years" succeed in a single shot.
 */
export const WORKUP_SCHEMA_SPECS: Record<OpdWorkupReason, string> = {
  GENERAL_OPD: `GENERAL_OPD: referredBy, place, chiefComplaint, durationValue (digits e.g. "4"), durationUnit ("days"|"weeks"|"months"), historyChecklist (string[], every past illness, allergy or habit by name), historyDetails ({"<history item>": string[]}, e.g. {"Surgery":["Cataract RE 2021"]}), customHistoryItems (set by the app), historyOthers, investigations ([{checked,name}]), unaided:{odDistance,odPh,odNear,osDistance,osPh,osNear}, aidedPgp:{odSph,odCyl,odAxis,odVa,osSph,osCyl,osAxis,osVa,addPower,addVa,wfdt,coverTest,stereoacuity,pupillaryResponse}, prescription:{odSph,odCyl,odAxis,odBcva,osSph,osCyl,osAxis,osBcva,addPower,addBcva}, remarks, ocularExamination, diagnosisSummary, advice, followUpDate ("YYYY-MM-DD")`,

  REFRACTION: `REFRACTION: vaUnit ("Meter"|"Inch"|"Feet"|"LogMAR"), vaRe/vaLe:{unaidedDist,unaidedNear,aidedGlassesDist,aidedGlassesNear,aidedClDist,aidedClNear,pinhole,nvVal,nvRs,nvCms,nvChart,colorVision,tac,stereopsis,amsler,misc}, ishiharaRe, ishiharaLe, pgpEntries:[{id,reSph,reCyl,reAxis,reAdd,leSph,leCyl,leAxis,leAdd,lensType,remarks}], retinoscopyBlocks:[{id,re/le:{vPower,hPower,vAxis,hAxis,method,sph,cyl,axis,notes}}], fsrRe/fsrLe/gpRe/gpLe:{sph,cyl,axis,prism,base,bcva,addVal,addNv,remarks} (fsr = subjective refraction, use it for a plain spoken "right eye minus 3"; gp = glasses prescription, only when glasses are mentioned), intermediateVisionOpen(boolean), ivReAdd, ivLeAdd, ivWorkingDistanceCm, ivNotes, lensMaterial, lensType, lensTint, lensSurfaceCoating, modeOfWear, frameMaterial, specialityLens, specialInstruction, dispensingRemarks, refractionDiagnosis, refractionDiagnosisNotes`,

  CASE_SHEET: `CASE_SHEET: chiefComplaints (one row on screen) :[{id,complaint,eye("RE"|"LE"|"BE"),durationValue,durationUnit("Days"|"Weeks"|"Months"|"Years")}], chiefComplaintsNotes, heightCms, weightKgs, bmi, bpSystolic, bpDiastolic, historyPresentIllness, pastIllnesses:[{id,disease,durationValue,durationUnit}], historyPastIllnessNotes, familyHistoryRows:[{id,relation,disease}], familyHistoryNotes, surgeries:[{id,procedure,eye("RE"|"LE"|"BE"),date("YYYY-MM-DD"),remarks}], surgeriesNotes, allergies, currentTreatment, personalHistory, nutritionalAssessment("Malnourished"|"Normal"|"Obese"), differentlyAbled("No"|"Yes"), generalExamination, systemicExamination, psychosocialAssessment`,

  ORTHOPTICS_BV: `ORTHOPTICS_BV: chiefComplaints, distanceBcva:{right,left,both}, nearBcva:{right,left,both}, retinoscopyEntries:[{id,rightEye:{top,bottom,left,right,method,sph,cyl,axis,notes},leftEye:{top,bottom,left,right,method,sph,cyl,axis,notes}}], npa:{method,odCm,osCm,ouCm}, npc:{ouCm1,target1,ouCm2,target2}, accommodativeFacility:{odCpm,osCpm,ouCpm,flipperUsedD}, vergenceFacility:{ouCpm,flipperUsedPrism}, fusionVergenceRange:{withPrismBar,nfvBlur,nfvBreak,nfvRecovery,pfvBlur,pfvBreak,pfvRecovery}, vts:{workingDistanceInches,biBreak,biRecovery,boBreak,boRecovery,notes}, nra, pra, sphericalAdds:{odPlus,odMinus,osPlus,osMinus}, otherInvestigations, otherComments`,

  MYOPIA_CASE_SHEET: `MYOPIA_CASE_SHEET: notes, ageOfApparentOnsetYears (string, digits e.g. "24"), usingSpectaclesSinceYears (string, digits e.g. "2"), usingContactLensYears (string), currentSpectaclePower:{date,rightEye:{sph,cyl,axis,prism,base,bcva,addNear,remarks},leftEye:{sph,cyl,axis,prism,base,bcva,addNear,remarks}}, historicalSpectaclePowers:[{id,date,rightSph,rightCyl,rightAxis,rightRemarks,leftSph,leftCyl,leftAxis,leftRemarks}], antiMyopiaStrategy, antiMyopiaComments, familyHistory:{myopicParentsCount,myopicParentsType,myopicParentsNotes,myopicSiblingsCount,myopicSiblingsType,myopicSiblingsNotes}, lifestyle:{outdoorWeekdaysValue,outdoorWeekdaysUnit,outdoorWeekdaysNotes,outdoorWeekendsValue,outdoorWeekendsUnit,outdoorWeekendsNotes,nearWorkWeekdaysValue,nearWorkWeekdaysUnit,nearWorkWeekdaysNotes,nearWorkWeekendsValue,nearWorkWeekendsUnit,nearWorkWeekendsNotes,viewingDistanceType,viewingDistanceCm,hobbyOfReading,sleepQuality,readsWritesBeforeBed,usesSmartphoneBeforeSleep,bedLightOnWhileSleeping}, axialLengthEntries:[{id,rightEye,leftEye,date,comments}], relativePeripheralRefraction:{temporalRight,temporalLeft,nasalRight,nasalLeft}, others:{leadLagType,leadLagValue,leadLagUnit,leadLagNotes,phoriaDistanceType,phoriaDistanceNotes,phoriaNearType,phoriaNearNotes,miscellaneous}`,

  RGP_LENS: `RGP_LENS: insertedTrialsOd/Os:[{id,baseCurveMm,sph,cyl,axis,diameterMm,remarks,result}], fittingAssessmentOd/Os:{mode("dynamic"|"static"),position,stability,centration,movementType,movementAmountMm,movementSpeed,movementDirection,opticZoneCoveringPupil}, overRefractionOd/Os:{sph,cyl,axis}, overAcceptanceOd/Os:{sph,cyl,axis,bcva,nearVision}, sphericalEquivalenceOd/Os:{sph,bcva,nearVision}, finalParametersOd/Os:{baseCurveMm,power,diaMm,ozMm,tint,pcr1,pcr2,bcva,addNearValue,addNearSelect,remarks,notes}, careRegimenExplained(boolean), adviceToPatient`,

  SCLERAL_LENS: `SCLERAL_LENS: averageWearingTimeHrs, wearingRemarks, ageOfContactLensYears, ageOfContactLensMonths, wakingWearingTimeHrs, usageOfSaline, dailyCleaner, historySleepingWithCl, parameterTrials:[{id,od/os:{lensNumber,vault,dia,baseCurve,power,eccentricity,hapticInnerSurface,hapticOuterSurface,toricity,impression}}], visionUnit, distanceVisionOd/Os, nearVisionOd/Os, overAcceptanceOd/Os:{sph,cyl,axis,bcva,nearVision,addNear}, fittingAssessmentOd/Os:{vault,haptic,mhc,edgeLift,impingement,lensMovement,conjunctivalCrowding,frontSurfaceDebris,debriCollection}, corneaOdNotes, corneaOsNotes, impressionOfFitOd/Os, finalAdjustmentOd/Os, remarksOd/Os, preOrderTrainingSession, advice`,

  SOFT_CONTACT_LENS: `SOFT_CONTACT_LENS: insertedTrialsOd/Os:[{id,baseCurveMm,sph,cyl,axis,diameterMm,remarks,result}], fittingAssessmentOd/Os:{coverage,centrationXMm,centrationYMm,displacement,movementAmountMm,lagType,lagMm,tightnessPercent,fluting,rotationDeg,rotationDirection,impression}, overRefractionOd/Os:{sph,cyl,axis}, overAcceptanceOd/Os:{sph,cyl,axis,bcva,nearVision}, sphericalEquivalenceOd/Os:{sph,cyl,axis}, finalParametersOd/Os:{baseCurveMm,sph,cyl,axis,diameterMm,bcva,addNearValue,addNearSelect,remarks,notes}, careRegimenExplained(boolean), adviceToPatient`,
};

/**
 * Builds the dynamic OPD workup schema prompt section:
 * injects every compact spec, marking `[ACTIVE]` on the open sheet. Forms can be filled by
 * voice from any page, and without the specs the model guesses field names that do not exist.
 */
export function buildActiveWorkupPromptSection(
  activeReason?: OpdWorkupReason | null,
  availableReasons?: OpdWorkupReason[]
): string {
  const reasons =
    availableReasons && availableReasons.length > 0 ? availableReasons : [...OPD_WORKUP_REASONS];

  const lines = reasons.map((r) => {
    const tag = r === activeReason ? "[ACTIVE] " : "";
    return `* ${tag}${OPD_WORKUP_META[r].shortLabel} — ${WORKUP_SCHEMA_SPECS[r]}\n  CHOICES (the form's usual answers, * = Od/Os or right/left): ${describeChoices(r)}`;
  });

  return [
    `OPD WORKUP SCHEMAS (use ONLY these exact keys, and place them INSIDE the "patch" object of patch_opd_workup — e.g. {"workupReason":"GENERAL_OPD","summary":"...","patch":{"chiefComplaint":"...","prescription":{"odSph":"-2.00"}}}. When targeting a non-active sheet, emit switch_or_add_opd_workup first AND patch_opd_workup with an explicit workupReason):`,
    `CHOICES RULE: write what was said. Use a listed option only when it means exactly the same, and never one that adds or changes a number, range, dose or grade: "8 hours" is "8", not "8-10", and "mild" is "mild", not "Present". Only fields marked "(only these)" must use a listed option; when none fits, leave the field out and put the spoken words in the form's notes or remarks.`,
    ...lines,
  ].join("\n");
}
