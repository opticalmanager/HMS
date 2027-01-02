import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildStructuredWorkupSections,
  formatWorkupKey,
  formatWorkupValue,
  WORKUP_INTERNAL_KEYS,
} from "../lib/opd-workup-format";

describe("OPD workup formatting helpers", () => {
  describe("formatWorkupKey", () => {
    it("maps clinical abbreviations to readable labels", () => {
      assert.equal(formatWorkupKey("distanceBcva"), "Distance BCVA");
      assert.equal(formatWorkupKey("npa"), "NPA");
      assert.equal(formatWorkupKey("npc"), "NPC");
      assert.equal(formatWorkupKey("vts"), "VTS");
      assert.equal(formatWorkupKey("nra"), "NRA");
      assert.equal(formatWorkupKey("pra"), "PRA");
      assert.equal(formatWorkupKey("odCm"), "OD (cm)");
      assert.equal(formatWorkupKey("pcr1"), "PCR1");
      assert.equal(formatWorkupKey("rgp"), "RGP");
    });

    it("falls back to camelCase title-casing for unknown keys", () => {
      assert.equal(formatWorkupKey("someUnknownField"), "Some Unknown Field");
      assert.equal(formatWorkupKey("snake_case_key"), "Snake Case Key");
    });

    it("returns an empty label for internal keys", () => {
      assert.equal(formatWorkupKey("id"), "");
      assert.equal(formatWorkupKey("internalDictationTranscript"), "");
    });
  });

  describe("formatWorkupValue", () => {
    it("renders empty values as an em dash", () => {
      assert.equal(formatWorkupValue(null), "—");
      assert.equal(formatWorkupValue(undefined), "—");
      assert.equal(formatWorkupValue(""), "—");
      assert.equal(formatWorkupValue("   "), "—");
      assert.equal(formatWorkupValue({}), "—");
      assert.equal(formatWorkupValue({ id: "row-1", notes: "" }), "—");
    });

    it("renders booleans and primitives", () => {
      assert.equal(formatWorkupValue(true), "Yes");
      assert.equal(formatWorkupValue(false), "No");
      assert.equal(formatWorkupValue("6/6"), "6/6");
      assert.equal(formatWorkupValue(42), "42");
    });

    it("renders nested objects with clinical labels", () => {
      assert.equal(
        formatWorkupValue({ right: "6/6", left: "6/9", both: "6/6" }),
        "Right: 6/6 | Left: 6/9 | Both: 6/6"
      );
      assert.equal(
        formatWorkupValue({ method: "Push-up", odCm: "8", osCm: "9", ouCm: "10" }),
        "Method: Push-up | OD (cm): 8 | OS (cm): 9 | OU (cm): 10"
      );
    });

    it("renders arrays of primitives as comma-separated values", () => {
      assert.equal(formatWorkupValue(["A", "B", "C"]), "A, B, C");
    });

    it("renders arrays of objects as numbered rows without [object Object]", () => {
      const value = formatWorkupValue([
        {
          id: "ret-1",
          rightEye: { sph: "-1.00", cyl: "-0.50", axis: "180" },
          leftEye: { sph: "PL", cyl: "", axis: "" },
        },
      ]);
      assert.equal(
        value,
        "Row 1: Right Eye: SPH: -1.00 | CYL: -0.50 | Axis: 180 | Left Eye: SPH: PL"
      );
      assert.ok(!value.includes("[object Object]"));
    });

    it("renders deeply nested objects and arrays", () => {
      const value = formatWorkupValue({
        date: "2026-01-01",
        rightEye: { sph: "-2.00", cyl: "", axis: "" },
        leftEye: { sph: "-1.50", cyl: "-0.25", axis: "90" },
      });
      assert.equal(
        value,
        "Date: 2026-01-01 | Right Eye: SPH: -2.00 | Left Eye: SPH: -1.50 | CYL: -0.25 | Axis: 90"
      );
    });
  });

  describe("all six OPD workup reasons", () => {
    const samples: Array<{
      reason: string;
      data: Record<string, unknown>;
      expected: string[];
    }> = [
      {
        reason: "ORTHOPTICS_BV",
        data: {
          chiefComplaints: "Eye strain",
          distanceBcva: { right: "6/6", left: "6/6", both: "6/6" },
          retinoscopyEntries: [
            {
              id: "ret-1",
              rightEye: { sph: "+0.50", cyl: "", axis: "" },
              leftEye: { sph: "PL", cyl: "", axis: "" },
            },
          ],
          npa: { method: "Push-up", odCm: "8", osCm: "8", ouCm: "9" },
          vts: { workingDistanceInches: "16", biBreak: "18", biRecovery: "12", boBreak: "20", boRecovery: "14", notes: "Improving" },
          nra: "+2.00",
          pra: "-2.50",
        },
        expected: [
          "Distance BCVA: Right: 6/6",
          "Retinoscopy Entries: Row 1: Right Eye: SPH: +0.50",
          "NPA: Method: Push-up",
          "VTS: Working Distance (inches): 16",
          "NRA: +2.00",
          "PRA: -2.50",
        ],
      },
      {
        reason: "MYOPIA_CASE_SHEET",
        data: {
          ageOfApparentOnsetYears: "8",
          currentSpectaclePower: {
            date: "2026-01-01",
            rightEye: { sph: "-2.00", cyl: "-0.50", axis: "180" },
            leftEye: { sph: "-1.75", cyl: "-0.25", axis: "90" },
          },
          historicalSpectaclePowers: [
            { id: "spec-1", date: "2025-01-01", rightSph: "-1.50", rightCyl: "", rightAxis: "", rightRemarks: "", leftSph: "-1.25", leftCyl: "", leftAxis: "", leftRemarks: "" },
          ],
          axialLengthEntries: [
            { id: "ax-1", rightEye: "24.10", leftEye: "23.90", date: "2026-01-01", comments: "Stable" },
          ],
          familyHistory: { myopicParentsCount: "1", myopicParentsType: "Mother", myopicParentsNotes: "", myopicSiblingsCount: "0", myopicSiblingsType: "", myopicSiblingsNotes: "" },
        },
        expected: [
          "Current Spectacle Power: Date: 2026-01-01",
          "Historical Spectacle Powers: Row 1: Date: 2025-01-01",
          "Axial Length Entries: Row 1: Right Eye: 24.10",
          "Family History: Myopic Parents Count: 1",
        ],
      },
      {
        reason: "RGP_LENS",
        data: {
          insertedTrialsOd: [
            { id: "rgp-od-1", baseCurveMm: "7.80", sph: "-3.00", cyl: "", axis: "", diameterMm: "9.20", remarks: "", result: "Good" },
          ],
          fittingAssessmentOd: { mode: "dynamic", position: "Centered", stability: "Stable", centration: "Good", movementType: "With blink", movementAmountMm: "1.0", movementSpeed: "Moderate", movementDirection: "Vertical", opticZoneCoveringPupil: "Yes" },
          finalParametersOd: { baseCurveMm: "7.80", power: "-3.00", diaMm: "9.20", ozMm: "8.00", tint: "Clear", pcr1: "0.50", pcr2: "0.75", bcva: "6/6", addNearValue: "", addNearSelect: "", remarks: "", notes: "" },
          careRegimenExplained: true,
        },
        expected: [
          "Inserted Trials (OD): Row 1: Base Curve (mm): 7.80",
          "Fitting Assessment (OD): Mode: dynamic",
          "Final Parameters (OD): Base Curve (mm): 7.80",
          "PCR1: 0.50",
          "Care Regimen Explained: Yes",
        ],
      },
      {
        reason: "SCLERAL_LENS",
        data: {
          averageWearingTimeHrs: "8",
          parameterTrials: [
            {
              id: "scl-1",
              od: { lensNumber: "1", vault: "Good", dia: "16.0", baseCurve: "7.50", power: "-2.00", eccentricity: "0.5", hapticInnerSurface: "Smooth", hapticOuterSurface: "Smooth", toricity: "None", impression: "Good" },
              os: { lensNumber: "2", vault: "Tight", dia: "16.0", baseCurve: "7.50", power: "-2.00", eccentricity: "0.5", hapticInnerSurface: "Smooth", hapticOuterSurface: "Smooth", toricity: "None", impression: "Fair" },
            },
          ],
          fittingAssessmentOd: { vault: "Good", haptic: "Good", mhc: "Good", edgeLift: "Good", impingement: "None", lensMovement: "Good", conjunctivalCrowding: "None", frontSurfaceDebris: "None", debriCollection: "None" },
          overAcceptanceOd: { sph: "-0.25", cyl: "", axis: "", bcva: "6/6", nearVision: "N6", addNear: "" },
        },
        expected: [
          "Parameter Trials: Row 1: OD: Lens Number: 1",
          "Fitting Assessment (OD): Vault: Good",
          "Over-Acceptance (OD): SPH: -0.25",
        ],
      },
      {
        reason: "SOFT_CONTACT_LENS",
        data: {
          insertedTrialsOd: [
            { id: "soft-od-1", baseCurveMm: "8.60", sph: "-2.00", cyl: "", axis: "", diameterMm: "14.20", remarks: "", result: "Good" },
          ],
          fittingAssessmentOd: { coverage: "Full", centrationXMm: "0.2", centrationYMm: "0.1", displacement: "None", movementAmountMm: "0.5", lagType: "Normal", lagMm: "0.5", tightnessPercent: "30", fluting: "None", rotationDeg: "5", rotationDirection: "Clockwise", impression: "Good" },
          finalParametersOd: { baseCurveMm: "8.60", sph: "-2.00", cyl: "", axis: "", diameterMm: "14.20", bcva: "6/6", addNearValue: "", addNearSelect: "", remarks: "", notes: "" },
          careRegimenExplained: false,
        },
        expected: [
          "Inserted Trials (OD): Row 1: Base Curve (mm): 8.60",
          "Fitting Assessment (OD): Coverage: Full",
          "Final Parameters (OD): Base Curve (mm): 8.60",
          "SPH: -2.00",
          "Care Regimen Explained: No",
        ],
      },
      {
        reason: "GENERAL_OPD",
        data: {
          chiefComplaint: "Blurred vision",
          durationValue: "2",
          durationUnit: "weeks",
          clinicalHistoryTags: ["Diabetes", "Hypertension"],
          ocularExamination: "Anterior segment clear",
          diagnosisSummary: "Refractive error",
          advice: "Use spectacles",
          followUpDate: "2026-02-01",
        },
        expected: [
          "Chief Complaint: Blurred vision",
          "Clinical History Tags: Diabetes, Hypertension",
          "Diagnosis Summary: Refractive error",
          "Follow-Up Date: 2026-02-01",
        ],
      },
    ];
    for (const sample of samples) {
      it(`renders ${sample.reason} without [object Object]`, () => {
        for (const [key, value] of Object.entries(sample.data)) {
          const rendered = formatWorkupValue(value);
          assert.ok(
            !rendered.includes("[object Object]"),
            `${sample.reason}.${key} rendered as [object Object]: ${rendered}`
          );
          assert.ok(rendered.length > 0, `${sample.reason}.${key} rendered empty`);
        }
        const combined = Object.entries(sample.data)
          .map(([key, value]) => `${formatWorkupKey(key)}: ${formatWorkupValue(value)}`)
          .join(" | ");
        for (const expected of sample.expected) {
          assert.ok(
            combined.includes(expected),
            `${sample.reason} expected "${expected}" in: ${combined}`
          );
        }
      });
    }
  });

  describe("WORKUP_INTERNAL_KEYS", () => {
    it("contains only internal metadata keys", () => {
      assert.ok(WORKUP_INTERNAL_KEYS.has("internalDictationTranscript"));
      assert.ok(WORKUP_INTERNAL_KEYS.has("source"));
      assert.ok(WORKUP_INTERNAL_KEYS.has("capturedAt"));
      assert.ok(!WORKUP_INTERNAL_KEYS.has("distanceBcva"));
    });
  });

  describe("buildStructuredWorkupSections", () => {
    it("builds structured tables and kv sections for GENERAL_OPD including H/O details", () => {
      const sections = buildStructuredWorkupSections("GENERAL_OPD", {
        chiefComplaint: "Blurred distance vision",
        durationValue: "3",
        durationUnit: "months",
        historyChecklist: ["DM", "Surgery"],
        historyDetails: { Surgery: ["LASIK 2022 (BE)"] },
        unaided: { odDistance: "6/18", odPh: "6/9", odNear: "N6", osDistance: "6/12", osPh: "6/6", osNear: "N6" },
        aidedPgp: { wfdt: "4 lights", coverTest: "Ortho", odSph: "-1.00", odVa: "6/6" },
        prescription: { odSph: "-1.25", odCyl: "+0.50", odAxis: "90", odBcva: "6/6", addPower: "+1.50", addBcva: "N6" },
        diagnosisSummary: "Compound myopic astigmatism",
        customRecordedExtra: "Extra note preserved",
      });
      const ids = sections.map((s) => s.id);
      assert.ok(ids.includes("chiefComplaint"));
      assert.ok(ids.includes("history"));
      assert.ok(ids.includes("unaided"));
      assert.ok(ids.includes("aidedPgp"));
      assert.ok(ids.includes("binocularScreen"));
      assert.ok(ids.includes("prescription"));
      assert.ok(ids.includes("clinicalPlan"));
      assert.ok(ids.includes("additionalFields"));

      const histSec = sections.find((s) => s.id === "history")!;
      assert.ok(histSec.items?.some((it) => it.label === "Surgery" && it.value.includes("LASIK 2022")));
      const rxSec = sections.find((s) => s.id === "prescription")!;
      assert.equal(rxSec.kind, "table");
      assert.ok(rxSec.rows?.some((r) => r[0] === "OD (Right)" && r[2] === "+0.50"));
    });

    it("builds structured sections for REFRACTION and CASE_SHEET", () => {
      const refSections = buildStructuredWorkupSections("REFRACTION", {
        vaUnit: "Meter",
        vaRe: { unaidedDist: "6/18" },
        vaLe: { unaidedDist: "6/12" },
        fsrRe: { sph: "-1.00", bcva: "6/6" },
        gpRe: { sph: "-1.00", bcva: "6/6", addVal: "0.00" },
        lensMaterial: "High Index 1.67",
      });
      assert.ok(refSections.some((s) => s.id === "visualAcuity" && s.kind === "table"));
      assert.ok(refSections.some((s) => s.id === "fsr" && s.kind === "table"));
      assert.ok(refSections.some((s) => s.id === "opticalSpecs" && s.items?.some((i) => i.value === "High Index 1.67")));

      const csSections = buildStructuredWorkupSections("CASE_SHEET", {
        chiefComplaints: [{ id: "1", complaint: "Watering", eye: "BE", durationValue: "5", durationUnit: "Days" }],
        heightCms: "170",
        weightKgs: "70",
        bmi: "24.22",
        surgeries: [{ id: "s1", procedure: "Cataract", eye: "RE", date: "2024-01-10", remarks: "Uneventful" }],
      });
      assert.ok(csSections.some((s) => s.id === "chiefComplaints" && s.kind === "table"));
      assert.ok(csSections.some((s) => s.id === "vitals" && s.items?.some((i) => i.label === "BMI" && i.value === "24.22")));
      assert.ok(csSections.some((s) => s.id === "surgeries" && s.kind === "table"));
    });
  });
});
