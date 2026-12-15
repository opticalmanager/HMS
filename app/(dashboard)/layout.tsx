import * as React from "react";
import { and, eq } from "drizzle-orm";
import { requirePageSession, getStaffAccessContext } from "@/lib/auth-guard";
import { db } from "@/lib/drizzle";
import { staffProfiles } from "@/db/schema/staff";
import { ClinicService } from "@/services/domain/clinic-service";
import { DashboardShell } from "@/components/shell/DashboardShell";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { clinicId, user, role } = await requirePageSession();

  const [orgResult, accessResult, profileRows] = await Promise.all([
    ClinicService.getClinicOrganizationAndBranches(clinicId),
    getStaffAccessContext(clinicId, user.id, role),
    db
      .select({ fullName: staffProfiles.fullName })
      .from(staffProfiles)
      .where(
        and(
          eq(staffProfiles.organizationId, clinicId),
          eq(staffProfiles.userId, user.id)
        )
      )
      .limit(1),
  ]);

  const initialBranding = {
    clinicName: orgResult.organization?.name || "Clinic EMR",
    clinicLogoUrl: orgResult.organization?.logoUrl || null,
  };

  const initialAccess = {
    clinicId,
    userId: user.id,
    displayName: profileRows[0]?.fullName || user.name || null,
    role,
    allowedPages: accessResult.allowedPages,
    dataScopeMode: accessResult.dataScopeMode,
    allowedBranchIds: accessResult.allowedBranchIds,
    canAccessAllClinicPatients: accessResult.canAccessAllClinicPatients,
    controls: accessResult.controls,
  };

  return (
    <DashboardShell
      initialBranding={initialBranding}
      initialAccess={initialAccess}
    >
      {children}
    </DashboardShell>
  );
}
