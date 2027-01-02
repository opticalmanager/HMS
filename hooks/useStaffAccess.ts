"use client";

import * as React from "react";
import { useSession } from "@/lib/auth-client";
import { readSwrCache, writeSwrCache, fetchWithSwr, invalidateSwrCache } from "@/lib/client-swr";
import type { StaffOperationalControls } from "@/db/schema/staff";

export interface StaffAccessSnapshot {
  clinicId?: string;
  userId?: string;
  role: string;
  allowedPages: string[];
  dataScopeMode: "ALL_BRANCHES" | "ASSIGNED_BRANCHES";
  allowedBranchIds: string[];
  canAccessAllClinicPatients: boolean;
  controls: Partial<StaffOperationalControls>;
}

export interface InitialStaffAccess {
  clinicId?: string;
  userId?: string;
  displayName?: string | null;
  role: string;
  allowedPages: string[];
  dataScopeMode?: "ALL_BRANCHES" | "ASSIGNED_BRANCHES";
  allowedBranchIds?: string[];
  canAccessAllClinicPatients?: boolean;
  controls?: Partial<StaffOperationalControls>;
}

const LAST_USER_KEY = "hms_last_active_user_id";

export function useStaffAccess(initialAccess?: InitialStaffAccess | null) {
  const { data: session } = useSession();
  const resolvedUserId =
    session?.user?.id ||
    (typeof window !== "undefined" ? window.localStorage.getItem(LAST_USER_KEY) : null) ||
    "anon";
  const cacheKey = `me:access:${resolvedUserId}`;

  React.useEffect(() => {
    if (session?.user?.id && typeof window !== "undefined") {
      window.localStorage.setItem(LAST_USER_KEY, session.user.id);
    }
  }, [session?.user?.id]);

  const [access, setAccess] = React.useState<StaffAccessSnapshot | null>(() => {
    if (!initialAccess) return null;
    return {
      clinicId: initialAccess.clinicId,
      userId: initialAccess.userId,
      role: initialAccess.role,
      allowedPages: initialAccess.allowedPages,
      dataScopeMode: initialAccess.dataScopeMode ?? "ALL_BRANCHES",
      allowedBranchIds: initialAccess.allowedBranchIds ?? [],
      canAccessAllClinicPatients: initialAccess.canAccessAllClinicPatients ?? true,
      controls: initialAccess.controls ?? {},
    };
  });
  const [loading, setLoading] = React.useState(!initialAccess);

  const loadAccess = React.useCallback(
    async (forceRefresh = false) => {
      if (forceRefresh) {
        invalidateSwrCache("me:access:");
      } else {
        const cached = readSwrCache<StaffAccessSnapshot>(cacheKey, 5 * 60 * 1000);
        if (cached) {
          setAccess(cached);
          setLoading(false);
        }
      }

      const fresh = await fetchWithSwr<StaffAccessSnapshot>(cacheKey, async () => {
        const res = await fetch("/api/crm/me/access");
        if (!res.ok) return null;
        const data = await res.json().catch(() => null);
        if (!data?.success) return null;
        return {
          clinicId: data.clinicId,
          userId: data.userId,
          role: String(data.role || ""),
          allowedPages: Array.isArray(data.allowedPages) ? data.allowedPages : [],
          dataScopeMode:
            data.dataScopeMode === "ASSIGNED_BRANCHES"
              ? "ASSIGNED_BRANCHES"
              : "ALL_BRANCHES",
          allowedBranchIds: Array.isArray(data.allowedBranchIds) ? data.allowedBranchIds : [],
          canAccessAllClinicPatients: Boolean(data.canAccessAllClinicPatients ?? true),
          controls: data.controls || {},
        };
      });

      if (fresh) {
        setAccess(fresh);
      }
      setLoading(false);
    },
    [cacheKey]
  );

  React.useEffect(() => {
    let active = true;
    // Seed SWR cache from fresh SSR initialAccess and skip redundant mount fetch
    if (initialAccess) {
      writeSwrCache(cacheKey, {
        clinicId: initialAccess.clinicId,
        userId: initialAccess.userId,
        role: initialAccess.role,
        allowedPages: initialAccess.allowedPages,
        dataScopeMode: initialAccess.dataScopeMode ?? "ALL_BRANCHES",
        allowedBranchIds: initialAccess.allowedBranchIds ?? [],
        canAccessAllClinicPatients: initialAccess.canAccessAllClinicPatients ?? true,
        controls: initialAccess.controls ?? {},
      });
    } else {
      void Promise.resolve().then(() => {
        if (active) void loadAccess(false);
      });
    }

    const handleUpdated = () => {
      void loadAccess(true);
    };
    window.addEventListener("hms-access-updated", handleUpdated);
    return () => {
      active = false;
      window.removeEventListener("hms-access-updated", handleUpdated);
    };
  }, [loadAccess, initialAccess, cacheKey]);

  return {
    access,
    role: access?.role || null,
    allowedPages: access?.allowedPages ?? null,
    dataScopeMode: access?.dataScopeMode ?? "ALL_BRANCHES",
    allowedBranchIds: access?.allowedBranchIds ?? [],
    controls: access?.controls ?? {},
    loading: loading && !access,
    refresh: () => loadAccess(true),
  };
}
