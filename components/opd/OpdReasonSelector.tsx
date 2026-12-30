"use client";

import * as React from "react";
import {
  CheckCircle2,
  ChevronDown,
  Lock,
  Pill,
  Plus,
  Receipt,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  OPD_WORKUP_REASONS,
  OPD_WORKUP_META,
  type OpdWorkupReason,
} from "@/lib/validations/opd-workup";

export type OpdExtraTab = "rx" | "bill";

interface OpdReasonSelectorProps {
  selectedReason: OpdWorkupReason;
  addedPages: OpdWorkupReason[];
  onSelectReason: (reason: OpdWorkupReason) => void;
  onAddPage: (reason: OpdWorkupReason) => void;
  onRemovePage?: (reason: OpdWorkupReason) => void;
  savedReasons?: OpdWorkupReason[];
  dirtyReasons?: OpdWorkupReason[];
  statusByReason?: Partial<Record<OpdWorkupReason, "DRAFT" | "FINALIZED">>;
  appointmentTypeName?: string | null;
  onOpenPrescriptionModal?: () => void;
  onOpenBillingModal?: () => void;
  rxCount?: number;
  billCount?: number;
  /**
   * Set where the prescription and the bill are tabs next to the forms, instead of buttons
   * that open their own page. Null while one of the forms is shown.
   */
  openTab?: OpdExtraTab | null;
}

export function OpdReasonSelector({
  selectedReason,
  addedPages,
  onSelectReason,
  onAddPage,
  onRemovePage,
  savedReasons = [],
  dirtyReasons = [],
  statusByReason = {},
  appointmentTypeName,
  onOpenPrescriptionModal,
  onOpenBillingModal,
  rxCount = 0,
  billCount = 0,
  openTab,
}: OpdReasonSelectorProps) {
  const extraTabs =
    openTab === undefined
      ? []
      : [
          {
            key: "rx" as const,
            label: "Prescription",
            icon: Pill,
            count: rxCount,
            open: onOpenPrescriptionModal,
          },
          {
            key: "bill" as const,
            label: "Bill",
            icon: Receipt,
            count: billCount,
            open: onOpenBillingModal,
          },
        ].filter((tab) => tab.open);
  const [addMenuOpen, setAddMenuOpen] = React.useState(false);
  const addMenuRef = React.useRef<HTMLDivElement | null>(null);

  const meta = OPD_WORKUP_META[selectedReason];
  const savedSet = React.useMemo(() => new Set(savedReasons), [savedReasons]);
  const dirtySet = React.useMemo(() => new Set(dirtyReasons), [dirtyReasons]);
  const addedSet = React.useMemo(() => new Set(addedPages), [addedPages]);

  React.useEffect(() => {
    if (!addMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) {
        setAddMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAddMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [addMenuOpen]);

  const handleTablistKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const tabs = [
      ...addedPages.map((reason) => ({ key: reason, open: () => onSelectReason(reason) })),
      ...extraTabs,
    ];
    const idx = tabs.findIndex((tab) => tab.key === (openTab ?? selectedReason));
    if (idx === -1) return;
    e.preventDefault();
    tabs[(idx + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length].open?.();
  };

  return (
    <div className="bg-white border border-slate-300/85 rounded-xl px-2.5 py-1.5 shadow-xs ring-1 ring-slate-900/[0.03] shrink-0">
      {/* Single-row toolbar: Added Pages tabs + Add Page (+) + Rx/Bills */}
      <div className="flex items-center gap-2 min-w-0">
        {/* Left: Active Multi-Page Switcher Tabs Strip (scrolls horizontally) */}
        <div
          role="tablist"
          aria-label={`OPD medical pages — ${meta.label}`}
          onKeyDown={handleTablistKeyDown}
          className="flex items-center gap-1.5 overflow-x-auto scrollbar-none min-w-0 shrink"
        >
          {addedPages.map((reason) => {
            const tabMeta = OPD_WORKUP_META[reason];
            const isActive = !openTab && reason === selectedReason;
            const isTabSaved = savedSet.has(reason);
            const isTabDirty = dirtySet.has(reason);
            const isTabFinalized = statusByReason[reason] === "FINALIZED";
            const canClose =
              Boolean(onRemovePage) &&
              addedPages.length > 1 &&
              !isTabFinalized;

            return (
              <div
                key={reason}
                role="tab"
                tabIndex={0}
                aria-selected={isActive}
                onClick={() => onSelectReason(reason)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectReason(reason);
                  }
                }}
                className={`group inline-flex items-center gap-1.5 h-7 pointer-coarse:h-11 px-2.5 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer shrink-0 select-none ${
                  isActive
                    ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                    : "bg-slate-50/90 text-slate-700 border-slate-200 hover:bg-white hover:border-slate-300 hover:text-slate-900"
                }`}
                title={`${tabMeta.label}${
                  isTabFinalized
                    ? " (Finalized)"
                    : isTabDirty
                    ? " (Not saved yet)"
                    : isTabSaved
                    ? " (Saved)"
                    : ""
                }`}
              >
                {isTabFinalized ? (
                  <Lock
                    className={`h-2.5 w-2.5 shrink-0 ${
                      isActive ? "text-blue-100" : "text-emerald-600"
                    }`}
                  />
                ) : isTabDirty ? (
                  <span
                    className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                      isActive ? "bg-amber-300" : "bg-amber-500"
                    }`}
                  />
                ) : isTabSaved ? (
                  <CheckCircle2
                    className={`h-3 w-3 shrink-0 ${
                      isActive ? "text-emerald-200" : "text-emerald-600"
                    }`}
                  />
                ) : (
                  <span
                    className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                      isActive ? "bg-blue-200" : "bg-slate-400"
                    }`}
                  />
                )}

                <span className="truncate max-w-[160px]">{tabMeta.shortLabel}</span>

                {canClose && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemovePage?.(reason);
                    }}
                    className={`p-0.5 rounded transition-colors cursor-pointer ${
                      isActive
                        ? "text-blue-100 hover:text-white hover:bg-blue-500/70"
                        : "text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                    }`}
                    title={`Remove ${tabMeta.shortLabel} tab`}
                    aria-label={`Remove ${tabMeta.shortLabel}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
          {extraTabs.map(({ key, label, icon: Icon, count, open }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={openTab === key}
              onClick={open}
              className={`inline-flex items-center gap-1.5 h-7 pointer-coarse:h-11 px-2.5 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer shrink-0 select-none ${
                openTab === key
                  ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                  : "bg-slate-50/90 text-slate-700 border-slate-200 hover:bg-white hover:border-slate-300 hover:text-slate-900"
              }`}
              title={count > 0 ? `${label} (${count} saved for this patient)` : label}
            >
              <Icon className="h-3 w-3 shrink-0" />
              {label}
            </button>
          ))}
        </div>

        {/* + Add Medical Sheet Popover (outside the scroll container so the menu is never clipped) */}
        <div className="relative shrink-0" ref={addMenuRef}>
          <button
            type="button"
            onClick={() => setAddMenuOpen((v) => !v)}
            aria-expanded={addMenuOpen}
            aria-haspopup="menu"
            className={`inline-flex items-center gap-1 h-7 px-2 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer shrink-0 ${
              addMenuOpen
                ? "bg-blue-600 text-white border-blue-600 ring-2 ring-blue-500/20"
                : "border-dashed border-slate-300 text-slate-500 hover:text-blue-700 hover:border-blue-300 hover:bg-blue-50/50"
            }`}
            title="Add another OPD medical page (e.g. General + Myopia) for this patient"
          >
            <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
            <span className="hidden sm:inline">Add Page</span>
            <ChevronDown
              className={`h-3 w-3 opacity-80 transition-transform ${
                addMenuOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          {addMenuOpen && (
            <div
              role="menu"
              aria-label="OPD Medical Pages"
              className="absolute left-0 mt-1.5 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white shadow-xl ring-1 ring-slate-900/5 p-1.5 z-50"
            >
              <div className="px-2.5 py-2 border-b border-slate-100 mb-1 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-bold text-slate-900">
                    Add OPD Medical Page
                  </div>
                  {appointmentTypeName && (
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200/90 shrink-0">
                      Booked: {appointmentTypeName}
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-slate-500">
                  Combine multiple sheets (e.g. General + Myopia) without losing edits
                </div>
                <div className="flex items-center gap-1.5 pt-0.5">
                  <label
                    htmlFor="opd-workup-reason-select"
                    className="text-[11px] font-semibold text-slate-500 shrink-0"
                  >
                    OPD Cause:
                  </label>
                  <select
                    id="opd-workup-reason-select"
                    value={selectedReason}
                    onChange={(e) => {
                      onSelectReason(e.target.value as OpdWorkupReason);
                      setAddMenuOpen(false);
                    }}
                    className="h-7 flex-1 min-w-0 rounded-md border border-slate-300/90 bg-slate-50/80 hover:bg-white hover:border-slate-400 px-2 text-[11px] font-semibold text-slate-800 shadow-2xs focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15 cursor-pointer transition-colors"
                  >
                    {OPD_WORKUP_REASONS.map((reason) => (
                      <option key={reason} value={reason}>
                        {OPD_WORKUP_META[reason].label}
                        {savedSet.has(reason)
                          ? " ✓"
                          : addedSet.has(reason)
                          ? " •"
                          : ""}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-0.5 max-h-72 overflow-y-auto">
                {OPD_WORKUP_REASONS.map((reason) => {
                  const itemMeta = OPD_WORKUP_META[reason];
                  const isAlreadyAdded = addedSet.has(reason);
                  const isItemSaved = savedSet.has(reason);
                  const isItemDirty = dirtySet.has(reason);
                  const isActive = selectedReason === reason;

                  return (
                    <button
                      key={reason}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onAddPage(reason);
                        setAddMenuOpen(false);
                      }}
                      className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors flex items-start justify-between gap-2 cursor-pointer ${
                        isActive
                          ? "bg-blue-50/90 border border-blue-200/80"
                          : "hover:bg-slate-50 border border-transparent"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                          <span className="truncate">{itemMeta.label}</span>
                        </div>
                        <div className="text-[10px] text-slate-500 line-clamp-1 mt-0.5">
                          {itemMeta.description}
                        </div>
                      </div>

                      <div className="shrink-0 mt-0.5">
                        {isItemSaved ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-full">
                            <CheckCircle2 className="h-2.5 w-2.5" />
                            Saved
                          </span>
                        ) : isAlreadyAdded ? (
                          <span
                            className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full border ${
                              isItemDirty
                                ? "text-amber-700 bg-amber-50 border-amber-200"
                                : "text-blue-700 bg-blue-50 border-blue-200"
                            }`}
                          >
                            {isItemDirty ? "Editing" : "Added"}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-blue-700 bg-white border border-blue-200 px-1.5 py-0.5 rounded-full">
                            <Plus className="h-2.5 w-2.5" />
                            Add
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right: Quick Rx / Bills */}
        <div className="flex items-center gap-1.5 shrink-0 ml-auto">
          {openTab === undefined && onOpenPrescriptionModal && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenPrescriptionModal}
              className="h-8 px-2.5 text-xs font-semibold border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100/80 hover:text-indigo-800 gap-1.5 cursor-pointer shadow-2xs"
              title="Add or manage Patient Prescription (Rx)"
              aria-label={`Prescription${rxCount > 0 ? ` (${rxCount})` : ""}`}
            >
              <Pill className="h-3.5 w-3.5 text-indigo-600" />
              <span className="hidden xl:inline">Prescription</span>
              {rxCount > 0 && (
                <span className="px-1.5 py-0 rounded-full bg-indigo-600 text-white text-[10px] font-mono leading-4">
                  {rxCount}
                </span>
              )}
            </Button>
          )}

          {openTab === undefined && onOpenBillingModal && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenBillingModal}
              className="h-8 px-2.5 text-xs font-semibold border-rose-200 bg-rose-50/70 text-rose-700 hover:bg-rose-100/80 hover:text-rose-800 gap-1.5 cursor-pointer shadow-2xs"
              title="Add or generate OPD Bill"
              aria-label={`Bills${billCount > 0 ? ` (${billCount})` : ""}`}
            >
              <Receipt className="h-3.5 w-3.5 text-rose-600" />
              <span className="hidden xl:inline">Bills</span>
              {billCount > 0 && (
                <span className="px-1.5 py-0 rounded-full bg-rose-600 text-white text-[10px] font-mono leading-4">
                  {billCount}
                </span>
              )}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}