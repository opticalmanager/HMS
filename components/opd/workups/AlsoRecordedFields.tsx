"use client";

import * as React from "react";
import type { AnyOpdWorkupData, OpdWorkupReason } from "@/lib/validations/opd-workup";
import { DURATION_UNIT_OPTIONS, UNLISTED_WORKUP_FIELDS } from "@/lib/opd/workup-options";
import { formatWorkupKey } from "@/lib/opd-workup-format";
import { CompactInput, FieldLabel, FormSection, SegmentedChoice } from "./ClinicalFormPrimitives";

type Rec = Record<string, unknown>;

function readPath(data: unknown, path: string): string {
  const value = path
    .split(".")
    .reduce<unknown>((at, key) => (at && typeof at === "object" ? (at as Rec)[key] : ""), data);
  return typeof value === "string" ? value : "";
}

function writePath(data: Rec, [key, ...rest]: string[], value: string): Rec {
  return { ...data, [key]: rest.length > 0 ? writePath(data[key] as Rec, rest, value) : value };
}

function labelFor(path: string): string {
  const [group, key] = path.split(".");
  if (!key || group === "others") return formatWorkupKey(key ?? group);
  return `${formatWorkupKey(key)}, ${formatWorkupKey(group)}`;
}

/**
 * Details a form can store but has no box for, such as the vision with glasses on the
 * refraction form. They appear here once filled, so that nothing dictated is saved unseen.
 */
export function AlsoRecordedFields({
  reason,
  data,
  onChange,
  readOnly,
}: {
  reason: OpdWorkupReason;
  data: AnyOpdWorkupData;
  onChange: (next: AnyOpdWorkupData) => void;
  readOnly?: boolean;
}) {
  // A box that is being emptied to type something else stays until the form is left.
  const [kept, setKept] = React.useState<ReadonlySet<string>>(new Set());
  const fields = UNLISTED_WORKUP_FIELDS[reason] ?? [];
  const shown = fields.filter((path) => readPath(data, path).trim() !== "" || kept.has(path));
  if (shown.length === 0) return null;

  const update = (path: string, value: string) => {
    setKept((prev) => new Set(prev).add(path));
    onChange(writePath(data as Rec, path.split("."), value) as AnyOpdWorkupData);
  };

  return (
    <FormSection title="Also Recorded">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {shown.map((path) => (
          <div key={path}>
            <FieldLabel>{labelFor(path)}</FieldLabel>
            <CompactInput
              fieldPath={path}
              value={readPath(data, path)}
              onChange={(v) => update(path, v)}
              disabled={readOnly}
            />
          </div>
        ))}
        {shown.includes("durationValue") ? (
          <div>
            <FieldLabel>Duration Unit</FieldLabel>
            <SegmentedChoice
              fieldPath="durationUnit"
              value={readPath(data, "durationUnit")}
              onChange={(v) => v && update("durationUnit", v)}
              options={DURATION_UNIT_OPTIONS}
              disabled={readOnly}
            />
          </div>
        ) : null}
      </div>
    </FormSection>
  );
}
