import test from "node:test";
import assert from "node:assert/strict";
import { createEmptyWorkupData, type GeneralOpdData, type MyopiaCaseSheetData } from "@/lib/validations/opd-workup";
import {
  buildWorkupScopeKey,
  mergeServerAndCachedWorkups,
  type CachedWorkupSession,
  type ServerOpdConsultationRecord,
} from "@/utils/opd-workup-cache";

test("OPD multi-page workup cache & merge helper", async (t) => {
  await t.test("builds isolated per-clinic and per-appointment scope keys", () => {
    const keyA = buildWorkupScopeKey("clinic-1", "apt-1");
    const keyB = buildWorkupScopeKey("clinic-1", "apt-2");
    const keyC = buildWorkupScopeKey("clinic-2", "apt-1");

    assert.equal(keyA, "clinic-1:apt-1");
    assert.notEqual(keyA, keyB);
    assert.notEqual(keyA, keyC);
  });

  await t.test("merges DB-saved pages and preserves unsaved multi-page edits across switches", () => {
    const dbGeneral = createEmptyWorkupData("GENERAL_OPD") as GeneralOpdData;
    dbGeneral.chiefComplaint = "Saved DB complaint";

    const serverConsultations: ServerOpdConsultationRecord[] = [
      {
        id: "cons-1",
        workupReason: "GENERAL_OPD",
        status: "DRAFT",
        workupDataJson: dbGeneral as unknown as Record<string, unknown>,
      },
    ];

    const unsavedMyopia = createEmptyWorkupData("MYOPIA_CASE_SHEET") as MyopiaCaseSheetData;
    unsavedMyopia.ageOfApparentOnsetYears = "11";
    unsavedMyopia.antiMyopiaStrategy = "Low-Dose Atropine";

    const cached: CachedWorkupSession = {
      addedPages: ["GENERAL_OPD", "MYOPIA_CASE_SHEET"],
      selectedReason: "MYOPIA_CASE_SHEET",
      workupsByReason: {
        MYOPIA_CASE_SHEET: unsavedMyopia,
      },
      dirtyReasons: ["MYOPIA_CASE_SHEET"],
      updatedAt: new Date().toISOString(),
    };

    const merged = mergeServerAndCachedWorkups({
      serverConsultations,
      inferredReason: "GENERAL_OPD",
      cached,
    });

    assert.deepEqual(merged.addedPages, ["GENERAL_OPD", "MYOPIA_CASE_SHEET"]);
    assert.equal(merged.selectedReason, "MYOPIA_CASE_SHEET");
    assert.deepEqual(merged.savedReasons, ["GENERAL_OPD"]);
    assert.deepEqual(merged.dirtyReasons, ["MYOPIA_CASE_SHEET"]);
    assert.equal(
      (merged.workupsByReason.GENERAL_OPD as GeneralOpdData).chiefComplaint,
      "Saved DB complaint"
    );
    assert.equal(
      (merged.workupsByReason.MYOPIA_CASE_SHEET as MyopiaCaseSheetData).ageOfApparentOnsetYears,
      "11"
    );
  });

  await t.test("does not overwrite finalized DB workups with stale cached dirty edits", () => {
    const dbGeneral = createEmptyWorkupData("GENERAL_OPD") as GeneralOpdData;
    dbGeneral.diagnosisSummary = "Finalized Myopia";

    const staleLocal = createEmptyWorkupData("GENERAL_OPD") as GeneralOpdData;
    staleLocal.diagnosisSummary = "Stale Local Edit";

    const merged = mergeServerAndCachedWorkups({
      serverConsultations: [
        {
          id: "cons-fin",
          workupReason: "GENERAL_OPD",
          status: "FINALIZED",
          workupDataJson: dbGeneral as unknown as Record<string, unknown>,
        },
      ],
      inferredReason: "GENERAL_OPD",
      cached: {
        addedPages: ["GENERAL_OPD"],
        selectedReason: "GENERAL_OPD",
        workupsByReason: { GENERAL_OPD: staleLocal },
        dirtyReasons: ["GENERAL_OPD"],
        updatedAt: new Date().toISOString(),
      },
    });

    assert.equal(merged.statusByReason.GENERAL_OPD, "FINALIZED");
    assert.deepEqual(merged.dirtyReasons, []);
    assert.equal(
      (merged.workupsByReason.GENERAL_OPD as GeneralOpdData).diagnosisSummary,
      "Finalized Myopia"
    );
  });
});
