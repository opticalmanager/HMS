"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

interface EditableTextProps {
  textKey: string;
  value: string;
  editable?: boolean;
  multiline?: boolean;
  rows?: number;
  className?: string;
  placeholder?: string;
  variables?: Record<string, string>;
  onChange?: (key: string, value: string) => void;
  onFocusField?: (target: { kind: "text" | "sample"; key: string }) => void;
}

export function interpolateTemplateVars(
  template: string,
  vars: Record<string, string>
): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    return vars[key] ?? "";
  });
}

export function EditableText({
  textKey,
  value,
  editable = false,
  multiline = false,
  rows = 2,
  className,
  placeholder,
  variables,
  onChange,
  onFocusField,
}: EditableTextProps) {
  const rendered = variables ? interpolateTemplateVars(value, variables) : value;

  if (!editable) {
    return <span className={className}>{rendered}</span>;
  }

  if (multiline) {
    return (
      <textarea
        value={value}
        rows={rows}
        placeholder={placeholder}
        onFocus={() => onFocusField?.({ kind: "text", key: textKey })}
        onChange={(e) => onChange?.(textKey, e.target.value)}
        className={cn(
          "w-full bg-blue-50/40 border border-dashed border-blue-300 hover:border-blue-500 focus:border-blue-600 focus:bg-blue-50/70 focus:outline-none rounded px-1.5 py-1 transition-colors resize-y leading-snug",
          className
        )}
      />
    );
  }

  return (
    <input
      type="text"
      value={value}
      placeholder={placeholder}
      onFocus={() => onFocusField?.({ kind: "text", key: textKey })}
      onChange={(e) => onChange?.(textKey, e.target.value)}
      style={{ width: `${Math.max((value || placeholder || "").length + 2, 8)}ch`, maxWidth: "100%" }}
      className={cn(
        "inline-block bg-blue-50/40 border border-dashed border-blue-300 hover:border-blue-500 focus:border-blue-600 focus:bg-blue-50/70 focus:outline-none rounded px-1 py-0 transition-colors",
        className
      )}
    />
  );
}

interface EditableSampleVarProps {
  sampleKey: string;
  variableToken: string;
  value: string;
  editable?: boolean;
  showVariables?: boolean;
  className?: string;
  inputClassName?: string;
  onChange?: (key: string, value: string) => void;
  onFocusField?: (target: { kind: "text" | "sample"; key: string }) => void;
}

export function EditableSampleVar({
  sampleKey,
  variableToken,
  value,
  editable = false,
  showVariables = false,
  className,
  inputClassName,
  onChange,
  onFocusField,
}: EditableSampleVarProps) {
  if (!editable && !showVariables) {
    return <span className={className}>{value}</span>;
  }

  return (
    <span className={cn("inline-flex items-center gap-1 flex-wrap align-baseline", className)}>
      {showVariables && (
        <span
          title={`Template variable: ${variableToken}`}
          className="inline-block text-[7.5pt] font-mono font-semibold px-1 py-0 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 leading-tight select-all"
        >
          {variableToken}
        </span>
      )}
      {editable ? (
        <input
          type="text"
          value={value}
          onFocus={() => onFocusField?.({ kind: "sample", key: sampleKey })}
          onChange={(e) => onChange?.(sampleKey, e.target.value)}
          style={{ width: `${Math.max((value || "").length + 2, 6)}ch`, maxWidth: "100%" }}
          className={cn(
            "inline-block bg-amber-50/50 border border-dashed border-amber-400 hover:border-amber-600 focus:border-blue-600 focus:bg-amber-50/80 focus:outline-none rounded px-1 py-0 transition-colors",
            inputClassName
          )}
        />
      ) : (
        <span>{value}</span>
      )}
    </span>
  );
}
