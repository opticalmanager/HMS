"use client";

import * as React from "react";
import {
  CheckCircle2,
  ChevronDown,
  ClipboardList,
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
}: OpdReasonSelectorProps) {
  const [addMenuOpen, setAddMenuOpen] = React.useState(false);
  const addMenuRef = React.useRef<HTMLDivElement | null>(null);

  const meta = OPD_WORKUP_META[selectedReason];
  const savedSet = React.useMemo(() => new Set(savedReasons), [savedReasons]);
  const dirtySet = React.useMemo(() => new Set(dirtyReasons), [dirtyReasons]);
  const addedSet = React.useMemo(() => new Set(addedPages), [addedPages]);

  const isCurrentSaved = savedSet.has(selectedReason);
  const isCurrentDirty = dirtySet.has(selectedReason);
  const isCurrentFinalized = statusByReason[selectedReason] === "FINALIZED";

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

  return (
    <div className="bg-white border border-slate-300/85 rounded-xl px-3.5 py-2.5 shadow-xs ring-1 ring-slate-900/[0.03] shrink-0">
      {/* Row 1: Active Sheet Title + Upper Action Controls (Rx, Bill, + Add Page, OPD Cause) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="h-7 w-7 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center shrink-0">
            <ClipboardList className="h-3.5 w-3.5 text-blue-600" />
          </div>
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            <span className="text-xs font-bold text-slate-900 tracking-tight truncate">
              {meta.label}
            </span>
            {appointmentTypeName && (
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200/90 hidden md:inline-flex shrink-0">
                Booked: {appointmentTypeName}
              </span>
            )}
            {isCurrentFinalized ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/90 px-2 py-0.5 rounded-full shrink-0">
                <Lock className="h-2.5 w-2.5" />
                Finalized
              </span>
            ) : isCurrentDirty ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200/90 px-2 py-0.5 rounded-full shrink-0">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                Unsaved
              </span>
            ) : isCurrentSaved ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/90 px-2 py-0.5 rounded-full shrink-0">
                <CheckCircle2 className="h-3 w-3" />
                Saved
              </span>
            ) : null}
          </div>
        </div>

        {/* Right Controls Cluster */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0 ml-auto">
          {onOpenPrescriptionModal && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenPrescriptionModal}
              className="h-8 px-2.5 text-xs font-semibold border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100/80 hover:text-indigo-800 gap-1.5 cursor-pointer shadow-2xs"
              title="Add or manage Patient Prescription (Rx)"
            >
              <Pill className="h-3.5 w-3.5 text-indigo-600" />
              <span>Prescription</span>
              {rxCount > 0 && (
                <span className="px-1.5 py-0 rounded-full bg-indigo-600 text-white text-[10px] font-mono leading-4">
                  {rxCount}
                </span>
              )}
            </Button>
          )}

          {onOpenBillingModal && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenBillingModal}
              className="h-8 px-2.5 text-xs font-semibold border-rose-200 bg-rose-50/70 text-rose-700 hover:bg-rose-100/80 hover:text-rose-800 gap-1.5 cursor-pointer shadow-2xs"
              title="Add or generate OPD Bill"
            >
              <Receipt className="h-3.5 w-3.5 text-rose-600" />
              <span>Bills</span>
              {billCount > 0 && (
                <span className="px-1.5 py-0 rounded-full bg-rose-600 text-white text-[10px] font-mono leading-4">
                  {billCount}
                </span>
              )}
            </Button>
          )}

          {(onOpenPrescriptionModal || onOpenBillingModal) && (
            <div className="h-5 w-px bg-slate-200 mx-0.5 hidden sm:block" />
          )}

          {/* + Add Medical Sheet Popover */}
          <div className="relative" ref={addMenuRef}>
            <button
              type="button"
              onClick={() => setAddMenuOpen((v) => !v)}
              aria-expanded={addMenuOpen}
              aria-haspopup="menu"
              className={`h-8 px-2.5 rounded-md border text-xs font-semibold inline-flex items-center gap-1 transition-all cursor-pointer shadow-2xs ${
                addMenuOpen
                  ? "bg-blue-600 text-white border-blue-600 ring-2 ring-blue-500/20"
                  : "bg-blue-50/90 text-blue-700 border-blue-200 hover:bg-blue-100 hover:border-blue-300"
              }`}
              title="Add another OPD medical page (e.g. General + Myopia) for this patient"
            >
              <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
              <span>Add Page</span>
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
                className="absolute right-0 mt-1.5 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white shadow-xl ring-1 ring-slate-900/5 p-1.5 z-50"
              >
                <div className="px-2.5 py-1.5 border-b border-slate-100 mb-1 flex items-center justify-between">
                  <div>
                    <div className="text-[11px] font-bold text-slate-900">
                      Add OPD Medical Page
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Combine multiple sheets (e.g. General + Myopia) without losing edits
                    </div>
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

          <div className="flex items-center gap-1.5 shrink-0">
            <label
              htmlFor="opd-workup-reason-select"
              className="text-[11px] font-semibold text-slate-500 hidden xl:inline"
            >
              OPD Cause:
            </label>
            <select
              id="opd-workup-reason-select"
              value={selectedReason}
              onChange={(e) => onSelectReason(e.target.value as OpdWorkupReason)}
              className="h-8 rounded-md border border-slate-300/90 bg-slate-50/80 hover:bg-white hover:border-slate-400 px-2.5 text-xs font-semibold text-slate-800 shadow-2xs focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15 cursor-pointer transition-colors"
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
      </div>

      {/* Row 2: Active Multi-Page Switcher Tabs Strip */}
      <div className="mt-2 pt-2 border-t border-slate-200/75 flex items-center gap-1.5 overflow-x-auto scrollbar-none">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 shrink-0 pr-1">
          Added Pages ({addedPages.length}):
        </span>

        {addedPages.map((reason) => {
          const tabMeta = OPD_WORKUP_META[reason];
          const isActive = reason === selectedReason;
          const isTabSaved = savedSet.has(reason);
          const isTabDirty = dirtySet.has(reason);
          const isTabFinalized = statusByReason[reason] === "FINALIZED";
          const canClose =
            Boolean(onRemovePage) &&
            addedPages.length > 1 &&
            !isTabFinalized &&
            !isTabSaved;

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
              className={`group inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer shrink-0 select-none ${
                isActive
                  ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                  : "bg-slate-50/90 text-slate-700 border-slate-200 hover:bg-white hover:border-slate-300 hover:text-slate-900"
              }`}
              title={`${tabMeta.label}${
                isTabFinalized
                  ? " (Finalized)"
                  : isTabDirty
                  ? " (Unsaved changes preserved)"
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

        <button
          type="button"
          onClick={() => setAddMenuOpen(true)}
          className="inline-flex items-center gap-1 h-7 px-2 rounded-lg border border-dashed border-slate-300 text-[11px] font-semibold text-slate-500 hover:text-blue-700 hover:border-blue-300 hover:bg-blue-50/50 transition-colors cursor-pointer shrink-0"
          title="Add another medical page"
        >
          <Plus className="h-3 w-3" />
          <span className="hidden sm:inline">Add</span>
        </button>
      </div>
    </div>
  );
}
