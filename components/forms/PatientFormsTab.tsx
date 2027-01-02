"use client";

import * as React from "react";
import { AlertCircle, ChevronDown, ClipboardCheck, Eye, FileSignature, Loader2, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { SendConsentFormModal } from "@/components/forms/SendConsentFormModal";
import { ViewSignedFormModal } from "@/components/forms/ViewSignedFormModal";
import { EmptyState, Panel, plural, shortDate } from "@/components/patients/profile/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formState, type PatientFormSubmission } from "@/hooks/usePatientForms";
import { cn } from "@/lib/utils";

type FormCategory = PatientFormSubmission["templateCategory"];

const SIGNER: Record<NonNullable<PatientFormSubmission["signerRelation"]>, string> = {
  SELF: "the patient",
  PARENT: "a parent",
  GUARDIAN: "a guardian",
};

function describe(form: PatientFormSubmission): string {
  const state = formState(form);
  if (state === "SIGNED") {
    const by = form.signerName || "the patient";
    const relation = form.signerRelation && form.signerRelation !== "SELF" ? ` (${SIGNER[form.signerRelation]})` : "";
    return `Signed by ${by}${relation} on ${shortDate(form.signedAt)}`;
  }
  if (state === "WAITING") {
    return `Sent ${shortDate(form.createdAt)} · link works until ${shortDate(form.expiresAt)}`;
  }
  return form.status === "REVOKED"
    ? `Sent ${shortDate(form.createdAt)} · link cancelled by staff`
    : `Sent ${shortDate(form.createdAt)} · link ended ${shortDate(form.expiresAt)}`;
}

interface PatientFormsTabProps {
  patientId: string;
  patientName: string;
  patientPhone?: string | null;
  branchId?: string | null;
  /** Null while loading. */
  forms: PatientFormSubmission[] | null;
  error: string | null;
  onChanged: () => Promise<void> | void;
}

/** Consent forms and surveys, grouped by what staff has to do about them. */
export function PatientFormsTab({
  patientId,
  patientName,
  patientPhone,
  branchId,
  forms,
  error,
  onChanged,
}: PatientFormsTabProps) {
  const [sending, setSending] = React.useState<{ category: FormCategory; templateId?: string } | null>(null);
  const [viewId, setViewId] = React.useState<string | null>(null);
  /** The link whose cancelling waits for a second click. */
  const [confirmId, setConfirmId] = React.useState<string | null>(null);
  const [revokingId, setRevokingId] = React.useState<string | null>(null);
  const [showClosed, setShowClosed] = React.useState(false);

  const handleRevoke = async (form: PatientFormSubmission) => {
    if (confirmId !== form.id) {
      setConfirmId(form.id);
      return;
    }
    setRevokingId(form.id);
    try {
      const res = await fetch(`/api/crm/forms/submissions/${form.id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "The link could not be cancelled.");
      toast.success("The link is cancelled and can no longer be signed.");
      await onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "The link could not be cancelled.");
    } finally {
      setRevokingId(null);
      setConfirmId(null);
    }
  };

  const byState = (state: ReturnType<typeof formState>) =>
    (forms ?? []).filter((form) => formState(form) === state);
  const waiting = byState("WAITING");
  const signed = byState("SIGNED");
  const closed = byState("CLOSED");

  const row = (form: PatientFormSubmission) => {
    const state = formState(form);
    const isConsent = form.templateCategory === "CONSENT";
    const Icon = isConsent ? FileSignature : ClipboardCheck;
    return (
      <li key={form.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
        <Icon className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
        <div className="min-w-48 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-slate-900">
            {form.templateShortTitle}
            <Badge variant={isConsent ? "info" : "secondary"}>{isConsent ? "Consent" : "Follow-up"}</Badge>
          </p>
          <p className="text-xs text-slate-500">{describe(form)}</p>
        </div>
        <div className="flex items-center gap-1.5">
          {state === "SIGNED" && (
            <Button type="button" variant="outline" size="sm" className="max-md:h-11" onClick={() => setViewId(form.id)}>
              <Eye />
              View signed form
            </Button>
          )}
          {state !== "SIGNED" && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="max-md:h-11"
              onClick={() => setSending({ category: form.templateCategory, templateId: form.templateId })}
            >
              <Send />
              Send again
            </Button>
          )}
          {state === "WAITING" && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={revokingId === form.id}
              onClick={() => void handleRevoke(form)}
              onBlur={() => setConfirmId(null)}
              className="text-rose-700 hover:bg-rose-50 hover:text-rose-800 max-md:h-11"
            >
              {revokingId === form.id ? <Loader2 className="animate-spin" /> : <Trash2 />}
              {confirmId === form.id ? "Yes, cancel it" : "Cancel link"}
            </Button>
          )}
        </div>
      </li>
    );
  };

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <p className="text-xs text-slate-600">
          The patient opens the link on a phone or the clinic tablet and signs without logging in.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" className="max-md:h-11" onClick={() => setSending({ category: "CONSENT" })}>
            <FileSignature />
            Send consent form
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="max-md:h-11"
            onClick={() => setSending({ category: "FOLLOW_UP" })}
          >
            <ClipboardCheck />
            Send follow-up survey
          </Button>
        </div>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
          <span className="flex-1">{error}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void onChanged()}>
            Try again
          </Button>
        </div>
      )}

      {forms === null ? (
        !error && (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-10 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading forms…
          </div>
        )
      ) : forms.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white">
          <EmptyState
            icon={FileSignature}
            title="No forms sent yet"
            text={`Consent forms and follow-up surveys of ${patientName} appear here with who signed them and when.`}
          />
        </div>
      ) : (
        <>
          {waiting.length > 0 && (
            <Panel title="Waiting for the patient" hint={plural(waiting.length, "form")}>
              <ul className="divide-y divide-slate-100">{waiting.map(row)}</ul>
            </Panel>
          )}
          {signed.length > 0 && (
            <Panel title="Signed" hint={plural(signed.length, "form")}>
              <ul className="divide-y divide-slate-100">{signed.map(row)}</ul>
            </Panel>
          )}
          {closed.length > 0 && (
            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <button
                type="button"
                aria-expanded={showClosed}
                onClick={() => setShowClosed((open) => !open)}
                className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 px-4 py-2 text-left text-[13px] font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
              >
                Expired or cancelled ({closed.length})
                <ChevronDown className={cn("h-4 w-4 text-slate-500 transition-transform", showClosed && "rotate-180")} aria-hidden />
              </button>
              {showClosed && <ul className="divide-y divide-slate-100 border-t border-slate-200">{closed.map(row)}</ul>}
            </section>
          )}
        </>
      )}

      <SendConsentFormModal
        open={sending !== null}
        onOpenChange={(open) => !open && setSending(null)}
        patientId={patientId}
        patientName={patientName}
        patientPhone={patientPhone}
        branchId={branchId}
        initialCategory={sending?.category}
        initialTemplateId={sending?.templateId}
        onSent={() => void onChanged()}
      />
      <ViewSignedFormModal
        open={viewId !== null}
        onOpenChange={(open) => !open && setViewId(null)}
        submissionId={viewId}
      />
    </div>
  );
}
