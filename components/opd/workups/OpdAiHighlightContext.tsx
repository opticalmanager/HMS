"use client";

import * as React from "react";

export interface OpdAiHighlightContextValue {
  highlightedFields: ReadonlySet<string>;
  clearFieldHighlight: (fieldPath: string) => void;
}

const EMPTY_SET: ReadonlySet<string> = new Set();

const OpdAiHighlightContext = React.createContext<OpdAiHighlightContextValue>({
  highlightedFields: EMPTY_SET,
  clearFieldHighlight: () => {},
});

export function OpdAiHighlightProvider({
  highlightedFields,
  clearFieldHighlight,
  children,
}: {
  highlightedFields: ReadonlySet<string>;
  clearFieldHighlight: (fieldPath: string) => void;
  children: React.ReactNode;
}) {
  const value = React.useMemo<OpdAiHighlightContextValue>(
    () => ({ highlightedFields, clearFieldHighlight }),
    [highlightedFields, clearFieldHighlight]
  );

  return (
    <OpdAiHighlightContext.Provider value={value}>
      {children}
    </OpdAiHighlightContext.Provider>
  );
}

export function useOpdFieldHighlight(fieldPath?: string) {
  const { highlightedFields, clearFieldHighlight } = React.useContext(
    OpdAiHighlightContext
  );
  const isHighlighted = Boolean(fieldPath && highlightedFields.has(fieldPath));
  const clear = React.useCallback(() => {
    if (fieldPath && isHighlighted) {
      clearFieldHighlight(fieldPath);
    }
  }, [fieldPath, isHighlighted, clearFieldHighlight]);

  return { isHighlighted, clear };
}

/** True when any field at or under one of these paths was just filled by Eva. */
export function useOpdHighlightPrefix(prefixes: readonly string[]): boolean {
  const { highlightedFields } = React.useContext(OpdAiHighlightContext);
  for (const path of highlightedFields) {
    if (prefixes.some((p) => path === p || path.startsWith(`${p}.`))) return true;
  }
  return false;
}
