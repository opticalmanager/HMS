"use client";

import * as React from "react";
import { AtSign, Send, X } from "lucide-react";
import { readSwrCache, fetchWithSwr } from "@/lib/client-swr";
import { cn } from "@/lib/utils";
import type { StaffMentionOption } from "@/app/api/crm/staff/mentions/route";
export type { StaffMentionOption };

interface StaffMentionInputProps {
  value: string;
  onChange: (nextValue: string, mentionedStaff: StaffMentionOption[]) => void;
  placeholder?: string;
  multiline?: boolean;
  rows?: number;
  className?: string;
  disabled?: boolean;
  onQuickNotify?: (mentionedStaff: StaffMentionOption[]) => Promise<void> | void;
  quickNotifyLabel?: string;
  /** Hide the helper tip row when no staff are tagged (for compact inline toolbars). */
  compact?: boolean;
}

const ROLE_BADGE: Record<string, string> = {
  owner: "bg-indigo-50 text-indigo-700 border-indigo-200",
  admin: "bg-sky-50 text-sky-700 border-sky-200",
  branch_incharge: "bg-violet-50 text-violet-700 border-violet-200",
  doctor: "bg-emerald-50 text-emerald-700 border-emerald-200",
  receptionist: "bg-amber-50 text-amber-700 border-amber-200",
};

export function extractMentionedStaff(
  text: string,
  catalog: StaffMentionOption[]
): StaffMentionOption[] {
  if (!text || catalog.length === 0) return [];
  const lower = text.toLowerCase();
  const matched: StaffMentionOption[] = [];
  for (const person of catalog) {
    const token = `@${person.name.toLowerCase()}`;
    if (lower.includes(token)) {
      matched.push(person);
    }
  }
  return matched;
}

export function StaffMentionInput({
  value,
  onChange,
  placeholder = "Type remarks or @tag staff member...",
  multiline = false,
  rows = 2,
  className,
  disabled = false,
  onQuickNotify,
  quickNotifyLabel = "Send Tag Alert",
  compact = false,
}: StaffMentionInputProps) {
  const [staffCatalog, setStaffCatalog] = React.useState<StaffMentionOption[]>([]);
  const [mentionQuery, setMentionQuery] = React.useState<string | null>(null);
  const [mentionStartIndex, setMentionStartIndex] = React.useState<number>(-1);
  const [highlightedIndex, setHighlightedIndex] = React.useState<number>(0);
  const [sendingQuick, setSendingQuick] = React.useState(false);

  const inputRef = React.useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  React.useEffect(() => {
    let active = true;
    const cacheKey = "staff:mentions:catalog";

    void Promise.resolve().then(() => {
      if (!active) return;
      const cached = readSwrCache<StaffMentionOption[]>(cacheKey, 5 * 60 * 1000);
      if (cached) setStaffCatalog(cached);
    });

    void fetchWithSwr<StaffMentionOption[]>(cacheKey, async () => {
      const res = await fetch("/api/crm/staff/mentions");
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      return data?.success && Array.isArray(data.staff) ? data.staff : null;
    }).then((list) => {
      if (active && list) setStaffCatalog(list);
    });

    return () => {
      active = false;
    };
  }, []);

  const suggestions = React.useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.trim().toLowerCase();
    return staffCatalog
      .filter((s) => {
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          s.role.toLowerCase().includes(q) ||
          (s.designation || "").toLowerCase().includes(q) ||
          (s.department || "").toLowerCase().includes(q)
        );
      })
      .slice(0, 7);
  }, [mentionQuery, staffCatalog]);

  const activeMentions = React.useMemo(
    () => extractMentionedStaff(value, staffCatalog),
    [value, staffCatalog]
  );

  const updateMentionTrigger = (nextText: string, caretPos: number | null) => {
    const pos = caretPos ?? nextText.length;
    const beforeCaret = nextText.slice(0, pos);
    const match = /(?:^|\s)@([^\s@]*)$/.exec(beforeCaret);
    if (match) {
      const query = match[1] ?? "";
      const atIdx = beforeCaret.lastIndexOf("@");
      setMentionQuery(query);
      setMentionStartIndex(atIdx);
      setHighlightedIndex(0);
    } else {
      setMentionQuery(null);
      setMentionStartIndex(-1);
    }
  };

  const handleTextChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    const nextText = e.target.value;
    updateMentionTrigger(nextText, e.target.selectionStart);
    onChange(nextText, extractMentionedStaff(nextText, staffCatalog));
  };

  const insertMention = (person: StaffMentionOption) => {
    if (mentionStartIndex < 0) return;
    const el = inputRef.current;
    const caret = el?.selectionStart ?? value.length;
    const before = value.slice(0, mentionStartIndex);
    const after = value.slice(caret);
    const token = `@${person.name} `;
    const nextText = `${before}${token}${after}`;
    setMentionQuery(null);
    setMentionStartIndex(-1);
    onChange(nextText, extractMentionedStaff(nextText, staffCatalog));

    window.setTimeout(() => {
      if (inputRef.current) {
        const nextCaret = before.length + token.length;
        inputRef.current.focus();
        inputRef.current.setSelectionRange(nextCaret, nextCaret);
      }
    }, 0);
  };

  const removeMentionChip = (person: StaffMentionOption) => {
    const escaped = person.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const nextText = value
      .replace(new RegExp(`@${escaped}\\s?`, "gi"), "")
      .replace(/\s{2,}/g, " ")
      .trimStart();
    onChange(nextText, extractMentionedStaff(nextText, staffCatalog));
  };

  const handleKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    if (mentionQuery === null || suggestions.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length);
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      const chosen = suggestions[highlightedIndex] || suggestions[0];
      if (chosen) insertMention(chosen);
    } else if (e.key === "Escape") {
      setMentionQuery(null);
      setMentionStartIndex(-1);
    }
  };

  const handleQuickSend = async () => {
    if (!onQuickNotify || activeMentions.length === 0 || sendingQuick) return;
    setSendingQuick(true);
    try {
      await onQuickNotify(activeMentions);
    } finally {
      setSendingQuick(false);
    }
  };

  const sharedProps = {
    value,
    onChange: handleTextChange,
    onKeyDown: handleKeyDown,
    onBlur: () => {
      window.setTimeout(() => {
        setMentionQuery(null);
      }, 150);
    },
    placeholder,
    disabled,
    className: cn(
      "w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 disabled:opacity-50",
      className
    ),
  };

  return (
    <div className="relative space-y-1.5">
      {multiline ? (
        <textarea
          ref={inputRef as React.RefObject<HTMLTextAreaElement>}
          rows={rows}
          {...sharedProps}
        />
      ) : (
        <input
          ref={inputRef as React.RefObject<HTMLInputElement>}
          type="text"
          {...sharedProps}
        />
      )}

      {mentionQuery !== null && (
        <div className="absolute left-0 right-0 bottom-full mb-1 z-50 rounded-lg border border-slate-200 bg-white shadow-xl overflow-hidden max-h-56 overflow-y-auto">
          <div className="px-2.5 py-1 bg-slate-50 border-b border-slate-100 text-[10px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1">
            <AtSign className="h-3 w-3 text-blue-600" />
            <span>Tag Clinic Staff Member</span>
          </div>
          {suggestions.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-slate-400">
              No matching staff members found
            </div>
          ) : (
            suggestions.map((person, idx) => (
              <button
                key={person.userId}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  insertMention(person);
                }}
                className={cn(
                  "w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer",
                  idx === highlightedIndex ? "bg-blue-50 text-blue-900" : "hover:bg-slate-50 text-slate-800"
                )}
              >
                <div className="min-w-0">
                  <div className="font-semibold truncate">{person.name}</div>
                  {(person.designation || person.department) && (
                    <div className="text-[10px] text-slate-500 truncate">
                      {[person.designation, person.department].filter(Boolean).join(" · ")}
                    </div>
                  )}
                </div>
                <span
                  className={cn(
                    "px-1.5 py-0.5 rounded border text-[10px] font-semibold capitalize shrink-0",
                    ROLE_BADGE[person.role] || "bg-slate-100 text-slate-700 border-slate-200"
                  )}
                >
                  {person.role.replace("_", " ")}
                </span>
              </button>
            ))
          )}
        </div>
      )}

      {(!compact || activeMentions.length > 0) && (activeMentions.length > 0 || !disabled) && (
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1">
            {activeMentions.length > 0 ? (
              activeMentions.map((m) => (
                <span
                  key={m.userId}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-[10px] font-semibold"
                >
                  <span>@{m.name}</span>
                  <button
                    type="button"
                    onClick={() => removeMentionChip(m)}
                    className="hover:text-blue-900 cursor-pointer"
                    title="Remove tag"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </span>
              ))
            ) : (
              <span className="text-[10px] text-slate-400">
                Tip: Type <span className="font-mono font-semibold text-slate-500">@</span> to tag &amp; notify any staff member
              </span>
            )}
          </div>

          {onQuickNotify && activeMentions.length > 0 && (
            <button
              type="button"
              onClick={() => void handleQuickSend()}
              disabled={sendingQuick}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 text-[10px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              <Send className="h-2.5 w-2.5" />
              <span>{sendingQuick ? "Sending..." : quickNotifyLabel}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
