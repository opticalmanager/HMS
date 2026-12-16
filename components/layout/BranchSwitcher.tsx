"use client";

import * as React from "react";
import { Building2, ChevronDown, Check, MapPin } from "lucide-react";
import { useActiveOrganization } from "@/lib/auth-client";
import { readSwrCache, writeSwrCache } from "@/lib/client-swr";

export interface BranchItem {
  id: string;
  name: string;
  branchCode: string;
  branchType?: "PRIMARY" | "OUTSTATION";
  isPrimary?: boolean;
  city?: string;
}

const STORAGE_KEY_PREFIX = "hms_active_branch_id";
const STORAGE_META_PREFIX = "hms_active_branch_meta";
const LAST_ORG_KEY = "hms_last_active_org_id";

const ALL_CENTRES_OPTION: BranchItem = {
  id: "all",
  name: "All Centres",
  branchCode: "ALL",
};

export function BranchSwitcher() {
  const { data: activeOrg } = useActiveOrganization();
  const [branches, setBranches] = React.useState<BranchItem[]>([]);
  const [dataScopeMode, setDataScopeMode] = React.useState<"ALL_BRANCHES" | "ASSIGNED_BRANCHES">("ALL_BRANCHES");
  const [selectedBranch, setSelectedBranch] = React.useState<BranchItem | null>(null);
  const [isOpen, setIsOpen] = React.useState(false);

  const effectiveOrgId =
    activeOrg?.id ??
    (typeof window !== "undefined" ? window.localStorage.getItem(LAST_ORG_KEY) : null);

  const storageKey = effectiveOrgId
    ? `${STORAGE_KEY_PREFIX}_${effectiveOrgId}`
    : STORAGE_KEY_PREFIX;
  const metaStorageKey = effectiveOrgId
    ? `${STORAGE_META_PREFIX}_${effectiveOrgId}`
    : STORAGE_META_PREFIX;

  React.useEffect(() => {
    if (activeOrg?.id && typeof window !== "undefined") {
      window.localStorage.setItem(LAST_ORG_KEY, activeOrg.id);
    }
  }, [activeOrg?.id]);

  const persistSelection = React.useCallback(
    (branch: BranchItem, dispatchEvent: boolean) => {
      if (typeof window === "undefined") return;
      window.localStorage.setItem(storageKey, branch.id);
      window.localStorage.setItem(
        metaStorageKey,
        JSON.stringify({
          id: branch.id,
          name: branch.name,
          branchCode: branch.branchCode,
        })
      );
      if (dispatchEvent) {
        window.dispatchEvent(new CustomEvent("hms-branch-changed", { detail: branch }));
      }
    },
    [storageKey, metaStorageKey]
  );

  const fetchActiveBranches = React.useCallback(async (key: string) => {
    const cacheKey = `branches:${key}`;
    const cached = readSwrCache<{
      branches: BranchItem[];
      dataScopeMode?: "ALL_BRANCHES" | "ASSIGNED_BRANCHES";
    }>(cacheKey, 10 * 60 * 1000);

    const applyBranchPayload = (
      list: BranchItem[],
      mode: "ALL_BRANCHES" | "ASSIGNED_BRANCHES",
      dispatchOnMismatch: boolean
    ) => {
      setDataScopeMode(mode);
      setBranches(list);
      const storedId =
        typeof window !== "undefined" ? window.localStorage.getItem(key) : null;
      if (storedId === "all" && mode === "ALL_BRANCHES" && list.length > 1) {
        setSelectedBranch(ALL_CENTRES_OPTION);
        return;
      }
      const match =
        list.find((b) => b.id === storedId) ||
        list.find((b) => b.isPrimary) ||
        list[0];
      setSelectedBranch(match);
      if (dispatchOnMismatch || !storedId || storedId !== match.id) {
        persistSelection(match, storedId !== match.id);
      }
    };

    if (cached?.branches && cached.branches.length > 0) {
      applyBranchPayload(cached.branches, cached.dataScopeMode || "ALL_BRANCHES", false);
    }

    try {
      const res = await fetch("/api/crm/branches?activeOnly=true");
      if (!res.ok) return;
      const data = await res.json();
      if (data.success && Array.isArray(data.branches) && data.branches.length > 0) {
        const mode: "ALL_BRANCHES" | "ASSIGNED_BRANCHES" =
          data.dataScopeMode === "ASSIGNED_BRANCHES" ? "ASSIGNED_BRANCHES" : "ALL_BRANCHES";
        writeSwrCache(cacheKey, { branches: data.branches, dataScopeMode: mode });
        applyBranchPayload(data.branches, mode, true);
      } else {
        setBranches([]);
        setSelectedBranch(null);
      }
    } catch {
      // Silently ignore when unauthenticated or offline
    }
  }, [persistSelection]);

  const branchesRef = React.useRef<BranchItem[]>(branches);
  React.useEffect(() => {
    branchesRef.current = branches;
  }, [branches]);

  React.useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await fetchActiveBranches(storageKey);
    };
    void run();

    const handleUpdated = () => {
      void fetchActiveBranches(storageKey);
    };
    window.addEventListener("hms-branches-updated", handleUpdated);
    const handleSetBranch = (e: Event) => {
      const targetId = (e as CustomEvent<{ branchId?: string }>).detail?.branchId;
      if (!targetId) return;
      if (targetId === "all" && dataScopeMode === "ALL_BRANCHES") {
        setSelectedBranch(ALL_CENTRES_OPTION);
        persistSelection(ALL_CENTRES_OPTION, true);
        return;
      }
      const match = branchesRef.current.find((b) => b.id === targetId);
      if (match) {
        setSelectedBranch(match);
        persistSelection(match, true);
      }
    };
    window.addEventListener("hms-set-branch", handleSetBranch);
    return () => {
      active = false;
      window.removeEventListener("hms-branches-updated", handleUpdated);
      window.removeEventListener("hms-set-branch", handleSetBranch);
    };
  }, [fetchActiveBranches, storageKey, dataScopeMode, persistSelection]);

  React.useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsOpen(false);
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [isOpen]);

  const handleSelect = (branch: BranchItem) => {
    setSelectedBranch(branch);
    setIsOpen(false);
    persistSelection(branch, true);
  };

  if (branches.length === 0 || !selectedBranch) {
    return null;
  }

  return (
    <div className="relative inline-block text-left">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-medium text-slate-700 transition-colors cursor-pointer"
        title="Switch Active Branch"
        aria-expanded={isOpen}
      >
        <MapPin className="h-3.5 w-3.5 text-blue-600 shrink-0" />
        <span className="truncate max-w-[78px] sm:max-w-[160px]">{selectedBranch.name}</span>
        <ChevronDown className="h-3 w-3 text-slate-400 shrink-0" />
      </button>

      {isOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)} />
          <div className="fixed left-2 right-2 top-12 sm:absolute sm:left-auto sm:right-0 sm:top-auto sm:mt-1 sm:w-72 rounded-lg border border-slate-200 bg-white py-1 shadow-xl z-50">
            <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 border-b border-slate-100 flex items-center gap-1.5">
              <Building2 className="h-3 w-3" />
              <span>Clinic Branches ({branches.length})</span>
            </div>
            <div className="max-h-60 overflow-y-auto py-1">
              {dataScopeMode === "ALL_BRANCHES" && branches.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleSelect(ALL_CENTRES_OPTION)}
                  className="flex items-center justify-between w-full px-3 py-2 text-xs text-left hover:bg-slate-50 text-slate-700 cursor-pointer border-b border-slate-100"
                >
                  <div className="min-w-0 pr-2">
                    <div className="font-semibold text-slate-900 truncate">All Centres (Clinic-Wide)</div>
                    <div className="text-[10px] text-slate-400 font-mono">Combined view across all branches</div>
                  </div>
                  {selectedBranch.id === "all" && <Check className="h-4 w-4 text-blue-600 shrink-0" />}
                </button>
              )}
              {branches.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => handleSelect(b)}
                  className="flex items-center justify-between w-full px-3 py-2 text-xs text-left hover:bg-slate-50 text-slate-700 cursor-pointer"
                >
                  <div className="min-w-0 pr-2">
                    <div className="font-medium text-slate-900 truncate">{b.name}</div>
                    <div className="text-[10px] text-slate-400 font-mono flex items-center gap-1.5">
                      <span>{b.branchCode}</span>
                      {b.branchType === "OUTSTATION" ? (
                        <span className="text-amber-600 font-sans font-semibold">• Outstation</span>
                      ) : b.isPrimary ? (
                        <span className="text-blue-600 font-sans font-semibold">• Primary</span>
                      ) : null}
                    </div>
                  </div>
                  {selectedBranch.id === b.id && <Check className="h-4 w-4 text-blue-600 shrink-0" />}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
