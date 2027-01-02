"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { useOpdFieldHighlight } from "./OpdAiHighlightContext";

/** A borderless box of the General OPD pad that opens its suggestions when it is clicked. */
export function PadCellInput({
  value,
  onChange,
  placeholder,
  disabled,
  suggestions,
  pickerTitle,
  columns = 4,
  fieldPath,
  className,
  onCommit,
  onEnter,
  ariaLabel,
}: {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  disabled?: boolean;
  suggestions?: readonly string[];
  pickerTitle?: string;
  columns?: 2 | 3 | 4;
  fieldPath?: string;
  className?: string;
  /** The person is done with this cell: they left it or pressed Enter. */
  onCommit?: () => void;
  /** Replaces what Enter does by default. */
  onEnter?: () => void;
  ariaLabel?: string;
}) {
  const { isHighlighted, clear } = useOpdFieldHighlight(fieldPath);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [open, setOpen] = React.useState(false);
  const [rect, setRect] = React.useState<{
    left: number;
    top: number;
    openUp: boolean;
  } | null>(null);

  const filteredSuggestions = React.useMemo(() => {
    if (!suggestions || suggestions.length === 0) return [];
    const q = value.trim().toLowerCase();
    if (!q) return [...suggestions];
    const matches = suggestions.filter((s) => s.toLowerCase().includes(q));
    return matches.length > 0 ? matches : [...suggestions];
  }, [suggestions, value]);

  const updatePos = React.useCallback(() => {
    const el = inputRef.current;
    if (!el || typeof window === "undefined") return;
    const r = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - r.bottom;
    const openUp = spaceBelow < 210 && r.top > 210;
    const popoverWidth = columns === 2 ? 250 : 232;
    const clampedLeft = Math.min(
      Math.max(8, r.left),
      Math.max(8, window.innerWidth - popoverWidth - 12)
    );
    setRect({
      left: clampedLeft,
      top: openUp ? r.top - 4 : r.bottom + 4,
      openUp,
    });
  }, [columns]);

  React.useEffect(() => {
    if (!open) return;
    const onMove = () => updatePos();
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [open, updatePos]);

  const gridColsClass =
    columns === 2
      ? "grid-cols-2 w-[250px]"
      : columns === 3
        ? "grid-cols-3 w-[224px]"
        : "grid-cols-4 w-[240px]";

  return (
    <>
      <input
        ref={inputRef}
        type="text"
        aria-label={ariaLabel}
        data-eva-field={fieldPath}
        data-eva-highlighted={isHighlighted ? "true" : undefined}
        value={value}
        onFocus={() => {
          if (disabled || !suggestions?.length) return;
          updatePos();
          setOpen(true);
        }}
        onBlur={() => {
          window.setTimeout(() => setOpen(false), 140);
          onCommit?.();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && open) {
            e.preventDefault();
            setOpen(false);
          } else if (e.key === "Tab") {
            setOpen(false);
          } else if (e.key === "Enter" && onEnter) {
            e.preventDefault();
            e.stopPropagation();
            onEnter();
          }
        }}
        onChange={(e) => {
          clear();
          onChange(e.target.value);
          if (!disabled && suggestions?.length) {
            updatePos();
            setOpen(true);
          }
        }}
        placeholder={placeholder}
        disabled={disabled}
        autoComplete="off"
        className={cn(
          "h-8 w-full bg-transparent px-2 text-xs text-slate-900 caret-slate-900 placeholder:text-slate-400 focus:bg-blue-50/40 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-blue-500 disabled:cursor-not-allowed disabled:text-slate-500 tabular-nums",
          isHighlighted && "bg-indigo-50/60 ring-2 ring-inset ring-indigo-400/50",
          className
        )}
      />

      {typeof document !== "undefined" &&
        open &&
        rect &&
        filteredSuggestions.length > 0 &&
        createPortal(
          <div
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              left: rect.left,
              top: rect.openUp ? undefined : rect.top,
              bottom: rect.openUp ? window.innerHeight - rect.top : undefined,
              zIndex: 9999,
              pointerEvents: "auto",
            }}
            className="pointer-events-auto rounded-xl border border-slate-200 bg-white p-2 shadow-xl"
          >
            {pickerTitle ? (
              <div className="mb-1.5 flex items-center justify-between px-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                <span>{pickerTitle}</span>
                {value.trim() ? (
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      clear();
                      onChange("");
                    }}
                    className="text-slate-400 hover:text-rose-600 cursor-pointer normal-case font-medium"
                  >
                    Clear
                  </button>
                ) : null}
              </div>
            ) : null}
            <div
              // Keeps the picker open while its scrollbar is used.
              onMouseDown={(e) => e.preventDefault()}
              className={cn("grid max-h-[180px] gap-1 overflow-y-auto", gridColsClass)}
            >
              {filteredSuggestions.map((opt) => {
                const isSelected = value.trim().toLowerCase() === opt.toLowerCase();
                return (
                  <button
                    key={opt}
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      clear();
                      onChange(opt);
                      setOpen(false);
                    }}
                    className={cn(
                      "rounded-md border px-1.5 py-1 text-[11px] font-medium tabular-nums transition-colors cursor-pointer truncate",
                      isSelected
                        ? "border-blue-500 bg-blue-50 text-blue-700 font-bold"
                        : "border-slate-200 bg-slate-50/70 text-slate-700 hover:border-blue-300 hover:bg-blue-50/70 hover:text-blue-700"
                    )}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
