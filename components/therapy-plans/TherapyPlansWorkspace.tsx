"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { TherapySeriesPanel } from "@/components/appointments/TherapySeriesPanel";
import { useActiveBranch } from "@/hooks/useActiveBranch";

export function TherapyPlansWorkspace() {
  const router = useRouter();
  const { activeBranchId } = useActiveBranch();

  return (
    <div className="w-full max-w-7xl mx-auto space-y-3">
      <TherapySeriesPanel
        activeBranchId={activeBranchId}
        showOpenFullPage={false}
        onOpenBooking={() => router.push("/appointments?openBooking=1&visitMode=CARE_PLAN")}
        onAppointmentsChanged={() => router.refresh()}
      />
    </div>
  );
}
