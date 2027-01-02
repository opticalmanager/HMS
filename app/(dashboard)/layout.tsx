import * as React from "react";
import { and, eq } from "drizzle-orm";
import { requirePageSession, getStaffAccessContext } from "@/lib/auth-guard";
import { db } from "@/lib/drizzle";
import { organizations } from "@/db/schema/organizations";
import { staffProfiles } from "@/db/schema/staff";
import { getOrSetCache } from "@/lib/server-cache";
import { DashboardShell } from "@/components/shell/DashboardShell";

const LAYOUT_META_TTL_MS = 5 * 60_000;

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { clinicId, user, role } = await requirePageSession();

  const [branding, accessResult, staffFullName] = await Promise.all([
    getOrSetCache(
      `clinic:${clinicId}:branding`,
      LAYOUT_META_TTL_MS,
      async () => {
        const [org] = await db
          .select({
            name: organizations.name,
            logo: organizations.logo,
            logoUrl: organizations.logoUrl,
          })
          .from(organizations)
          .where(eq(organizations.id, clinicId))
          .limit(1);
        return {
          clinicName: org?.name || "Clinic EMR",
          clinicLogoUrl: org?.logoUrl || org?.logo || null,
        };
      }
    ),
    getStaffAccessContext(clinicId, user.id, role),
    getOrSetCache(
      `clinic:${clinicId}:staff_name:${user.id}`,
      LAYOUT_META_TTL_MS,
      async () => {
        const [profile] = await db
          .select({ fullName: staffProfiles.fullName })
          .from(staffProfiles)
          .where(
            and(
              eq(staffProfiles.organizationId, clinicId),
              eq(staffProfiles.userId, user.id)
            )
          )
          .limit(1);
        return profile?.fullName || null;
      }
    ),
  ]);

  const initialAccess = {
    clinicId,
    userId: user.id,
    displayName: staffFullName || user.name || null,
    role,
    allowedPages: accessResult.allowedPages,
    dataScopeMode: accessResult.dataScopeMode,
    allowedBranchIds: accessResult.allowedBranchIds,
    canAccessAllClinicPatients: accessResult.canAccessAllClinicPatients,
    controls: accessResult.controls,
  };

  return (
    <DashboardShell
      initialBranding={branding}
      initialAccess={initialAccess}
    >
      {children}
    </DashboardShell>
  );
}
