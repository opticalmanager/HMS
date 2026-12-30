import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { parseDoseFrequency } from "../utils/dose-parser";

describe("Clinical Dose Frequency Parser", () => {
  test("parses standard 1-0-1 5d frequency notation", () => {
    const res = parseDoseFrequency("1-0-1 5d");
    assert.equal(res.frequency, "1-0-1");
    assert.equal(res.morning, 1);
    assert.equal(res.afternoon, 0);
    assert.equal(res.night, 1);
    assert.equal(res.durationDays, 5);
    assert.equal(res.totalQuantity, 10);
    assert.equal(res.dailyDoses, 2);
  });

  test("parses 1-1-1 3d notation", () => {
    const res = parseDoseFrequency("1-1-1 3d");
    assert.equal(res.frequency, "1-1-1");
    assert.equal(res.morning, 1);
    assert.equal(res.afternoon, 1);
    assert.equal(res.night, 1);
    assert.equal(res.durationDays, 3);
    assert.equal(res.totalQuantity, 9);
  });

  test("parses natural clinical variations: 'for 5 days', 'x 5d', '1 - 0 - 1', and units", () => {
    const forDays = parseDoseFrequency("1-0-1 for 5 days");
    assert.equal(forDays.frequency, "1-0-1");
    assert.equal(forDays.durationDays, 5);
    assert.equal(forDays.totalQuantity, 10);

    const xDays = parseDoseFrequency("1-0-1 x 5d");
    assert.equal(xDays.frequency, "1-0-1");
    assert.equal(xDays.durationDays, 5);
    assert.equal(xDays.totalQuantity, 10);

    const spacedHyphens = parseDoseFrequency("1 - 0 - 1 5d");
    assert.equal(spacedHyphens.frequency, "1-0-1");
    assert.equal(spacedHyphens.totalQuantity, 10);

    const halfDose = parseDoseFrequency("0.5-0-0.5 5d");
    assert.equal(halfDose.frequency, "0.5-0-0.5");
    assert.equal(halfDose.dailyDoses, 1);
    assert.equal(halfDose.totalQuantity, 5);

    const withPrefix = parseDoseFrequency("1 tab 1-0-1 for 7 days");
    assert.equal(withPrefix.frequency, "1-0-1");
    assert.equal(withPrefix.durationDays, 7);
    assert.equal(withPrefix.totalQuantity, 14);
  });

  test("parses week and month durations into correct day quantities", () => {
    const twoWeeks = parseDoseFrequency("1-0-1 2 weeks");
    assert.equal(twoWeeks.frequency, "1-0-1");
    assert.equal(twoWeeks.durationDays, 14);
    assert.equal(twoWeeks.totalQuantity, 28);

    const oneMonth = parseDoseFrequency("1-0-0 1 month");
    assert.equal(oneMonth.frequency, "1-0-0");
    assert.equal(oneMonth.durationDays, 30);
    assert.equal(oneMonth.totalQuantity, 30);
  });

  test("parses Latin acronyms TDS, BD, OD, QID, and STAT", () => {
    const tds = parseDoseFrequency("TDS 5d");
    assert.equal(tds.frequency, "1-1-1");
    assert.equal(tds.totalQuantity, 15);

    const bd = parseDoseFrequency("BD 7d");
    assert.equal(bd.frequency, "1-0-1");
    assert.equal(bd.totalQuantity, 14);

    const od = parseDoseFrequency("OD 10d");
    assert.equal(od.frequency, "1-0-0");
    assert.equal(od.totalQuantity, 10);

    const qid = parseDoseFrequency("QID 3d");
    assert.equal(qid.frequency, "1-1-1-1");
    assert.equal(qid.totalQuantity, 12);

    const stat = parseDoseFrequency("STAT");
    assert.equal(stat.frequency, "STAT");
    assert.equal(stat.durationDays, 1);
    assert.equal(stat.totalQuantity, 1);
  });

  test("handles empty or malformed input with safe defaults", () => {
    const empty = parseDoseFrequency("", 5);
    assert.equal(empty.totalQuantity, 10);

    const fallback = parseDoseFrequency("INVALID", 7);
    assert.equal(fallback.durationDays, 7);
    assert.equal(fallback.totalQuantity, 14);
  });
});
