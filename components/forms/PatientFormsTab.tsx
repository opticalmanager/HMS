"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Clock,
  FileSignature,
  ClipboardCheck,
  Send,
  Eye,
  Trash2,
  AlertCircle,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SendConsentFormModal } from "@/components/forms/SendConsentFormModal";
import { ViewSignedFormModal } from "@/components/forms/ViewSignedFormModal";
import { cn } from "@/lib/utils";

interface PatientFormSubmissionRow {
  id: string;
  templateId: string;
  templateTitle: string;
  templateShortTitle: string;
  templateCategory: "CONSENT" | "FOLLOW_UP";
  status: "PENDING" | "SUBMITTED" | "EXPIRED" | "REVOKED";
  templateVersion: string;
  signerName: string | null;
  signerRelation: "SELF" | "PARENT" | "GUARDIAN" | null;
  signedAt: string | null;
  expiresAt: string;
  createdAt: string;
}

interface PatientFormsTabProps {
  patientId: string;
  patientName: string;
  patientPhone?: string | null;
  branchId?: string | null;
}

export function PatientFormsTab({
  patientId,
  patientName,
  patientPhone,
  branchId,
}: PatientFormsTabProps) {
  const [rows, setRows] = useState<PatientFormSubmissionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sendOpen, setSendOpen] = useState(false);
  const [sendCategory, setSendCategory] = useState<"CONSENT" | "FOLLOW_UP">("CONSENT");
  const [viewId, setViewId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const loadSubmissions = useCallback(async () => {
    if (!patientId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/crm/forms/submissions?patientId=${patientId}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load patient forms");
      setRows(data.submissions || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load forms");
    } finally {
      setLoading(false);
    }
  }, [patientId]);

  useEffect(() => {
    void loadSubmissions();
  }, [loadSubmissions]);

  const handleRevoke = async (id: string) => {
    setRevokingId(id);
    try {
      const res = await fetch(`/api/crm/forms/submissions/${id}`, { method: "DELETE" });
      if (res.ok) {
        void loadSubmissions();
      }
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <div className="space-y-3">
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Consent &amp; Follow-Up Forms
          </h3>
          <p className="text-xs text-slate-500">
            Send Informed Consent forms or post-visit Follow-Up surveys to {patientName} via WhatsApp (no login required to sign).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="xs"
            onClick={() => {
              setSendCategory("CONSENT");
              setSendOpen(true);
            }}
            className="bg-[#2563EB] hover:bg-blue-700 text-white"
          >
            <Send className="h-3.5 w-3.5" />
            Send Consent Form
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => {
              setSendCategory("FOLLOW_UP");
              setSendOpen(true);
            }}
          >
            <ClipboardCheck className="h-3.5 w-3.5 text-emerald-600" />
            Send Follow-Up Survey
          </Button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-white py-10 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin mr-2" />
          Loading forms…
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-2">
          <FileSignature className="h-7 w-7 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-800">No forms sent yet</p>
          <p className="text-xs text-slate-500">
            Send an Informed Consent Form or post-visit Follow-Up Survey to {patientName} on WhatsApp.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
          {rows.map((row) => {
            const isSubmitted = row.status === "SUBMITTED";
            const isPending = row.status === "PENDING";
            return (
              <div
                key={row.id}
                className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-4 hover:bg-slate-50/70 transition-colors"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-slate-900">
                      {row.templateShortTitle}
                    </span>
                    <Badge
                      variant={row.templateCategory === "CONSENT" ? "info" : "secondary"}
                      className="text-[10px]"
                    >
                      {row.templateCategory === "CONSENT" ? "Consent" : "Follow-Up"}
                    </Badge>
                    <Badge
                      variant={
                        isSubmitted
                          ? "success"
                          : isPending
                          ? "warning"
                          : "destructive"
                      }
                      className="text-[10px]"
                    >
                      {isSubmitted && <CheckCircle2 className="h-3 w-3" />}
                      {isPending && <Clock className="h-3 w-3" />}
                      {isSubmitted ? "Already Filled" : row.status}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    {isSubmitted && row.signedAt
                      ? `Signed by ${row.signerName || "Patient"} (${(row.signerRelation || "SELF").toLowerCase()}) on ${new Date(row.signedAt).toLocaleString("en-IN")}`
                      : `Sent ${new Date(row.createdAt).toLocaleString("en-IN")} · Expires ${new Date(row.expiresAt).toLocaleDateString("en-IN")}`}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {isSubmitted && (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => setViewId(row.id)}
                    >
                      <Eye className="h-3 w-3 text-blue-600" />
                      View Signed
                    </Button>
                  )}
                  {isPending && (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => {
                          setSendCategory(row.templateCategory);
                          setSendOpen(true);
                        }}
                      >
                        <Send className="h-3 w-3" />
                        Resend
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        disabled={revokingId === row.id}
                        onClick={() => void handleRevoke(row.id)}
                        className={cn("text-rose-600 hover:bg-rose-50")}
                      >
                        <Trash2 className="h-3 w-3" />
                        Revoke
                      </Button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <SendConsentFormModal
        open={sendOpen}
        onOpenChange={setSendOpen}
        patientId={patientId}
        patientName={patientName}
        patientPhone={patientPhone}
        branchId={branchId}
        initialCategory={sendCategory}
        onSent={() => void loadSubmissions()}
      />

      <ViewSignedFormModal
        open={Boolean(viewId)}
        onOpenChange={(open) => !open && setViewId(null)}
        submissionId={viewId}
      />
    </div>
  );
}
