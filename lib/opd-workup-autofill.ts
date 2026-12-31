import type { Appointment, Patient } from "@/types/hms";
import type {
  AnyOpdWorkupData,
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

function hasText(val: unknown): val is string {
  return typeof val === "string" && val.trim().length > 0;
}

function normalizeDurationUnitForHistorySheet(unit?: string): "Days" | "Weeks" | "Months" | "Years" {
  switch ((unit || "").toLowerCase()) {
    case "weeks":
    case "week":
      return "Weeks";
    case "months":
    case "month":
      return "Months";
    case "years":
    case "year":
      return "Years";
    default:
      return "Days";
  }
}

function normalizeDurationUnitForGeneralOpd(unit?: string): "days" | "weeks" | "months" {
  switch ((unit || "").toLowerCase()) {
    case "weeks":
    case "week":
      return "weeks";
    case "months":
    case "month":
    case "years":
    case "year":
      return "months";
    default:
      return "days";
  }
}

const GENERAL_TO_HISTORY_DISEASE_MAP: Record<string, string> = {
  dm: "Diabetes Mellitus",
  "diabetes": "Diabetes Mellitus",
  "diabetes mellitus": "Diabetes Mellitus",
  htn: "Hypertension",
  hypertension: "Hypertension",
  thyroid: "Thyroid Disorder",
  "thyroid disorder": "Thyroid Disorder",
  asthma: "Asthma",
  cardiac: "Cardiac Disease",
  "cardiac disease": "Cardiac Disease",
};

const HISTORY_TO_GENERAL_CHECKBOX_MAP: Record<string, string> = {
  "diabetes mellitus": "DM",
  hypertension: "HTN",
  "thyroid disorder": "Thyroid",
  asthma: "Asthma",
  "cardiac disease": "Cardiac",
};

function formatHistorySheetComplaints(cs?: CaseSheetData): string {
  if (!cs) return "";
  const lines = (cs.chiefComplaints || [])
    .filter((c) => hasText(c.complaint))
    .map((c) => {
      const eye = hasText(c.eye) ? ` (${c.eye.trim()})` : "";
      const dur = hasText(c.durationValue)
        ? ` - ${c.durationValue.trim()} ${c.durationUnit || "Days"}`
        : "";
      return `${c.complaint.trim()}${eye}${dur}`;
    });
  if (hasText(cs.chiefComplaintsNotes)) {
    lines.push(cs.chiefComplaintsNotes.trim());
  }
  return lines.join(", ");
}

function formatGeneralOpdHistorySummary(gen?: GeneralOpdData): {
  complaints: string;
  historyNotes: string;
} {
  if (!gen) return { complaints: "", historyNotes: "" };
  const complaints = hasText(gen.chiefComplaint)
    ? [
        gen.chiefComplaint.trim(),
        hasText(gen.durationValue)
          ? `(${gen.durationValue.trim()} ${gen.durationUnit || "days"})`
          : "",
      ]
        .filter(Boolean)
        .join(" ")
    : "";

  const historyParts: string[] = [];
  for (const item of gen.historyChecklist || []) {
    const details = gen.historyDetails?.[item];
    if (details && details.length > 0) {
      historyParts.push(`${item}: ${details.join(", ")}`);
    } else if (item !== "Others") {
      historyParts.push(item);
    }
  }
  if (hasText(gen.historyOthers)) {
    historyParts.push(`Others: ${gen.historyOthers.trim()}`);
  }
  return {
    complaints,
    historyNotes: historyParts.join("; "),
  };
}

/**
 * Non-destructively auto-pastes shared clinical values from General OPD and History Sheet
 * into a target workup form without overwriting already-entered values on the target form.
 */
export function prefillWorkupFromSources(
  targetReason: OpdWorkupReason,
  targetData: AnyOpdWorkupData,
  allWorkups: Partial<Record<OpdWorkupReason, AnyOpdWorkupData>>
): { nextData: AnyOpdWorkupData; changed: boolean } {
  const gen = allWorkups.GENERAL_OPD as GeneralOpdData | undefined;
  const hist = allWorkups.CASE_SHEET as CaseSheetData | undefined;

  let changed = false;

  const setIfEmpty = <T extends Record<string, unknown>, K extends keyof T>(
    obj: T,
    key: K,
    candidate: unknown
  ) => {
    if (!hasText(obj[key]) && hasText(candidate)) {
      obj[key] = candidate.trim() as T[K];
      changed = true;
    }
  };

  if (targetReason === "CASE_SHEET" && gen) {
    const next: CaseSheetData = structuredClone(targetData as CaseSheetData);

    // 1. Chief Complaints (keep as a single combined complaint row; do not split on commas)
    const hasExistingCc = next.chiefComplaints.some((r) => hasText(r.complaint));
    if (!hasExistingCc && hasText(gen.chiefComplaint)) {
      const unit = normalizeDurationUnitForHistorySheet(gen.durationUnit);
      next.chiefComplaints = [
        {
          id: next.chiefComplaints[0]?.id || "cc-1",
          complaint: gen.chiefComplaint.trim(),
          eye: next.chiefComplaints[0]?.eye || "",
          durationValue: (gen.durationValue || "").trim(),
          durationUnit: unit,
        },
      ];
      changed = true;
    }

    // 2. Medical History -> Past Illnesses, Surgeries, Allergies, Notes
    const checklist = gen.historyChecklist || [];
    const details = gen.historyDetails || {};
    const mappedPast: Array<{ id: string; disease: string; durationValue: string; durationUnit: string }> = [];
    const extraPastNotes: string[] = [];

    for (const item of checklist) {
      const lower = item.trim().toLowerCase();
      if (lower === "surgery") {
        const hasExistingSx = next.surgeries.some((s) => hasText(s.procedure));
        const sxEntries = details[item] || [];
        if (!hasExistingSx && sxEntries.length > 0) {
          next.surgeries = sxEntries.map((proc, idx) => ({
            id: `sx-${idx + 1}`,
            procedure: proc.trim(),
            eye: "",
            date: "",
            remarks: "",
          }));
          changed = true;
        } else if (!hasText(next.surgeriesNotes) && sxEntries.length === 0) {
          next.surgeriesNotes = "Prior ocular/medical surgery noted in General OPD";
          changed = true;
        }
        continue;
      }

      if (lower === "allergy") {
        const allergyText = (details[item] || []).join(", ") || "Allergy reported";
        setIfEmpty(next, "allergies", allergyText);
        continue;
      }

      if (lower === "family h/o") {
        const fhText = (details[item] || []).join(", ") || "Family history noted";
        setIfEmpty(next, "familyHistoryNotes", fhText);
        continue;
      }

      if (lower === "others") continue;

      const canonicalDisease = GENERAL_TO_HISTORY_DISEASE_MAP[lower];
      if (canonicalDisease) {
        mappedPast.push({
          id: `pi-${mappedPast.length + 1}`,
          disease: canonicalDisease,
          durationValue: "",
          durationUnit: "Years",
        });
        if (details[item]?.length) {
          extraPastNotes.push(`${item}: ${details[item].join(", ")}`);
        }
      } else {
        extraPastNotes.push(
          details[item]?.length ? `${item}: ${details[item].join(", ")}` : item
        );
      }
    }

    if (hasText(gen.historyOthers)) {
      extraPastNotes.push(gen.historyOthers.trim());
    }
    if (details.Others?.length) {
      extraPastNotes.push(...details.Others);
    }

    const hasExistingPi = next.pastIllnesses.some((p) => hasText(p.disease));
    if (!hasExistingPi && mappedPast.length > 0) {
      next.pastIllnesses = mappedPast;
      changed = true;
    }

    if (extraPastNotes.length > 0) {
      setIfEmpty(next, "historyPastIllnessNotes", extraPastNotes.join("; "));
    }

    if (hasText(gen.ocularExamination)) {
      setIfEmpty(next, "generalExamination", gen.ocularExamination);
    }

    return { nextData: next, changed };
  }

  if (targetReason === "GENERAL_OPD" && hist) {
    const next: GeneralOpdData = structuredClone(targetData as GeneralOpdData);

    // 1. Chief Complaints
    if (!hasText(next.chiefComplaint)) {
      const firstRow = hist.chiefComplaints.find((r) => hasText(r.complaint));
      const formatted = formatHistorySheetComplaints(hist);
      if (formatted) {
        next.chiefComplaint = formatted;
        if (firstRow && !hasText(next.durationValue) && hasText(firstRow.durationValue)) {
          next.durationValue = firstRow.durationValue.trim();
          next.durationUnit = normalizeDurationUnitForGeneralOpd(firstRow.durationUnit);
        }
        changed = true;
      }
    }

    // 2. Past Illnesses / Surgeries / Allergies -> History Checklist & Details
    const checklistSet = new Set(next.historyChecklist || []);
    const customSet = new Set(next.customHistoryItems || []);
    const nextDetails: Record<string, string[]> = { ...(next.historyDetails || {}) };

    for (const row of hist.pastIllnesses || []) {
      if (!hasText(row.disease)) continue;
      const mapped = HISTORY_TO_GENERAL_CHECKBOX_MAP[row.disease.trim().toLowerCase()];
      const key = mapped || row.disease.trim();
      if (!mapped && key !== "Other") {
        customSet.add(key);
      }
      if (key !== "Other" && !checklistSet.has(key)) {
        checklistSet.add(key);
        changed = true;
      }
      if (hasText(row.durationValue)) {
        const durLabel = `${row.durationValue.trim()} ${row.durationUnit || "Years"}`;
        const existing = nextDetails[key] || [];
        if (!existing.includes(durLabel)) {
          nextDetails[key] = [...existing, durLabel];
          changed = true;
        }
      }
    }

    const sxRows = (hist.surgeries || []).filter((s) => hasText(s.procedure));
    if (sxRows.length > 0) {
      if (!checklistSet.has("Surgery")) {
        checklistSet.add("Surgery");
        changed = true;
      }
      const existingSx = nextDetails.Surgery || [];
      for (const sx of sxRows) {
        const desc = [sx.eye ? `${sx.eye}:` : "", sx.procedure.trim(), sx.date ? `(${sx.date})` : ""]
          .filter(Boolean)
          .join(" ");
        if (desc && !existingSx.includes(desc)) {
          existingSx.push(desc);
          changed = true;
        }
      }
      if (existingSx.length > 0) nextDetails.Surgery = existingSx;
    }

    if (hasText(hist.allergies) && !/no known/i.test(hist.allergies)) {
      if (!checklistSet.has("Allergy")) {
        checklistSet.add("Allergy");
        customSet.add("Allergy");
        changed = true;
      }
      const existingAllergy = nextDetails.Allergy || [];
      if (!existingAllergy.includes(hist.allergies.trim())) {
        nextDetails.Allergy = [...existingAllergy, hist.allergies.trim()];
        changed = true;
      }
    }

    if (hasText(hist.historyPastIllnessNotes) && !hasText(next.historyOthers)) {
      next.historyOthers = hist.historyPastIllnessNotes.trim();
      if (!checklistSet.has("Others")) checklistSet.add("Others");
      changed = true;
    }

    next.historyChecklist = Array.from(checklistSet);
    next.customHistoryItems = Array.from(customSet);
    next.historyDetails = nextDetails;

    if (hasText(hist.generalExamination)) {
      setIfEmpty(next, "ocularExamination", hist.generalExamination);
    }

    return { nextData: next, changed };
  }

  if (targetReason === "REFRACTION" && gen) {
    const next: RefractionData = structuredClone(targetData as RefractionData);

    // Unaided Vision
    setIfEmpty(next.vaRe, "unaidedDist", gen.unaided?.odDistance);
    setIfEmpty(next.vaRe, "pinhole", gen.unaided?.odPh);
    setIfEmpty(next.vaRe, "unaidedNear", gen.unaided?.odNear);
    setIfEmpty(next.vaLe, "unaidedDist", gen.unaided?.osDistance);
    setIfEmpty(next.vaLe, "pinhole", gen.unaided?.osPh);
    setIfEmpty(next.vaLe, "unaidedNear", gen.unaided?.osNear);

    // Aided VA + Stereopsis
    setIfEmpty(next.vaRe, "aidedGlassesDist", gen.aidedPgp?.odVa);
    setIfEmpty(next.vaLe, "aidedGlassesDist", gen.aidedPgp?.osVa);
    setIfEmpty(next.vaRe, "stereopsis", gen.aidedPgp?.stereoacuity);
    setIfEmpty(next.vaLe, "stereopsis", gen.aidedPgp?.stereoacuity);

    // PGP (Previous Glass Prescription)
    if (next.pgpEntries.length > 0) {
      const pgp0 = next.pgpEntries[0];
      setIfEmpty(pgp0, "reSph", gen.aidedPgp?.odSph);
      setIfEmpty(pgp0, "reCyl", gen.aidedPgp?.odCyl);
      setIfEmpty(pgp0, "reAxis", gen.aidedPgp?.odAxis);
      setIfEmpty(pgp0, "reAdd", gen.aidedPgp?.addPower);
      setIfEmpty(pgp0, "leSph", gen.aidedPgp?.osSph);
      setIfEmpty(pgp0, "leCyl", gen.aidedPgp?.osCyl);
      setIfEmpty(pgp0, "leAxis", gen.aidedPgp?.osAxis);
      setIfEmpty(pgp0, "leAdd", gen.aidedPgp?.addPower);
    }

    // Prescribed Optical Rx -> Glasses Prescribed
    setIfEmpty(next.gpRe, "sph", gen.prescription?.odSph);
    setIfEmpty(next.gpRe, "cyl", gen.prescription?.odCyl);
    setIfEmpty(next.gpRe, "axis", gen.prescription?.odAxis);
    setIfEmpty(next.gpRe, "bcva", gen.prescription?.odBcva);
    if ((!hasText(next.gpRe.addVal) || next.gpRe.addVal === "0.00") && hasText(gen.prescription?.addPower)) {
      next.gpRe.addVal = gen.prescription.addPower.trim();
      changed = true;
    }
    setIfEmpty(next.gpRe, "addNv", gen.prescription?.addBcva);

    setIfEmpty(next.gpLe, "sph", gen.prescription?.osSph);
    setIfEmpty(next.gpLe, "cyl", gen.prescription?.osCyl);
    setIfEmpty(next.gpLe, "axis", gen.prescription?.osAxis);
    setIfEmpty(next.gpLe, "bcva", gen.prescription?.osBcva);
    if ((!hasText(next.gpLe.addVal) || next.gpLe.addVal === "0.00") && hasText(gen.prescription?.addPower)) {
      next.gpLe.addVal = gen.prescription.addPower.trim();
      changed = true;
    }
    setIfEmpty(next.gpLe, "addNv", gen.prescription?.addBcva);

    setIfEmpty(next, "dispensingRemarks", gen.remarks);
    setIfEmpty(next, "refractionDiagnosis", gen.diagnosisSummary);

    return { nextData: next, changed };
  }

  if (targetReason === "ORTHOPTICS_BV") {
    const next: OrthopticsBvData = structuredClone(targetData as OrthopticsBvData);
    const complaints =
      formatGeneralOpdHistorySummary(gen).complaints || formatHistorySheetComplaints(hist);
    setIfEmpty(next, "chiefComplaints", complaints);

    if (gen) {
      setIfEmpty(next.distanceBcva, "right", gen.prescription?.odBcva || gen.aidedPgp?.odVa);
      setIfEmpty(next.distanceBcva, "left", gen.prescription?.osBcva || gen.aidedPgp?.osVa);
      setIfEmpty(next.nearBcva, "right", gen.prescription?.addBcva || gen.aidedPgp?.addVa);
      setIfEmpty(next.nearBcva, "left", gen.prescription?.addBcva || gen.aidedPgp?.addVa);
      setIfEmpty(next, "otherComments", gen.remarks || gen.advice);
    }
    return { nextData: next, changed };
  }

  if (targetReason === "MYOPIA_CASE_SHEET") {
    const next: MyopiaCaseSheetData = structuredClone(targetData as MyopiaCaseSheetData);
    if (gen) {
      const rx = gen.prescription;
      const pgp = gen.aidedPgp;
      setIfEmpty(next.currentSpectaclePower.rightEye, "sph", pgp?.odSph || rx?.odSph);
      setIfEmpty(next.currentSpectaclePower.rightEye, "cyl", pgp?.odCyl || rx?.odCyl);
      setIfEmpty(next.currentSpectaclePower.rightEye, "axis", pgp?.odAxis || rx?.odAxis);
      setIfEmpty(next.currentSpectaclePower.rightEye, "bcva", pgp?.odVa || rx?.odBcva);
      setIfEmpty(next.currentSpectaclePower.rightEye, "addNear", pgp?.addPower || rx?.addPower);

      setIfEmpty(next.currentSpectaclePower.leftEye, "sph", pgp?.osSph || rx?.osSph);
      setIfEmpty(next.currentSpectaclePower.leftEye, "cyl", pgp?.osCyl || rx?.osCyl);
      setIfEmpty(next.currentSpectaclePower.leftEye, "axis", pgp?.osAxis || rx?.osAxis);
      setIfEmpty(next.currentSpectaclePower.leftEye, "bcva", pgp?.osVa || rx?.osBcva);
      setIfEmpty(next.currentSpectaclePower.leftEye, "addNear", pgp?.addPower || rx?.addPower);
    }

    const combinedNotes = [
      formatGeneralOpdHistorySummary(gen).complaints,
      formatHistorySheetComplaints(hist),
      hist?.historyPresentIllness,
      gen?.remarks,
    ]
      .filter(hasText)
      .join(" | ");
    setIfEmpty(next, "notes", combinedNotes);

    if (hist) {
      const fhNotes = [
        ...(hist.familyHistoryRows || [])
          .filter((r) => hasText(r.relation) || hasText(r.disease))
          .map((r) => `${r.relation || "Family"}: ${r.disease || ""}`.trim()),
        hist.familyHistoryNotes,
      ]
        .filter(hasText)
        .join("; ");
      setIfEmpty(next.familyHistory, "myopicParentsNotes", fhNotes);
    }
    return { nextData: next, changed };
  }

  if (targetReason === "SCLERAL_LENS" && gen) {
    const next: ScleralLensData = structuredClone(targetData as ScleralLensData);
    setIfEmpty(next, "distanceVisionOd", gen.unaided?.odDistance || gen.aidedPgp?.odVa);
    setIfEmpty(next, "distanceVisionOs", gen.unaided?.osDistance || gen.aidedPgp?.osVa);
    setIfEmpty(next, "nearVisionOd", gen.unaided?.odNear || gen.aidedPgp?.addVa);
    setIfEmpty(next, "nearVisionOs", gen.unaided?.osNear || gen.aidedPgp?.addVa);
    setIfEmpty(next, "advice", gen.advice);
    return { nextData: next, changed };
  }

  if (targetReason === "RGP_LENS" && gen) {
    const next: RgpLensData = structuredClone(targetData as RgpLensData);
    setIfEmpty(next, "adviceToPatient", gen.advice);
    return { nextData: next, changed };
  }

  if (targetReason === "SOFT_CONTACT_LENS" && gen) {
    const next: SoftContactLensData = structuredClone(targetData as SoftContactLensData);
    setIfEmpty(next, "adviceToPatient", gen.advice);
    return { nextData: next, changed };
  }

  return { nextData: targetData, changed: false };
}

/**
 * Non-destructively prefills OPD workup forms with appointment & patient registration details
 * (chief complaints, address, referral doctor, allergies, chronic conditions, and pre-visit notes).
 */
export function prefillWorkupFromAppointmentAndPatient(
  targetReason: OpdWorkupReason,
  targetData: AnyOpdWorkupData,
  appointment?: Appointment | null,
  patient?: Patient | null
): { nextData: AnyOpdWorkupData; changed: boolean } {
  if (!appointment && !patient) {
    return { nextData: targetData, changed: false };
  }

  let changed = false;

  const setIfEmpty = <T extends Record<string, unknown>, K extends keyof T>(
    obj: T,
    key: K,
    candidate: unknown
  ) => {
    if (!hasText(obj[key]) && hasText(candidate)) {
      obj[key] = candidate.trim() as T[K];
      changed = true;
    }
  };

  const complaints = appointment?.chiefComplaints?.trim() || "";
  const consultNotes = appointment?.consultationNotes?.trim() || "";
  const diagSummary = appointment?.diagnosisSummary?.trim() || "";
  const treatmentPlan = appointment?.treatmentPlan?.trim() || "";
  const followUpDate = appointment?.recommendedFollowUpDate?.trim() || "";
  const referredBy =
    patient?.referringDoctorName?.trim() ||
    (patient?.referralSource === "DOCTOR_REFERRAL" ? "Doctor Referral" : "");
  const formattedAddress = [
    patient?.address?.trim(),
    patient?.city?.trim(),
  ]
    .filter(Boolean)
    .join(", ");
  const permAddress = patient?.permanentAddress?.trim();
  const fullPlace =
    permAddress && permAddress !== patient?.address?.trim() && formattedAddress
      ? `${formattedAddress} (Perm: ${permAddress})`
      : formattedAddress || permAddress || "";

  const allergiesList = Array.isArray(patient?.allergies)
    ? patient.allergies.map((a) => String(a).trim()).filter(Boolean)
    : [];
  const chronicList = Array.isArray(patient?.chronicConditions)
    ? patient.chronicConditions.map((c) => String(c).trim()).filter(Boolean)
    : [];

  if (targetReason === "GENERAL_OPD") {
    const next: GeneralOpdData = structuredClone(targetData as GeneralOpdData);
    setIfEmpty(next, "referredBy", referredBy);
    setIfEmpty(next, "place", fullPlace);
    setIfEmpty(next, "chiefComplaint", complaints);
    setIfEmpty(next, "ocularExamination", consultNotes);
    setIfEmpty(next, "diagnosisSummary", diagSummary);
    setIfEmpty(next, "advice", treatmentPlan);
    setIfEmpty(next, "followUpDate", followUpDate);

    if (chronicList.length > 0 || allergiesList.length > 0) {
      const checklistSet = new Set(next.historyChecklist || []);
      const customSet = new Set(next.customHistoryItems || []);
      const nextDetails: Record<string, string[]> = { ...(next.historyDetails || {}) };

      for (const cond of chronicList) {
        const mapped = HISTORY_TO_GENERAL_CHECKBOX_MAP[cond.toLowerCase()];
        const key = mapped || cond;
        if (!mapped) customSet.add(key);
        if (!checklistSet.has(key)) {
          checklistSet.add(key);
          changed = true;
        }
      }
      if (allergiesList.length > 0) {
        if (!checklistSet.has("Allergy")) {
          checklistSet.add("Allergy");
          customSet.add("Allergy");
          changed = true;
        }
        const existingAllergy = nextDetails.Allergy || [];
        for (const al of allergiesList) {
          if (!existingAllergy.includes(al)) {
            existingAllergy.push(al);
            changed = true;
          }
        }
        if (existingAllergy.length > 0) nextDetails.Allergy = existingAllergy;
      }

      next.historyChecklist = Array.from(checklistSet);
      next.customHistoryItems = Array.from(customSet);
      next.historyDetails = nextDetails;
    }

    if (hasText(patient?.specialRequirements)) {
      setIfEmpty(next, "remarks", patient.specialRequirements);
    }

    return { nextData: next, changed };
  }

  if (targetReason === "CASE_SHEET") {
    const next: CaseSheetData = structuredClone(targetData as CaseSheetData);
    const hasExistingCc = next.chiefComplaints.some((r) => hasText(r.complaint));
    if (!hasExistingCc && complaints) {
      next.chiefComplaints = [
        {
          id: next.chiefComplaints[0]?.id || "cc-1",
          complaint: complaints,
          eye: next.chiefComplaints[0]?.eye || "",
          durationValue: next.chiefComplaints[0]?.durationValue || "",
          durationUnit: next.chiefComplaints[0]?.durationUnit || "Days",
        },
      ];
      changed = true;
    }
    setIfEmpty(next, "historyPresentIllness", consultNotes);
    if (allergiesList.length > 0) {
      setIfEmpty(next, "allergies", allergiesList.join(", "));
    }
    if (chronicList.length > 0) {
      const hasExistingPi = next.pastIllnesses.some((p) => hasText(p.disease));
      if (!hasExistingPi) {
        next.pastIllnesses = chronicList.map((cond, idx) => ({
          id: `pi-pat-${idx + 1}`,
          disease: GENERAL_TO_HISTORY_DISEASE_MAP[cond.toLowerCase()] || cond,
          durationValue: "",
          durationUnit: "Years" as const,
        }));
        changed = true;
      }
    }
    if (hasText(patient?.specialRequirements)) {
      setIfEmpty(next, "personalHistory", patient.specialRequirements);
    }
    return { nextData: next, changed };
  }

  if (targetReason === "REFRACTION") {
    const next: RefractionData = structuredClone(targetData as RefractionData);
    setIfEmpty(next, "refractionDiagnosis", diagSummary);
    setIfEmpty(next, "dispensingRemarks", consultNotes || treatmentPlan);
    return { nextData: next, changed };
  }

  if (targetReason === "ORTHOPTICS_BV") {
    const next: OrthopticsBvData = structuredClone(targetData as OrthopticsBvData);
    setIfEmpty(next, "chiefComplaints", complaints);
    setIfEmpty(next, "otherComments", consultNotes || treatmentPlan);
    return { nextData: next, changed };
  }

  if (targetReason === "MYOPIA_CASE_SHEET") {
    const next: MyopiaCaseSheetData = structuredClone(targetData as MyopiaCaseSheetData);
    const noteParts = [complaints, consultNotes, diagSummary].filter(Boolean);
    setIfEmpty(next, "notes", noteParts.join(" | "));
    return { nextData: next, changed };
  }

  if (targetReason === "SCLERAL_LENS") {
    const next: ScleralLensData = structuredClone(targetData as ScleralLensData);
    setIfEmpty(next, "advice", treatmentPlan);
    return { nextData: next, changed };
  }

  if (targetReason === "RGP_LENS") {
    const next: RgpLensData = structuredClone(targetData as RgpLensData);
    setIfEmpty(next, "adviceToPatient", treatmentPlan);
    return { nextData: next, changed };
  }

  if (targetReason === "SOFT_CONTACT_LENS") {
    const next: SoftContactLensData = structuredClone(targetData as SoftContactLensData);
    setIfEmpty(next, "adviceToPatient", treatmentPlan);
    return { nextData: next, changed };
  }

  return { nextData: targetData, changed: false };
}
