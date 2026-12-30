"use client";

import * as React from "react";
import { fetchWithSwr, readSwrCache } from "@/lib/client-swr";

interface ClinicBranch {
  id: string;
  branchCode?: string | null;
  isPrimary?: boolean | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  pincode?: string | null;
  phone?: string | null;
  email?: string | null;
  gstin?: string | null;
}

interface ClinicDetails {
  organization: {
    name?: string | null;
    logoUrl?: string | null;
    primaryContactPhone?: string | null;
    primaryContactEmail?: string | null;
  } | null;
  gstin: string | null;
  branches: ClinicBranch[];
}

/** What stands at the top of a printout. A detail the clinic has not entered is empty. */
export interface ClinicLetterhead {
  name: string;
  address: string;
  phone: string;
  email: string;
  gstin: string;
  logoUrl: string;
}

const CACHE_KEY = "clinic:letterhead";
const CACHE_MS = 30 * 60_000;

export function buildLetterhead(
  details: ClinicDetails | null,
  branch?: { id?: string | null; code?: string | null }
): ClinicLetterhead {
  const branches = details?.branches ?? [];
  const at =
    branches.find((b) => Boolean(branch?.id) && b.id === branch?.id) ??
    branches.find((b) => Boolean(branch?.code) && b.branchCode === branch?.code) ??
    branches.find((b) => b.isPrimary) ??
    branches[0];
  const org = details?.organization;
  return {
    name: org?.name || "",
    address: [at?.addressLine1, at?.addressLine2, at?.city, at?.pincode].filter(Boolean).join(", "),
    phone: at?.phone || org?.primaryContactPhone || "",
    email: at?.email || org?.primaryContactEmail || "",
    gstin: at?.gstin || details?.gstin || "",
    logoUrl: org?.logoUrl || "",
  };
}

/** The clinic's own name and address for printouts, from Settings. */
export function useClinicLetterhead(branch?: {
  id?: string | null;
  code?: string | null;
}): ClinicLetterhead {
  const [details, setDetails] = React.useState<ClinicDetails | null>(null);

  React.useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      const cached = readSwrCache<ClinicDetails>(CACHE_KEY, CACHE_MS);
      if (active && cached) setDetails(cached);
    });
    void fetchWithSwr<ClinicDetails>(
      CACHE_KEY,
      async () => {
        const res = await fetch("/api/crm/settings/clinic");
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success) return null;
        return {
          organization: data.organization ?? null,
          gstin: data.profile?.gstin ?? null,
          branches: Array.isArray(data.branches) ? data.branches : [],
        };
      },
      { maxAgeMs: CACHE_MS }
    ).then((fresh) => {
      if (active && fresh) setDetails(fresh);
    });
    return () => {
      active = false;
    };
  }, []);

  return React.useMemo(
    () => buildLetterhead(details, { id: branch?.id, code: branch?.code }),
    [details, branch?.id, branch?.code]
  );
}
