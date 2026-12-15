"use client";

import * as React from "react";
import { Calendar } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface DateInputDDMMYYYYProps {
  value: string; // YYYY-MM-DD
  onChange: (isoDate: string) => void;
  min?: string; // YYYY-MM-DD
  max?: string; // YYYY-MM-DD
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  id?: string;
  required?: boolean;
}

export function formatIsoToDDMMYYYY(iso: string): string {
  if (!iso) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return iso;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function parseDDMMYYYYToIso(text: string): string | null {
  const cleaned = text.trim();
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(cleaned);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900 || year > 2100) {
    return null;
  }
  const dt = new Date(year, month - 1, day);
  if (
    dt.getFullYear() !== year ||
    dt.getMonth() !== month - 1 ||
    dt.getDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function DateInputDDMMYYYY({
  value,
  onChange,
  min,
  max,
  disabled,
  className,
  placeholder = "dd/mm/yyyy",
  id,
  required,
}: DateInputDDMMYYYYProps) {
  const [text, setText] = React.useState<string>(() => formatIsoToDDMMYYYY(value));
  const [prevValue, setPrevValue] = React.useState<string>(value);
  const nativePickerRef = React.useRef<HTMLInputElement | null>(null);

  if (value !== prevValue) {
    setPrevValue(value);
    setText(formatIsoToDDMMYYYY(value));
  }

  const applyIsoIfInBounds = (iso: string): boolean => {
    if (min && iso < min) return false;
    if (max && iso > max) return false;
    onChange(iso);
    return true;
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    // Auto-insert slashes when typing digits cleanly
    const digitsOnly = raw.replace(/[^\d]/g, "");
    let formatted = raw;
    if (/^[\d/]*$/.test(raw)) {
      if (digitsOnly.length <= 2) {
        formatted = digitsOnly;
      } else if (digitsOnly.length <= 4) {
        formatted = `${digitsOnly.slice(0, 2)}/${digitsOnly.slice(2)}`;
      } else {
        formatted = `${digitsOnly.slice(0, 2)}/${digitsOnly.slice(2, 4)}/${digitsOnly.slice(4, 8)}`;
      }
    }
    setText(formatted);

    const parsed = parseDDMMYYYYToIso(formatted);
    if (parsed) {
      applyIsoIfInBounds(parsed);
    }
  };

  const handleBlur = () => {
    const parsed = parseDDMMYYYYToIso(text);
    if (parsed && applyIsoIfInBounds(parsed)) {
      setText(formatIsoToDDMMYYYY(parsed));
    } else {
      setText(formatIsoToDDMMYYYY(value));
    }
  };

  const openNativePicker = () => {
    const el = nativePickerRef.current;
    if (!el || disabled) return;
    if (typeof (el as HTMLInputElement & { showPicker?: () => void }).showPicker === "function") {
      try {
        (el as HTMLInputElement & { showPicker: () => void }).showPicker();
        return;
      } catch {
        // Fallback to focus/click
      }
    }
    el.focus();
    el.click();
  };

  return (
    <div className="relative flex items-center">
      <Input
        id={id}
        type="text"
        inputMode="numeric"
        value={text}
        onChange={handleTextChange}
        onBlur={handleBlur}
        placeholder={placeholder}
        disabled={disabled}
        required={required}
        maxLength={10}
        className={cn("pr-8 font-mono", className)}
      />
      <button
        type="button"
        onClick={openNativePicker}
        disabled={disabled}
        tabIndex={-1}
        aria-label="Open calendar date picker"
        className="absolute right-2 text-slate-400 hover:text-slate-700 disabled:opacity-40 cursor-pointer"
      >
        <Calendar className="h-3.5 w-3.5" />
      </button>
      <input
        ref={nativePickerRef}
        type="date"
        value={value}
        min={min}
        max={max}
        disabled={disabled}
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const nextIso = e.target.value;
          if (nextIso) {
            onChange(nextIso);
            setText(formatIsoToDDMMYYYY(nextIso));
          }
        }}
        className="sr-only"
      />
    </div>
  );
}
