import { describe, it } from "node:test";
import assert from "node:assert";
import {
  filterComboOptions,
  normalizeComboOptions,
} from "../components/opd/workups/combobox-utils";

describe("OPD Combobox Recommendations (filterComboOptions)", () => {
  it("normalizes string and object options uniformly", () => {
    const out = normalizeComboOptions([
      "6/6",
      { value: "RE", label: "RE (Right Eye)" },
    ]);
    assert.deepStrictEqual(out, [
      { value: "6/6", label: "6/6" },
      { value: "RE", label: "RE (Right Eye)" },
    ]);
  });

  it("ranks prefix matches before substring matches case-insensitively", () => {
    const options = [
      "Asthma",
      "Diabetes Mellitus",
      "Thyroid Disorder",
      "Cardia Mellitus",
    ];
    const matches = filterComboOptions(options, "mell");
    assert.deepStrictEqual(
      matches.map((m) => m.value),
      ["Diabetes Mellitus", "Cardia Mellitus"]
    );

    const prefixFirst = filterComboOptions(
      ["High Index 1.67", "CR-39", "Glass", "Clear"],
      "c"
    );
    assert.deepStrictEqual(
      prefixFirst.map((m) => m.value),
      ["CR-39", "Clear"]
    );
  });

  it("matches by label or value for verbose options and returns all on showAll", () => {
    const eyes = [
      { value: "RE", label: "RE (Right Eye)" },
      { value: "LE", label: "LE (Left Eye)" },
      { value: "BE", label: "BE (Both Eyes)" },
    ];
    const byLabel = filterComboOptions(eyes, "left");
    assert.deepStrictEqual(
      byLabel.map((m) => m.value),
      ["LE"]
    );

    const all = filterComboOptions(eyes, "left", true);
    assert.strictEqual(all.length, 3);
  });

  it("returns empty array when no preset matches custom doctor input", () => {
    const res = filterComboOptions(["Snellen", "LogMAR"], "Custom Chart X");
    assert.deepStrictEqual(res, []);
  });
});
