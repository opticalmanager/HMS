import { describe, it } from "node:test";
import assert from "node:assert";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createEmptyWorkupData, type OpdWorkupReason } from "../lib/validations/opd-workup";
import { CaseSheetForm } from "../components/opd/workups/CaseSheetForm";
import { MyopiaCaseSheetForm } from "../components/opd/workups/MyopiaCaseSheetForm";
import { OrthopticsBvForm } from "../components/opd/workups/OrthopticsBvForm";
import { RefractionForm } from "../components/opd/workups/RefractionForm";
import { RgpLensForm } from "../components/opd/workups/RgpLensForm";
import { ScleralLensForm } from "../components/opd/workups/ScleralLensForm";
import { SoftContactLensForm } from "../components/opd/workups/SoftContactLensForm";
import { getPath, hasContent, nextRowId, removeRow, setPath } from "../components/opd/workups/form-fields";

const FORMS = {
  ORTHOPTICS_BV: OrthopticsBvForm,
  MYOPIA_CASE_SHEET: MyopiaCaseSheetForm,
  RGP_LENS: RgpLensForm,
  SCLERAL_LENS: ScleralLensForm,
  SOFT_CONTACT_LENS: SoftContactLensForm,
  REFRACTION: RefractionForm,
  CASE_SHEET: CaseSheetForm,
} as unknown as Partial<Record<OpdWorkupReason, React.ComponentType<Record<string, unknown>>>>;

const RIGHT = /(^|\.)(re|od|rightEye|right)([.A-Z]|$)|Od(\.|Notes|$)|Re(\.|$)|\.right$|Right$/;
const LEFT = /(^|\.)(le|os|leftEye|left)([.A-Z]|$)|Os(\.|Notes|$)|Le(\.|$)|\.left$|Left$/;

/** Every box on a form with the name a screen reader gives it. */
function boxes(html: string): Array<{ path: string; name: string }> {
  return [...html.matchAll(/<(?:input|textarea|div)\b[^>]*data-eva-field="([^"]+)"[^>]*>(?:<input\b[^>]*>)?/g)].map(
    ([tag, path]) => ({ path, name: tag.match(/aria-label="([^"]*)"/)?.[1] ?? "" })
  );
}

describe("OPD form layout", () => {
  for (const [reason, Form] of Object.entries(FORMS)) {
    it(`${reason}: every box stores into a real field, once, and on the eye it is labelled with`, () => {
      const data = createEmptyWorkupData(reason as OpdWorkupReason);
      const all = boxes(
        renderToStaticMarkup(React.createElement(Form!, { data, onChange: () => {} }))
      );
      assert.ok(all.length > 20);
      assert.equal(new Set(all.map((b) => b.path)).size, all.length, "a field is drawn twice");
      let eyes = 0;
      for (const { path, name } of all) {
        const owner = path
          .split(".")
          .reduce<unknown>((at, key) => (at as Record<string, unknown> | undefined)?.[key], data);
        assert.notEqual(owner, undefined, `${path} is not in the schema`);
        const eye = name.match(/\b(OD|OS)\b/)?.[1];
        if (!eye) continue;
        eyes += 1;
        const own = eye === "OD" ? RIGHT : LEFT;
        // "left" and "right" are also the arms of the optical cross, on either eye.
        assert.match(path, own, `${name} stores into ${path}`);
        if (!/Horiz/.test(name)) {
          assert.doesNotMatch(path, eye === "OD" ? LEFT : RIGHT, `${name} stores into ${path}`);
        }
      }
      if (reason !== "CASE_SHEET") assert.ok(eyes > 10, "eye rows were not checked");
    });
  }

  it("changes one value and leaves the rest as it was", () => {
    const data = { rows: [{ id: "a", od: { sph: "1" } }, { id: "b", od: { sph: "2" } }], note: "n" };
    const next = setPath(data, "rows.1.od.sph", "-3.00");
    assert.equal(getPath(next, "rows.1.od.sph"), "-3.00");
    assert.equal(getPath(data, "rows.1.od.sph"), "2");
    assert.ok(Array.isArray(next.rows));
    assert.equal(next.rows[0], data.rows[0]);
    assert.equal(next.note, "n");
  });

  it("keeps the details of every complaint when one is edited or removed", () => {
    const blank = { complaint: "", eye: "", durationValue: "" };
    const rows = [
      { id: "cc-1", complaint: "Redness", eye: "RE", durationValue: "3" },
      { id: "cc-2", complaint: "Pain", eye: "LE", durationValue: "5" },
    ];
    const edited = setPath({ rows }, "rows.0.complaint", "Itching").rows;
    assert.deepEqual(edited[1], rows[1]);
    assert.deepEqual(removeRow(rows, 0, blank), [rows[1]]);
    assert.deepEqual(removeRow([rows[0]], 0, blank), [{ id: "cc-1", ...blank }]);
    assert.equal(nextRowId("cc", [rows[1]]), "cc-3");
    assert.equal(hasContent({ id: "x", re: { sph: " " } }), false);
    assert.equal(hasContent({ id: "x", re: { sph: "0.00" } }), true);
  });
});
