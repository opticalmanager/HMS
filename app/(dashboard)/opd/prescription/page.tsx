"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { PrescriptionForm } from "@/components/opd/PrescriptionForm";

function OpdPrescriptionContent() {
  const params = useSearchParams();
  const patientId = params.get("patientId") || "";
  const appointmentId = params.get("appointmentId") || "";
  return (
    <PrescriptionForm
      key={`${patientId}:${appointmentId}`}
      patientId={patientId}
      appointmentId={appointmentId}
      doctorId={params.get("doctorId") || ""}
      chiefComplaint={params.get("chiefComplaint") || ""}
      diagnosis={params.get("diagnosis") || ""}
    />
  );
}

export default function OpdPrescriptionPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-64 items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
          Loading prescription page...
        </div>
      }
    >
      <OpdPrescriptionContent />
    </Suspense>
  );
}
