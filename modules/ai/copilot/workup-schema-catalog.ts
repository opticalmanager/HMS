import {
  OPD_WORKUP_REASONS,
  OPD_WORKUP_META,
  type OpdWorkupReason,
} from "@/lib/validations/opd-workup";

/**
 * Compact, exact field-path specifications matching `lib/validations/opd-workup.ts`.
 * Used for dynamic active-form schema injection so Eva AI only receives the full
 * nested schema of the sheet currently on screen (saving ~60%+ prompt tokens).
 */
export const WORKUP_SCHEMA_SPECS: Record<OpdWorkupReason, string> = {
  GENERAL_OPD: `GENERAL_OPD:
  referredBy (string), place (string), chiefComplaint (string),
  durationValue (string, digits only e.g. "4"), durationUnit ("days"|"weeks"|"months"),
  historyChecklist (string[] — e.g. "DM", "HTN", "Thyroid", "Migraine", "TBI", "Stroke", "Learning Issues", "Surgery", "Others"),
  customHistoryItems (string[]), historyDetails (Record<string, string[]>), historyOthers (string),
  clinicalHistoryTags (string[] — exact chip names: "No prior ocular surgery", "Spectacle wearer", "Contact lens wearer", "Family history of glaucoma", "Hypertensive", "Diabetic", "No known drug allergies"),
  investigations ([{ checked: boolean, name: string }]),
  unaided: { odDistance, odPh, odNear, osDistance, osPh, osNear },
  aidedPgp: { odSph, odCyl, odAxis, odVa, osSph, osCyl, osAxis, osVa, addPower, addVa, wfdt, coverTest, stereoacuity, pupillaryResponse },
  prescription: { odSph, odCyl, odAxis, odBcva, osSph, osCyl, osAxis, osBcva, addPower, addBcva },
  remarks (string), ocularExamination (string), diagnosisSummary (string), advice (string), followUpDate ("YYYY-MM-DD")`,

  ORTHOPTICS_BV: `ORTHOPTICS_BV:
  chiefComplaints (string),
  distanceBcva: { right, left, both }, nearBcva: { right, left, both },
  retinoscopyEntries: [{ id, rightEye: { top, bottom, left, right, method, sph, cyl, axis, notes }, leftEye: { top, bottom, left, right, method, sph, cyl, axis, notes } }],
  npa: { method, odCm, osCm, ouCm },
  npc: { ouCm1, target1, ouCm2, target2 },
  accommodativeFacility: { odCpm, osCpm, ouCpm, flipperUsedD },
  vergenceFacility: { ouCpm, flipperUsedPrism },
  fusionVergenceRange: { withPrismBar, nfvBlur, nfvBreak, nfvRecovery, pfvBlur, pfvBreak, pfvRecovery },
  vts: { workingDistanceInches, biBreak, biRecovery, boBreak, boRecovery, notes },
  nra (string), pra (string),
  sphericalAdds: { odPlus, odMinus, osPlus, osMinus },
  otherInvestigations (string), otherComments (string)`,

  MYOPIA_CASE_SHEET: `MYOPIA_CASE_SHEET:
  notes (string), ageOfApparentOnsetYears (string), usingSpectaclesSinceYears (string), usingContactLensYears (string),
  currentSpectaclePower: { date, rightEye: { sph, cyl, axis, prism, base, bcva, addNear, remarks }, leftEye: { sph, cyl, axis, prism, base, bcva, addNear, remarks } },
  historicalSpectaclePowers: [{ id, date, rightSph, rightCyl, rightAxis, rightRemarks, leftSph, leftCyl, leftAxis, leftRemarks }],
  antiMyopiaStrategy (string), antiMyopiaComments (string),
  familyHistory: { myopicParentsCount, myopicParentsType, myopicParentsNotes, myopicSiblingsCount, myopicSiblingsType, myopicSiblingsNotes },
  lifestyle: { outdoorWeekdaysValue, outdoorWeekdaysUnit, outdoorWeekdaysNotes, outdoorWeekendsValue, outdoorWeekendsUnit, outdoorWeekendsNotes, nearWorkWeekdaysValue, nearWorkdaysUnit, nearWorkdaysNotes, nearWorkWeekendsValue, nearWorkWeekendsUnit, nearWorkWeekendsNotes, viewingDistanceType, viewingDistanceCm, hobbyOfReading, sleepQuality, readsWritesBeforeBed, usesSmartphoneBeforeSleep, bedLightOnWhileSleeping },
  axialLengthEntries: [{ id, rightEye, leftEye, date, comments }],
  relativePeripheralRefraction: { temporalRight, temporalLeft, nasalRight, nasalLeft },
  others: { leadLagType, leadLagValue, leadLagUnit, leadLagNotes, phoriaDistanceType, phoriaDistanceNotes, phoriaNearType, phoriaNearNotes, miscellaneous }`,

  RGP_LENS: `RGP_LENS:
  insertedTrialsOd/Os: [{ id, baseCurveMm, sph, cyl, axis, diameterMm, remarks, result }],
  fittingAssessmentOd/Os: { mode ("dynamic"|"static"), position, stability, centration, movementType, movementAmountMm, movementSpeed, movementDirection, opticZoneCoveringPupil },
  overRefractionOd/Os: { sph, cyl, axis },
  overAcceptanceOd/Os: { sph, cyl, axis, bcva, nearVision },
  sphericalEquivalenceOd/Os: { sph, bcva, nearVision },
  finalParametersOd/Os: { baseCurveMm, power, diaMm, ozMm, tint, pcr1, pcr2, bcva, addNearValue, addNearSelect, remarks, notes },
  careRegimenExplained (boolean), adviceToPatient (string)`,

  SCLERAL_LENS: `SCLERAL_LENS:
  averageWearingTimeHrs, wearingRemarks, ageOfContactLensYears, ageOfContactLensMonths, wakingWearingTimeHrs, usageOfSaline, dailyCleaner, historySleepingWithCl,
  parameterTrials: [{ id, od: { lensNumber, vault, dia, baseCurve, power, eccentricity, hapticInnerSurface, hapticOuterSurface, toricity, impression }, os: { lensNumber, vault, dia, baseCurve, power, eccentricity, hapticInnerSurface, hapticOuterSurface, toricity, impression } }],
  visionUnit, distanceVisionOd, distanceVisionOs, nearVisionOd, nearVisionOs,
  overAcceptanceOd/Os: { sph, cyl, axis, bcva, nearVision, addNear },
  fittingAssessmentOd/Os: { vault, haptic, mhc, edgeLift, impingement, lensMovement, conjunctivalCrowding, frontSurfaceDebris, debriCollection },
  corneaOdNotes, corneaOsNotes, impressionOfFitOd, impressionOfFitOs, finalAdjustmentOd, finalAdjustmentOs, remarksOd, remarksOs, preOrderTrainingSession, advice`,

  SOFT_CONTACT_LENS: `SOFT_CONTACT_LENS:
  insertedTrialsOd/Os: [{ id, baseCurveMm, sph, cyl, axis, diameterMm, remarks, result }],
  fittingAssessmentOd/Os: { coverage, centrationXMm, centrationYMm, displacement, movementAmountMm, lagType, lagMm, tightnessPercent, fluting, rotationDeg, rotationDirection, impression },
  overRefractionOd/Os: { sph, cyl, axis },
  overAcceptanceOd/Os: { sph, cyl, axis, bcva, nearVision },
  sphericalEquivalenceOd/Os: { sph, cyl, axis },
  finalParametersOd/Os: { baseCurveMm, sph, cyl, axis, diameterMm, bcva, addNearValue, addNearSelect, remarks, notes },
  careRegimenExplained (boolean), adviceToPatient (string)`,
};

/**
 * Builds the dynamic OPD workup schema prompt section.
 * - When `activeReason` is provided: injects ONLY that sheet's full nested field map
 *   plus a 1-line roster of the other available workup reasons.
 * - When `activeReason` is null/absent: injects only the compact 1-line roster.
 */
export function buildActiveWorkupPromptSection(
  activeReason?: OpdWorkupReason | null,
  availableReasons?: OpdWorkupReason[]
): string {
  const rosterSource =
    availableReasons && availableReasons.length > 0 ? availableReasons : [...OPD_WORKUP_REASONS];

  if (activeReason && WORKUP_SCHEMA_SPECS[activeReason]) {
    const otherReasons = rosterSource.filter((r) => r !== activeReason);
    const otherLine = otherReasons
      .map((r) => `${r} (${OPD_WORKUP_META[r].shortLabel})`)
      .join(", ");

    return [
      `ACTIVE OPD WORKUP SCHEMA (use ONLY these exact keys for patch_opd_workup):`,
      `* ${WORKUP_SCHEMA_SPECS[activeReason]}`,
      otherLine
        ? `OTHER WORKUP FORMS (if the speaker dictates findings for another form, call switch_or_add_opd_workup first): ${otherLine}.`
        : "",
    ]
      .filter(Boolean)
      .join("\n");
  }

  const compactRoster = rosterSource
    .map((r) => `${r} (${OPD_WORKUP_META[r].shortLabel})`)
    .join(", ");

  return `AVAILABLE OPD WORKUP FORMS (call switch_or_add_opd_workup to open a sheet before patching fields): ${compactRoster}.`;
}
