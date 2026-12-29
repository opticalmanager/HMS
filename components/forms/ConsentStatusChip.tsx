"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, FileSignature, Send } from "lucide-react";
import { ViewSignedFormModal } from "@/components/forms/ViewSignedFormModal";
import { SendConsentFormModal } from "@/components/forms/SendConsentFormModal";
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
  patientName?: string;
  patientPhone?: string | null;
  appointmentId?: string | null;
  branchId?: string | null;
  appointmentTypeCode?: string | null;
  className?: string;
}

/**
 * OPD consent status indicator + quick WhatsApp remote Consent Form sender:
 * - Already Filled (green, opens signed record viewer)
 * - Not Filled (neutral badge)
 * - Send Consent button (opens WhatsApp / public URL consent sender)
 */
export function ConsentStatusChip({
  patientId,
  patientName = "Patient",
  patientPhone,
  appointmentId,
  branchId,
  appointmentTypeCode,
  className,
}: ConsentStatusChipProps) {
  const [latestSubmitted, setLatestSubmitted] = useState<ConsentChipSubmission | null>(null);
  const [submittedCount, setSubmittedCount] = useState(0);
  const [viewSubmissionId, setViewSubmissionId] = useState<string | null>(null);
  const [sendModalOpen, setSendModalOpen] = useState(false);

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
    } catch {
      // Non-blocking chip
    }
  }, [patientId]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  return (
    <div className="inline-flex items-center gap-1 shrink-0">
      {latestSubmitted ? (
        <button
          type="button"
          onClick={() => setViewSubmissionId(latestSubmitted.id)}
          className={cn(
            "inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 h-7 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors cursor-pointer shrink-0",
            className
          )}
          title={`Signed: ${latestSubmitted.templateShortTitle} — Click to view signed copy`}
        >
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
          <span className="hidden xl:inline">Consent Form:</span>
          <span>Already Filled{submittedCount > 1 ? ` (${submittedCount})` : ""}</span>
        </button>
      ) : (
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 h-7 text-[11px] font-medium text-slate-600 shrink-0",
            className
          )}
          title="No signed consent form recorded yet"
        >
          <FileSignature className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          <span className="hidden xl:inline">Consent Form:</span>
          <span>Not Filled</span>
        </span>
      )}

      <button
        type="button"
        onClick={() => setSendModalOpen(true)}
        className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2 h-7 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 transition-colors cursor-pointer shrink-0"
        title="Send Consent Form URL to patient via WhatsApp (no login required)"
      >
        <Send className="h-3 w-3 text-emerald-600 shrink-0" />
        <span className="hidden sm:inline">Send Consent</span>
      </button>

      <SendConsentFormModal
        open={sendModalOpen}
        onOpenChange={setSendModalOpen}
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
    </div>
  );
}
