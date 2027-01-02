"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useOpdFieldHighlight } from "./OpdAiHighlightContext";
import { filterComboOptions, normalizeComboOptions, type ComboOption } from "./combobox-utils";

export function FormSection({
  title,
  subtitle,
  action,
  children,
  className,
  flush,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  /** No padding, for a section that is a table from edge to edge. */
  flush?: boolean;
}) {
  return (
    <section
      className={cn(
        "rounded-xl border border-slate-300 bg-white shadow-xs ring-1 ring-slate-900/[0.04] overflow-hidden transition-shadow hover:shadow-sm",
        className
      )}
    >
      <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="h-3.5 w-1 rounded-full bg-blue-600 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-xs font-bold text-slate-900 tracking-tight truncate">
              {title}
            </h3>
            {subtitle && (
              <p className="text-[10.5px] text-slate-500 leading-tight">
                {subtitle}
              </p>
            )}
          </div>
        </div>
        {action}
      </div>
      <div className={cn(!flush && "p-2.5 space-y-2.5")}>{children}</div>
    </section>
  );
}

export function FieldLabel({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label
      className={cn(
        "block text-[11px] font-semibold text-slate-700 mb-1 tracking-tight",
        className
      )}
    >
      {children}
    </label>
  );
}

/** In a table the cell is the box: no border of its own, and a ring inside it on focus. */
const CELL_CLASS =
  "rounded-none border-0 shadow-none bg-transparent hover:bg-blue-50/40 focus-within:bg-white focus-within:ring-2 focus-within:ring-inset focus-within:ring-blue-500 max-md:h-11";

export function CompactInput({
  value,
  onChange,
  placeholder,
  unit,
  prefix,
  disabled,
  type = "text",
  fieldPath,
  ariaLabel,
  className,
  cell,
}: {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  unit?: string;
  prefix?: string;
  disabled?: boolean;
  type?: string;
  fieldPath?: string;
  ariaLabel?: string;
  className?: string;
  /** Fills a table cell, which draws the border. */
  cell?: boolean;
}) {
  const { isHighlighted, clear } = useOpdFieldHighlight(fieldPath);
  return (
    <div
      data-eva-field={fieldPath}
      data-eva-highlighted={isHighlighted ? "true" : undefined}
      className={cn(
        "relative flex items-center rounded-md border border-slate-300/90 bg-white shadow-2xs transition-colors hover:border-slate-400 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-500/15 overflow-hidden",
        isHighlighted &&
          "ring-2 ring-indigo-400/40 border-indigo-400 bg-indigo-50/40",
        cell && CELL_CLASS,
        disabled && "bg-slate-50 border-slate-200 opacity-85",
        cell && disabled && "bg-transparent opacity-100",
        className
      )}
    >
      {prefix && (
        <span className="px-2 h-8 flex items-center bg-slate-100/90 border-r border-slate-200 text-[11px] font-semibold text-slate-600 shrink-0 select-none">
          {prefix}
        </span>
      )}
      <Input
        type={type}
        value={value}
        onChange={(e) => {
          clear();
          onChange(e.target.value);
        }}
        placeholder={placeholder}
        disabled={disabled}
        aria-label={ariaLabel}
        className={cn(
          "h-8 text-xs border-0 shadow-none rounded-none bg-transparent text-slate-900 caret-slate-900 focus-visible:ring-0 focus-visible:ring-offset-0 px-2.5 tabular-nums flex-1 min-w-0",
          cell && "px-1.5 max-md:h-11 disabled:opacity-100"
        )}
      />
      {unit && (
        <span className="px-2 h-8 flex items-center bg-slate-100/90 border-l border-slate-200 text-[10px] font-semibold text-slate-600 shrink-0 select-none">
          {unit}
        </span>
      )}
    </div>
  );
}

export function CompactSelect({
  value,
  onChange,
  options,
  placeholder = "Type or select...",
  disabled,
  fieldPath,
  ariaLabel,
  className,
  compact = false,
  cell = false,
  left = false,
}: {
  value: string;
  onChange: (val: string) => void;
  options: readonly ComboOption[];
  placeholder?: string;
  disabled?: boolean;
  fieldPath?: string;
  ariaLabel?: string;
  className?: string;
  compact?: boolean;
  /** Fills a table cell, which draws the border. */
  cell?: boolean;
  /** In a cell, starts the text at the left instead of the centre. */
  left?: boolean;
}) {
  const { isHighlighted, clear } = useOpdFieldHighlight(fieldPath);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const listboxId = React.useId();

  const [open, setOpen] = React.useState(false);
  const [hasTyped, setHasTyped] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(-1);
  const [popoverRect, setPopoverRect] = React.useState<{
    left: number;
    top: number;
    width: number;
    openUp: boolean;
  } | null>(null);

  const filtered = React.useMemo(
    () => filterComboOptions(options, value, !hasTyped),
    [options, value, hasTyped]
  );

  const hasExactMatch = React.useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return true;
    return filtered.some(
      (opt) =>
        opt.value.toLowerCase() === q || opt.label.toLowerCase() === q
    );
  }, [filtered, value]);

  const updatePos = React.useCallback(() => {
    const el = containerRef.current;
    if (!el || typeof window === "undefined") return;
    const r = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - r.bottom;
    const openUp = spaceBelow < 220 && r.top > 220;
    const width = Math.min(320, Math.max(r.width, 168));
    const clampedLeft = Math.min(
      Math.max(8, r.left),
      Math.max(8, window.innerWidth - width - 8)
    );
    setPopoverRect({
      left: clampedLeft,
      top: openUp ? r.top - 4 : r.bottom + 4,
      width,
      openUp,
    });
  }, []);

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

  React.useEffect(() => {
    if (!open || activeIndex < 0 || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `[data-combo-idx="${activeIndex}"]`
    );
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  const openMenu = (showAllOptions: boolean) => {
    if (disabled) return;
    setHasTyped(!showAllOptions);
    updatePos();
    setOpen(true);
    // Nothing is marked unless it is already the value, so Enter can never fill in a power or
    // an axis that the doctor did not choose with the arrow keys.
    setActiveIndex(
      value ? normalizeComboOptions(options).findIndex((o) => o.value === value) : -1
    );
  };

  const selectOption = (nextVal: string) => {
    clear();
    onChange(nextVal);
    setHasTyped(false);
    setOpen(false);
    setActiveIndex(-1);
  };

  return (
    <div
      ref={containerRef}
      className={cn(
        "relative inline-flex items-center w-full border border-slate-300/90 bg-white transition-colors hover:border-slate-400 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-500/15",
        compact ? "h-8 rounded-full shadow-none" : "h-8 rounded-md shadow-2xs",
        disabled && "bg-slate-50 border-slate-200 opacity-85",
        isHighlighted &&
          "ring-2 ring-indigo-400/40 border-indigo-400 bg-indigo-50/40",
        cell && ["group/combo", CELL_CLASS],
        cell && disabled && "opacity-100",
        cell && isHighlighted && "ring-inset bg-indigo-50/60",
        className
      )}
    >
      <input
        ref={inputRef}
        type="text"
        size={1}
        role="combobox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-autocomplete="list"
        aria-label={ariaLabel}
        autoComplete="off"
        data-eva-field={fieldPath}
        data-eva-highlighted={isHighlighted ? "true" : undefined}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        onFocus={() => {
          openMenu(true);
        }}
        onBlur={() => {
          window.setTimeout(() => {
            setOpen(false);
            setHasTyped(false);
            setActiveIndex(-1);
          }, 140);
        }}
        onChange={(e) => {
          clear();
          const next = e.target.value;
          onChange(next);
          setHasTyped(true);
          if (!disabled) {
            updatePos();
            setOpen(true);
            setActiveIndex(-1);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            if (!open) {
              openMenu(true);
              return;
            }
            if (filtered.length > 0) {
              setActiveIndex((prev) => (prev + 1) % filtered.length);
            }
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            if (!open) {
              openMenu(true);
              return;
            }
            if (filtered.length > 0) {
              setActiveIndex((prev) =>
                prev <= 0 ? filtered.length - 1 : prev - 1
              );
            }
          } else if (e.key === "Enter") {
            if (open && activeIndex >= 0 && filtered[activeIndex]) {
              e.preventDefault();
              selectOption(filtered[activeIndex].value);
            } else if (open) {
              setOpen(false);
            }
          } else if (e.key === "Escape") {
            if (open) {
              e.preventDefault();
              setOpen(false);
              setActiveIndex(-1);
            }
          } else if (e.key === "Tab") {
            setOpen(false);
            setActiveIndex(-1);
          }
        }}
        className={cn(
          "h-full w-full min-w-0 flex-1 bg-transparent text-xs text-slate-900 caret-slate-900 placeholder:text-slate-400 focus:outline-none disabled:cursor-not-allowed disabled:text-slate-500",
          compact ? "pl-2 pr-0.5 text-center" : "pl-2.5 pr-1",
          cell && "tabular-nums disabled:text-slate-800",
          cell && (left ? "pl-2 pr-5" : "px-1 text-center")
        )}
      />
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled}
        aria-label="Toggle suggestions"
        onMouseDown={(e) => {
          e.preventDefault();
          if (disabled) return;
          if (open) {
            setOpen(false);
          } else {
            inputRef.current?.focus();
            openMenu(true);
          }
        }}
        className={cn(
          "h-full flex items-center justify-center text-slate-400 hover:text-slate-600 disabled:cursor-not-allowed shrink-0 cursor-pointer",
          compact ? "px-1" : "px-1.5",
          cell &&
            "absolute right-0 top-0 px-0.5 opacity-0 group-hover/combo:opacity-100 disabled:hidden"
        )}
      >
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 transition-transform",
            open && "rotate-180 text-blue-600"
          )}
        />
      </button>

      {typeof document !== "undefined" &&
        open &&
        popoverRect &&
        (filtered.length > 0 || value.trim().length > 0) &&
        createPortal(
          <div
            ref={listRef}
            id={listboxId}
            role="listbox"
            onPointerDown={(e) => {
              e.stopPropagation();
            }}
            style={{
              position: "fixed",
              left: popoverRect.left,
              top: popoverRect.openUp ? undefined : popoverRect.top,
              bottom: popoverRect.openUp
                ? window.innerHeight - popoverRect.top
                : undefined,
              minWidth: popoverRect.width,
              maxWidth: 320,
              zIndex: 9999,
              pointerEvents: "auto",
            }}
            className="pointer-events-auto rounded-lg border border-slate-200 bg-white shadow-xl py-1 max-h-56 overflow-y-auto"
          >
            {filtered.map((opt, idx) => {
              const isSelected = value === opt.value;
              const isActive = idx === activeIndex;
              return (
                <button
                  key={`${opt.value}-${idx}`}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-combo-idx={idx}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    selectOption(opt.value);
                  }}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  className={cn(
                    "w-full text-left px-2.5 py-1.5 text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer",
                    isActive
                      ? "bg-blue-50 text-blue-800 font-semibold"
                      : isSelected
                        ? "bg-slate-50 text-blue-700 font-medium hover:bg-slate-100"
                        : "text-slate-700 hover:bg-slate-50"
                  )}
                >
                  <span className="truncate">{opt.label}</span>
                  {opt.label !== opt.value && (
                    <span className="text-[10px] font-mono text-slate-400 shrink-0">
                      {opt.value}
                    </span>
                  )}
                </button>
              );
            })}
            {value.trim() && !hasExactMatch && (
              <div className="px-2.5 py-1.5 text-[11px] text-slate-500 border-t border-slate-100 bg-slate-50/70">
                Custom entry:{" "}
                <span className="font-semibold text-slate-800">
                  &ldquo;{value.trim()}&rdquo;
                </span>
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  );
}

export function CompactTextarea({
  value,
  onChange,
  placeholder,
  disabled,
  rows = 2,
  fieldPath,
  ariaLabel,
  className,
  autoGrow,
  cell,
}: {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  disabled?: boolean;
  rows?: number;
  fieldPath?: string;
  ariaLabel?: string;
  className?: string;
  /** Starts at one line and grows with the text, so that an empty note takes no space. */
  autoGrow?: boolean;
  /** Fills a table cell, which draws the border. */
  cell?: boolean;
}) {
  const { isHighlighted, clear } = useOpdFieldHighlight(fieldPath);
  return (
    <textarea
      data-eva-field={fieldPath}
      data-eva-highlighted={isHighlighted ? "true" : undefined}
      value={value}
      onChange={(e) => {
        clear();
        onChange(e.target.value);
      }}
      placeholder={placeholder}
      disabled={disabled}
      rows={autoGrow ? 1 : rows}
      aria-label={ariaLabel}
      className={cn(
        "w-full rounded-md border border-slate-300/90 bg-white px-2.5 py-1.5 text-xs text-slate-900 caret-slate-900 shadow-2xs placeholder:text-slate-400 transition-colors hover:border-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15 disabled:bg-slate-50 disabled:border-slate-200",
        autoGrow && "block field-sizing-content min-h-8 max-md:min-h-11 max-h-60",
        cell &&
          "rounded-none border-0 shadow-none bg-transparent px-2 hover:bg-blue-50/40 focus:bg-white focus:ring-inset focus:ring-blue-500 disabled:bg-transparent disabled:text-slate-800",
        isHighlighted &&
          "ring-2 ring-indigo-400/40 border-indigo-400 bg-indigo-50/40",
        className
      )}
    />
  );
}

export function CompactCheckbox({
  label,
  checked,
  onChange,
  disabled,
  fieldPath,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  fieldPath?: string;
}) {
  const { isHighlighted, clear } = useOpdFieldHighlight(fieldPath);
  return (
    <label
      data-eva-field={fieldPath}
      data-eva-highlighted={isHighlighted ? "true" : undefined}
      className={cn(
        "inline-flex items-center gap-2 rounded-md text-xs font-semibold text-slate-700 cursor-pointer",
        isHighlighted && "ring-2 ring-indigo-400/40 bg-indigo-50/40"
      )}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => {
          clear();
          onChange(e.target.checked);
        }}
        disabled={disabled}
        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
      />
      <span>{label}</span>
    </label>
  );
}

export function SegmentedChoice({
  value,
  onChange,
  options,
  disabled,
  fieldPath,
  className,
}: {
  value: string;
  onChange: (val: string) => void;
  options: readonly string[];
  disabled?: boolean;
  fieldPath?: string;
  className?: string;
}) {
  const { isHighlighted, clear } = useOpdFieldHighlight(fieldPath);
  return (
    <div
      data-eva-field={fieldPath}
      data-eva-highlighted={isHighlighted ? "true" : undefined}
      className={cn(
        "inline-flex flex-wrap gap-1 rounded-lg bg-slate-100 p-0.5 border border-slate-300/80 transition-colors",
        isHighlighted &&
          "ring-2 ring-indigo-400/40 border-indigo-400 bg-indigo-50/40",
        className
      )}
    >
      {options.map((opt) => {
        const active = value === opt;
        return (
          <button
            key={opt}
            type="button"
            disabled={disabled}
            onClick={() => {
              clear();
              onChange(active ? "" : opt);
            }}
            className={cn(
              "px-2.5 py-1 rounded-md text-[11px] font-medium transition-all cursor-pointer disabled:cursor-not-allowed",
              active
                ? "bg-white text-blue-700 shadow-xs border border-blue-300 font-semibold"
                : "text-slate-600 hover:text-slate-900 border border-transparent"
            )}
          >
            {opt}
          </button>
        );
      })}
    </div>
  );
}

export function EyeColumnHeader({ eye }: { eye: "OD" | "OS" }) {
  return (
    <div className="flex items-center gap-2 pb-2 mb-2.5 border-b border-slate-200">
      <span
        className={cn(
          "px-2 py-0.5 rounded text-[10px] font-bold tracking-wide uppercase",
          eye === "OD"
            ? "bg-blue-50 text-blue-700 border border-blue-300/80"
            : "bg-indigo-50 text-indigo-700 border border-indigo-300/80"
        )}
      >
        {eye}
      </span>
      <span className="text-xs font-bold text-slate-800">
        {eye === "OD" ? "Right Eye (OD)" : "Left Eye (OS)"}
      </span>
    </div>
  );
}

export function AddRowButton({
  label = "Add Row",
  onClick,
  disabled,
}: {
  label?: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={onClick}
      disabled={disabled}
      className="h-7 text-[11px] gap-1 border-blue-300 bg-white text-blue-700 hover:bg-blue-50 font-semibold cursor-pointer shadow-2xs"
    >
      <Plus className="h-3 w-3" />
      {label}
    </Button>
  );
}

export function RemoveRowButton({
  onClick,
  disabled,
}: {
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title="Remove entry"
      className="p-1.5 rounded-md border border-transparent text-slate-400 hover:text-rose-600 hover:bg-rose-50 hover:border-rose-200 transition-colors cursor-pointer disabled:opacity-40"
    >
      <Trash2 className="h-3.5 w-3.5" />
    </button>
  );
}
export const SPH_SUGGESTIONS = [
  "Plano",
  "0.00",
  "-0.25",
  "-0.50",
  "-0.75",
  "-1.00",
  "-1.25",
  "-1.50",
  "-1.75",
  "-2.00",
  "-2.50",
  "-3.00",
  "-3.50",
  "-4.00",
  "-5.00",
  "-6.00",
  "+0.25",
  "+0.50",
  "+0.75",
  "+1.00",
  "+1.25",
  "+1.50",
  "+1.75",
  "+2.00",
  "+2.50",
  "+3.00",
] as const;

export const CYL_SUGGESTIONS = [
  "0.00",
  "-0.25",
  "-0.50",
  "-0.75",
  "-1.00",
  "-1.25",
  "-1.50",
  "-1.75",
  "-2.00",
  "-2.50",
  "-3.00",
  "-3.50",
  "-4.00",
  "+0.25",
  "+0.50",
  "+0.75",
  "+1.00",
  "+1.25",
  "+1.50",
  "+1.75",
  "+2.00",
  "+2.50",
  "+3.00",
  "+3.50",
  "+4.00",
] as const;

export const AXIS_SUGGESTIONS = [
  "180",
  "90",
  "10",
  "20",
  "30",
  "45",
  "60",
  "75",
  "80",
  "100",
  "110",
  "120",
  "135",
  "150",
  "160",
  "170",
] as const;

export const ADD_SUGGESTIONS = [
  "0.00",
  "+0.75",
  "+1.00",
  "+1.25",
  "+1.50",
  "+1.75",
  "+2.00",
  "+2.25",
  "+2.50",
  "+2.75",
  "+3.00",
] as const;

export const PRISM_SUGGESTIONS = [
  "0",
  "0.5 PD",
  "1 PD",
  "1.5 PD",
  "2 PD",
  "3 PD",
  "4 PD",
  "5 PD",
  "6 PD",
  "8 PD",
  "10 PD",
] as const;

export const BASE_SUGGESTIONS = ["Base Up", "Base Down", "Base In", "Base Out"] as const;
