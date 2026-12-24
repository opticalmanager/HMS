"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, FileSignature, Clock } from "lucide-react";
import { SendConsentFormModal } from "@/components/forms/SendConsentFormModal";
import { ViewSignedFormModal } from "@/components/forms/ViewSignedFormModal";
import { cn } from "@/lib/utils";

interface ConsentChipSubmission {
  id: string;
  templateCategory: "CONSENT" | "FOLLOW_UP";
  templateShortTitle: string;
  status: "PENDING" | "SUBMITTED" | "EXPIRED" | "REVOKED";
  signedAt: string | null;
}

interface ConsentStatusChipProps {
  patientId: string;
  patientName: string;
  patientPhone?: string | null;
  appointmentId?: string | null;
  branchId?: string | null;
  appointmentTypeCode?: string | null;
  className?: string;
}

export function ConsentStatusChip({
  patientId,
  patientName,
  patientPhone,
  appointmentId,
  branchId,
  appointmentTypeCode,
  className,
}: ConsentStatusChipProps) {
  const [latestSubmitted, setLatestSubmitted] = useState<ConsentChipSubmission | null>(null);
  const [latestPending, setLatestPending] = useState<ConsentChipSubmission | null>(null);
  const [sendOpen, setSendOpen] = useState(false);
  const [viewSubmissionId, setViewSubmissionId] = useState<string | null>(null);

  const [submittedCount, setSubmittedCount] = useState(0);

  const loadStatus = useCallback(async () => {
    if (!patientId) return;
    try {
      const res = await fetch(
        `/api/crm/forms/submissions?patientId=${patientId}&category=CONSENT`,
        { cache: "no-store" }
      );
      if (!res.ok) return;
      const data = await res.json();
      const rows: ConsentChipSubmission[] = data.submissions || [];
      const submitted = rows.filter((r) => r.status === "SUBMITTED");
      setSubmittedCount(submitted.length);
      setLatestSubmitted(submitted[0] ?? null);
      setLatestPending(rows.find((r) => r.status === "PENDING") ?? null);
    } catch {
      // Non-blocking chip
    }
  }, [patientId]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  return (
    <>
      {latestSubmitted ? (
        <div className={cn("inline-flex items-center gap-0.5 shrink-0", className)}>
          <button
            type="button"
            onClick={() => setViewSubmissionId(latestSubmitted.id)}
            className="inline-flex items-center gap-1 rounded-l-md border border-emerald-200 bg-emerald-50 px-2 h-7 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors cursor-pointer"
            title={`Signed: ${latestSubmitted.templateShortTitle} — Click to view signed copy`}
          >
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            <span className="hidden xl:inline">Consent Form:</span>
            <span>Already Filled{submittedCount > 1 ? ` (${submittedCount})` : ""}</span>
          </button>
          <button
            type="button"
            onClick={() => setSendOpen(true)}
            className="inline-flex items-center rounded-r-md border border-l-0 border-emerald-200 bg-emerald-50/70 px-1.5 h-7 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 transition-colors cursor-pointer"
            title="Send another consent or follow-up form"
          >
            +
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setSendOpen(true)}
          className={cn(
            "inline-flex items-center gap-1 rounded-md border px-2 h-7 text-[11px] font-semibold transition-colors cursor-pointer shrink-0",
            latestPending
              ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
              : "border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100",
            className
          )}
          title={
            latestPending
              ? `Pending: ${latestPending.templateShortTitle} — Click to resend or choose another form`
              : "Send Consent Form on WhatsApp"
          }
        >
          {latestPending ? (
            <Clock className="h-3.5 w-3.5 text-amber-600 shrink-0" />
          ) : (
            <FileSignature className="h-3.5 w-3.5 text-blue-600 shrink-0" />
          )}
          <span className="hidden xl:inline">Consent Form:</span>
          <span>{latestPending ? "Pending (Resend)" : "Send"}</span>
        </button>
      )}

      <SendConsentFormModal
        open={sendOpen}
        onOpenChange={setSendOpen}
        patientId={patientId}
        patientName={patientName}
        patientPhone={patientPhone}
        appointmentId={appointmentId}
        branchId={branchId}
        appointmentTypeCode={appointmentTypeCode}
        initialCategory="CONSENT"
        onSent={() => void loadStatus()}
      />

      <ViewSignedFormModal
        open={Boolean(viewSubmissionId)}
        onOpenChange={(open) => !open && setViewSubmissionId(null)}
        submissionId={viewSubmissionId}
      />
    </>
  );
}
