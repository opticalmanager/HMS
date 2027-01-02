import type { GridColumn } from "./ClinicalGrid";
import {
  ADD_SUGGESTIONS,
  AXIS_SUGGESTIONS,
  CYL_SUGGESTIONS,
  SPH_SUGGESTIONS,
} from "./ClinicalFormPrimitives";

/**
 * SPH, CYL and AXIS with the same widths on every form, so that stacked tables line up.
 * `prefix` is the path before the value, such as "fsr*.".
 */
export function powerColumns(prefix: string, group?: string): GridColumn[] {
  return [
    { key: `${prefix}sph`, label: "SPH", w: 72, options: SPH_SUGGESTIONS, group },
    { key: `${prefix}cyl`, label: "CYL", w: 72, options: CYL_SUGGESTIONS, group },
    { key: `${prefix}axis`, label: "AXIS", w: 60, options: AXIS_SUGGESTIONS, group },
  ];
}

export function addColumn(key: string, label = "ADD", group?: string): GridColumn {
  return { key, label, w: 68, options: ADD_SUGGESTIONS, group };
}
