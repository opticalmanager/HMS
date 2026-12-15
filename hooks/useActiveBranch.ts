"use client";

import * as React from "react";
import { useActiveOrganization } from "@/lib/auth-client";

export interface ActiveBranchState {
  id: string; // "all" or branch UUID
  name: string;
  branchCode: string;
}

const STORAGE_KEY_PREFIX = "hms_active_branch_id";
const STORAGE_META_PREFIX = "hms_active_branch_meta";
const LAST_ORG_KEY = "hms_last_active_org_id";

function resolveOrgId(orgId?: string | null): string | null {
  if (orgId) return orgId;
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(LAST_ORG_KEY);
}

function readStoredBranch(orgId?: string | null): ActiveBranchState | null {
  if (typeof window === "undefined") return null;
  const effectiveOrgId = resolveOrgId(orgId);
  const idKey = effectiveOrgId ? `${STORAGE_KEY_PREFIX}_${effectiveOrgId}` : STORAGE_KEY_PREFIX;
  const metaKey = effectiveOrgId ? `${STORAGE_META_PREFIX}_${effectiveOrgId}` : STORAGE_META_PREFIX;

  const storedId = window.localStorage.getItem(idKey);
  if (!storedId) return null;

  if (storedId === "all") {
    return { id: "all", name: "All Centres", branchCode: "ALL" };
  }

  try {
    const rawMeta = window.localStorage.getItem(metaKey);
    if (rawMeta) {
      const parsed = JSON.parse(rawMeta) as Partial<ActiveBranchState>;
      if (parsed.id === storedId && parsed.name) {
        return {
          id: parsed.id,
          name: parsed.name,
          branchCode: parsed.branchCode || "",
        };
      }
    }
  } catch {
    // Ignore malformed JSON
  }

  return { id: storedId, name: "Selected Centre", branchCode: "" };
}

export function useActiveBranch() {
  const { data: activeOrg } = useActiveOrganization();
  const orgId = activeOrg?.id ?? null;

  const [activeBranch, setActiveBranchState] = React.useState<ActiveBranchState | null>(() =>
    readStoredBranch(orgId)
  );

  React.useEffect(() => {
    if (orgId && typeof window !== "undefined") {
      window.localStorage.setItem(LAST_ORG_KEY, orgId);
    }
    const next = readStoredBranch(orgId);
    void Promise.resolve().then(() => setActiveBranchState(next));
  }, [orgId]);

  React.useEffect(() => {
    const handleBranchChanged = (event: Event) => {
      const custom = event as CustomEvent<ActiveBranchState | undefined>;
      if (custom.detail?.id) {
        setActiveBranchState({
          id: custom.detail.id,
          name: custom.detail.name || "Selected Centre",
          branchCode: custom.detail.branchCode || "",
        });
      } else {
        setActiveBranchState(readStoredBranch(orgId));
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key && e.key.startsWith(STORAGE_KEY_PREFIX)) {
        setActiveBranchState(readStoredBranch(orgId));
      }
    };

    window.addEventListener("hms-branch-changed", handleBranchChanged);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener("hms-branch-changed", handleBranchChanged);
      window.removeEventListener("storage", handleStorage);
    };
  }, [orgId]);

  const activeBranchId =
    activeBranch?.id && activeBranch.id !== "all" ? activeBranch.id : null;

  return {
    activeBranch,
    activeBranchId,
    isAllBranches: !activeBranch || activeBranch.id === "all",
  };
}
