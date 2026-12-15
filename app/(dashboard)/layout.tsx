import * as React from "react";
import { requirePageSession, getStaffAccessContext } from "@/lib/auth-guard";
import { ClinicService } from "@/services/domain/clinic-service";
import { DashboardShell } from "@/components/shell/DashboardShell";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { clinicId, user, role } = await requirePageSession();

  const [orgResult, accessResult] = await Promise.all([
    ClinicService.getClinicOrganizationAndBranches(clinicId),
    getStaffAccessContext(clinicId, user.id, role),
  ]);

  const initialBranding = {
    clinicName: orgResult.organization?.name || "Clinic EMR",
    clinicLogoUrl: orgResult.organization?.logoUrl || null,
  };

  const initialAccess = {
    clinicId,
    userId: user.id,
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
