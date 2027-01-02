"use client";

import * as React from "react";
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  CompactInput,
  CompactSelect,
  CompactTextarea,
  FieldLabel,
  RemoveRowButton,
} from "./ClinicalFormPrimitives";
import { useOpdFieldHighlight } from "./OpdAiHighlightContext";
import type { ComboOption } from "./combobox-utils";
import type { FormFields } from "./form-fields";

type Tone = "od" | "os" | "plain";

const TONE_CLASS: Record<Tone, string> = {
  od: "bg-blue-50 text-blue-700",
  os: "bg-indigo-50 text-indigo-700",
  plain: "bg-slate-50 text-slate-700",
};

interface ControlProps {
  /** Suggestions. The doctor can still type any other value. */
  options?: readonly ComboOption[];
  /** One click per answer, for short lists such as Yes / No. */
  choices?: readonly ComboOption[];
  /** A note that grows as it is typed. */
  area?: boolean;
  type?: "text" | "number" | "date";
  placeholder?: string;
  /** Stands in for an empty value, for lists that always have one. */
  fallback?: string;
}

/** One click to choose, a second click to clear (unless there is a fallback). */
export function ChoiceButtons({
  value,
  onChange,
  options,
  fieldPath,
  ariaLabel,
  disabled,
  required,
  cell,
}: {
  value: string;
  onChange: (value: string) => void;
  options: readonly ComboOption[];
  fieldPath?: string;
  ariaLabel?: string;
  disabled?: boolean;
  required?: boolean;
  cell?: boolean;
}) {
  const { isHighlighted, clear } = useOpdFieldHighlight(fieldPath);
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      data-eva-field={fieldPath}
      data-eva-highlighted={isHighlighted ? "true" : undefined}
      className={cn(
        "flex items-stretch gap-0.5 p-0.5 h-8 max-md:h-11",
        !cell && "w-fit rounded-md border border-slate-300/90 bg-slate-50",
        isHighlighted && "ring-2 ring-inset ring-indigo-400/50 bg-indigo-50/60"
      )}
    >
      {options.map((opt) => {
        const item = typeof opt === "string" ? { value: opt, label: opt } : opt;
        const active = value === item.value;
        return (
          <button
            key={item.value}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            onClick={() => {
              if (active && required) return;
              clear();
              onChange(active ? "" : item.value);
            }}
            className={cn(
              "flex-auto rounded px-2 text-[11px] whitespace-nowrap transition-colors cursor-pointer disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-blue-600",
              cell && "flex-1 min-w-0 px-1",
              active
                ? "bg-blue-600 text-white font-semibold"
                : "text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 disabled:hover:bg-transparent"
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

function Control({
  f,
  path,
  ariaLabel,
  cell,
  left,
  unit,
  options,
  choices,
  area,
  type,
  placeholder,
  fallback,
}: ControlProps & {
  f: FormFields;
  path: string;
  ariaLabel: string;
  cell?: boolean;
  left?: boolean;
  unit?: string;
}) {
  const value = f.get(path) || fallback || "";
  const onChange = (next: string) => f.set(path, next || fallback || "");
  const shared = { value, onChange, ariaLabel, fieldPath: path, disabled: f.readOnly };

  if (choices) {
    return <ChoiceButtons {...shared} options={choices} required={Boolean(fallback)} cell={cell} />;
  }
  if (options) {
    return (
      <CompactSelect {...shared} options={options} placeholder={placeholder ?? ""} cell={cell} left={left} />
    );
  }
  if (area) {
    return <CompactTextarea {...shared} placeholder={placeholder} autoGrow cell={cell} />;
  }
  return (
    <CompactInput
      {...shared}
      type={type}
      unit={unit}
      placeholder={placeholder}
      cell={cell}
      className={cn(cell && !left && type !== "date" && "[&_input]:text-center")}
    />
  );
}

/** A label above one control. Set its width with the `className` of the parent grid. */
export function Field({
  f,
  path,
  label,
  unit,
  className,
  labelClassName,
  ...control
}: ControlProps & {
  f: FormFields;
  path: string;
  label: string;
  unit?: string;
  className?: string;
  labelClassName?: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <FieldLabel className={cn("mb-0.5 truncate", labelClassName)}>{label}</FieldLabel>
      <Control f={f} path={path} ariaLabel={label} unit={unit} {...control} />
    </div>
  );
}

export interface GridColumn extends ControlProps {
  key: string;
  label: string;
  unit?: string;
  /** Exact width in px. A column without one takes the space that is left. */
  w?: number;
  /** Smallest width of a column without `w`. */
  min?: number;
  /** Heading shared with the columns next to it. */
  group?: string;
  /** Text starts at the left, for words rather than numbers. */
  left?: boolean;
}

export interface GridRow {
  label: string;
  tone?: Tone;
  /** Path of the value under a column, or null when this row has no such value. */
  at: (key: string) => string | null;
  /** Lists that differ from the one of the column. */
  options?: Record<string, readonly ComboOption[]>;
}

export interface GridGroup {
  id: string;
  rows: GridRow[];
  /** Heading over the `lead` cells, such as "Current". */
  title?: string;
  /** Path of a `lead` or `tail` value, which covers all rows of the group. */
  at?: (key: string) => string;
  onRemove?: () => void;
}

/** `*` in a column key stands for the eye, so "fsr*.sph" is "fsrRe.sph" on the right eye's row. */
export function eyeRows(od: string, os: string, prefix = "", suffix = ""): GridRow[] {
  const at = (token: string) => (key: string) =>
    `${prefix}${key.replace("*", () => token)}`;
  return [
    { label: `OD${suffix}`, tone: "od", at: at(od) },
    { label: `OS${suffix}`, tone: "os", at: at(os) },
  ];
}

const EYE_COLUMN = 64;
const REMOVE_COLUMN = 36;

/**
 * The one table of the OPD forms: a narrow column per measurement, the right eye above the
 * left, units in the heading and the free space given to notes.
 */
export function ClinicalGrid({
  f,
  label,
  corner = "Eye",
  cornerWidth = EYE_COLUMN,
  columns,
  groups,
  lead = [],
  tail = [],
  framed,
  className,
}: {
  f: FormFields;
  /** Says what the table holds, for screen readers. */
  label: string;
  corner?: string;
  cornerWidth?: number;
  columns: readonly GridColumn[];
  groups: readonly GridGroup[];
  /** Columns before and after the eyes, with one value for the whole group. */
  lead?: readonly GridColumn[];
  tail?: readonly GridColumn[];
  /** Draws a border, for a table that does not fill its section. */
  framed?: boolean;
  className?: string;
}) {
  const removable = !f.readOnly && groups.some((group) => group.onRemove);
  const all = [...lead, ...columns, ...tail];
  const minWidth =
    all.reduce((sum, col) => sum + (col.w ?? col.min ?? 140), cornerWidth) +
    (removable ? REMOVE_COLUMN : 0);

  const bands: Array<{ name: string; span: number }> = [];
  for (const col of columns) {
    const last = bands.at(-1);
    if (last && last.name === (col.group ?? "")) last.span += 1;
    else bands.push({ name: col.group ?? "", span: 1 });
  }
  const hasBands = bands.some((band) => band.name);
  const bandStarts = new Set<string>();
  if (hasBands) {
    let at = 0;
    for (const band of bands) {
      bandStarts.add(columns[at].key);
      at += band.span;
    }
  }

  // On a narrow screen the table scrolls sideways under the name of the eye.
  const sticky = lead.length === 0 && "sticky left-0 z-[1]";
  const headRows = hasBands ? 2 : 1;
  const th = "px-1 py-1 font-semibold border-l border-slate-200 first:border-l-0";
  const heading = (col: GridColumn, span: number) => (
    <th
      key={col.key}
      scope="col"
      rowSpan={span}
      className={cn(
        th,
        "align-bottom leading-tight",
        col.left || col.area ? "text-left px-2" : "text-center",
        bandStarts.has(col.key) && "border-l-slate-400"
      )}
    >
      {col.label}
      {col.unit ? <span className="font-normal text-slate-500"> ({col.unit})</span> : null}
    </th>
  );

  const cell = (col: GridColumn, path: string | null, name: string, span = 1, row?: GridRow) => (
    <td
      key={col.key}
      rowSpan={span}
      className={cn(
        "p-0 border-l border-slate-200 align-middle",
        bandStarts.has(col.key) && "border-l-slate-400",
        path === null && "bg-slate-100/80"
      )}
    >
      {path === null ? null : (
        <Control
          f={f}
          path={path}
          ariaLabel={`${name} ${col.group ?? ""} ${col.label}`.replace(/\s+/g, " ")}
          cell
          left={col.left}
          options={row?.options?.[col.key] ?? col.options}
          choices={col.choices}
          area={col.area}
          type={col.type}
          placeholder={col.placeholder}
          fallback={col.fallback}
        />
      )}
    </td>
  );

  return (
    <div
      className={cn(
        "overflow-x-auto bg-white",
        framed && "rounded-lg border border-slate-300",
        className
      )}
    >
      <table
        aria-label={label}
        className="w-full table-fixed border-collapse text-xs"
        style={{ minWidth }}
      >
        <colgroup>
          {lead.map((col) => (
            <col key={col.key} style={{ width: col.w }} />
          ))}
          <col style={{ width: cornerWidth }} />
          {[...columns, ...tail].map((col) => (
            <col key={col.key} style={{ width: col.w }} />
          ))}
          {removable ? <col style={{ width: REMOVE_COLUMN }} /> : null}
        </colgroup>
        <thead className="bg-slate-50 text-[11px] text-slate-700">
          <tr className="border-b border-slate-200">
            {lead.map((col) => heading(col, headRows))}
            <th scope="col" rowSpan={headRows} className={cn(th, "text-left px-2 align-bottom bg-slate-50", sticky)}>
              {corner}
            </th>
            {hasBands
              ? bands.map((band, i) => (
                  <th
                    key={i}
                    scope="colgroup"
                    colSpan={band.span}
                    className={cn(th, "text-center text-slate-900 border-l-slate-400")}
                  >
                    {band.name}
                  </th>
                ))
              : columns.map((col) => heading(col, 1))}
            {tail.map((col) => heading(col, headRows))}
            {removable ? (
              <th rowSpan={headRows} className={th}>
                <span className="sr-only">Remove</span>
              </th>
            ) : null}
          </tr>
          {hasBands ? (
            <tr className="border-b border-slate-200">{columns.map((col) => heading(col, 1))}</tr>
          ) : null}
        </thead>
        {groups.map((group) => (
          <tbody key={group.id} className="border-t border-slate-300 first-of-type:border-t-0">
            {group.rows.map((row, i) => (
              <tr key={row.label} className={cn(i > 0 && "border-t border-slate-200")}>
                {i === 0
                  ? lead.map((col) => (
                      <td
                        key={col.key}
                        rowSpan={group.rows.length}
                        className="p-0 align-middle border-l border-slate-200 first:border-l-0"
                      >
                        {group.title ? (
                          <div className="px-2 pt-1 text-[11px] font-bold text-slate-800">
                            {group.title}
                          </div>
                        ) : null}
                        {group.at ? (
                          <Control
                            f={f}
                            path={group.at(col.key)}
                            ariaLabel={`${group.title ?? ""} ${col.label}`.trim()}
                            cell
                            left={col.left}
                            type={col.type}
                            options={col.options}
                          />
                        ) : null}
                      </td>
                    ))
                  : null}
                <th
                  scope="row"
                  className={cn(
                    "px-2 text-left font-bold leading-tight border-l border-slate-200 first:border-l-0",
                    TONE_CLASS[row.tone ?? "plain"],
                    sticky
                  )}
                >
                  {row.label}
                </th>
                {columns.map((col) =>
                  cell(col, row.at(col.key), `${group.title ?? ""} ${row.label}`.trim(), 1, row)
                )}
                {i === 0
                  ? tail.map((col) =>
                      cell(col, group.at ? group.at(col.key) : null, label, group.rows.length)
                    )
                  : null}
                {i === 0 && removable ? (
                  <td
                    rowSpan={group.rows.length}
                    className="p-0 text-center align-middle border-l border-slate-200"
                  >
                    {group.onRemove ? <RemoveRowButton onClick={group.onRemove} /> : null}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

/** Clears a whole form, after asking. */
export function ResetFormButton({ formName, onReset }: { formName: string; onReset: () => void }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        className="h-7 text-[11px] gap-1 border-slate-300 bg-white text-slate-600 hover:bg-slate-50 font-semibold cursor-pointer"
      >
        <RotateCcw className="h-3 w-3" />
        Reset form
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900">
              Reset the {formName} form?
            </DialogTitle>
          </DialogHeader>
          <p className="text-xs text-slate-600 py-1 leading-relaxed">
            This clears everything entered on this form for this visit.
          </p>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setOpen(false)}
              className="text-xs cursor-pointer"
            >
              Keep values
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => {
                onReset();
                setOpen(false);
                toast.success(`${formName} form cleared.`);
              }}
              className="text-xs cursor-pointer"
            >
              Reset form
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
