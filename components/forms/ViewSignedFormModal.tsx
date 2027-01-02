"use client";

import React, { useEffect, useState } from "react";
import { Loader2, Printer, ShieldCheck, AlertCircle } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ClinicalFormRenderer } from "@/components/forms/ClinicalFormRenderer";
import type { FormCategory, FormResponsesPayload, FormSectionDef } from "@/db/schema/forms";

interface SubmissionDetailRecord {
  submission: {
    id: string;
    status: "PENDING" | "SUBMITTED" | "EXPIRED" | "REVOKED";
    templateVersion: string;
    templateSnapshotJson: {
      title: string;
      category: FormCategory;
      version: string;
      sections: FormSectionDef[];
    } | null;
    responsesJson: FormResponsesPayload | null;
    assistanceMode: "SELF" | "ASSISTED";
    helperName: string | null;
    helperRelation: string | null;
    signerName: string | null;
    signerRelation: "SELF" | "PARENT" | "GUARDIAN" | null;
    isMinorAtSigning: boolean;
    guideName: string | null;
    guideRole: string | null;
    signatureSvg: string | null;
    contentHashSha256: string | null;
    signedAt: string | null;
  };
  template: {
    title: string;
    category: FormCategory;
    version: string;
    sectionsJson: FormSectionDef[];
  };
  patient: {
    fullName: string;
    uhid: string;
  };
}

interface ViewSignedFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  submissionId: string | null;
}

export function ViewSignedFormModal({
  open,
  onOpenChange,
  submissionId,
}: ViewSignedFormModalProps) {
  const [record, setRecord] = useState<SubmissionDetailRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !submissionId) return;
    let active = true;
    setLoading(true);
    setError(null);
    fetch(`/api/crm/forms/submissions/${submissionId}`, { cache: "no-store" })
      .then((r) => r.json().then((body) => ({ ok: r.ok, body })))
      .then(({ ok, body }) => {
        if (!active) return;
        if (!ok || !body.record) {
          throw new Error(body.error || "Unable to load form record");
        }
        setRecord(body.record);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load form");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, submissionId]);

  const snap = record?.submission.templateSnapshotJson;
  const title = snap?.title || record?.template.title || "Signed Form";
  const category = snap?.category || record?.template.category || "CONSENT";
  const version = snap?.version || record?.submission.templateVersion || "1.0";
  const sections = snap?.sections || record?.template.sectionsJson || [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto max-sm:max-h-[100dvh] max-sm:p-4">
        <DialogHeader className="flex flex-row items-start justify-between gap-2 pr-8 text-left">
          <div className="min-w-0">
            <DialogTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
              <span className="truncate">{title}</span>
            </DialogTitle>
            {record && (
              <p className="text-xs text-slate-500 mt-0.5">
                {record.patient.fullName} ({record.patient.uhid})
              </p>
            )}
          </div>
          {record && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => window.print()}
              className="no-print shrink-0"
            >
              <Printer className="h-3.5 w-3.5" />
              Print
            </Button>
          )}
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center py-12 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin mr-2" />
            Loading signed record…
          </div>
        ) : error ? (
          <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : record ? (
          <ClinicalFormRenderer
            title={title}
            category={category}
            version={version}
            sections={sections}
            readOnly
            isMinor={record.submission.isMinorAtSigning}
            initialResponses={record.submission.responsesJson}
            initialSignerName={record.submission.signerName}
            initialSignerRelation={record.submission.signerRelation}
            initialAssistanceMode={record.submission.assistanceMode}
            initialHelperName={record.submission.helperName}
            initialHelperRelation={record.submission.helperRelation}
            initialGuideName={record.submission.guideName}
            initialGuideRole={record.submission.guideRole}
            initialSignatureSvg={record.submission.signatureSvg}
            signedAt={record.submission.signedAt}
            contentHashSha256={record.submission.contentHashSha256}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
