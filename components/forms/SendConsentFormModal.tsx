"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Copy,
  Check,
  ExternalLink,
  ClipboardCheck,
  Loader2,
  Send,
  Tablet,
  MessageCircle,
  AlertCircle,
  FileSignature,
  Search,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface FormTemplateItem {
  id: string;
  slug: string;
  category: "CONSENT" | "FOLLOW_UP";
  conditionKey: string;
  title: string;
  shortTitle: string;
  version: string;
  linkedAppointmentTypeCodes: string[];
  isActive: boolean;
}

interface SubmissionSummary {
  id: string;
  templateId: string;
  status: "PENDING" | "SUBMITTED" | "EXPIRED" | "REVOKED";
  signedAt: string | null;
  createdAt: string;
}

interface SendConsentFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  patientId: string;
  patientName: string;
  patientPhone?: string | null;
  appointmentId?: string | null;
  branchId?: string | null;
  appointmentTypeCode?: string | null;
  initialCategory?: "CONSENT" | "FOLLOW_UP";
  /** The form to select first, for example when a link is sent again. */
  initialTemplateId?: string;
  onSent?: () => void;
}

/**
 * WhatsApp / public link sender for Informed Consent Forms and Follow-Up Surveys.
 * Patients open the generated link directly without signing in and submit their signature.
 */
export function SendConsentFormModal({
  open,
  onOpenChange,
  patientId,
  patientName,
  patientPhone,
  appointmentId,
  branchId,
  appointmentTypeCode,
  initialCategory = "CONSENT",
  initialTemplateId,
  onSent,
}: SendConsentFormModalProps) {
  const [activeCategory, setActiveCategory] = useState<"CONSENT" | "FOLLOW_UP">(initialCategory);
  const [templates, setTemplates] = useState<FormTemplateItem[]>([]);
  const [submissions, setSubmissions] = useState<SubmissionSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
  const [recipientPhone, setRecipientPhone] = useState<string>(patientPhone || "");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentResult, setSentResult] = useState<{
    publicUrl: string;
    whatsappFallbackUrl: string | null;
    whatsappDelivered: boolean;
    whatsappWarning: string | null;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [search, setSearch] = useState("");

  const isConsent = activeCategory === "CONSENT";

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      setActiveCategory(initialCategory);
      setSelectedTemplateId(initialTemplateId ?? "");
      setSearch("");
      setRecipientPhone(patientPhone || "");
      setSentResult(null);
      setError(null);
      setCopied(false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open, patientPhone, initialCategory, initialTemplateId]);

  const loadData = useCallback(async () => {
    if (!open || !patientId) return;
    setLoading(true);
    setError(null);
    try {
      const [tplRes, subRes] = await Promise.all([
        fetch(`/api/crm/forms/templates?category=${activeCategory}&activeOnly=1`, {
          cache: "no-store",
        }),
        fetch(`/api/crm/forms/submissions?patientId=${patientId}&category=${activeCategory}`, {
          cache: "no-store",
        }),
      ]);
      const tplData = await tplRes.json();
      const subData = await subRes.json();
      const tplList: FormTemplateItem[] = tplData.templates || [];
      setTemplates(tplList);
      setSubmissions(subData.submissions || []);

      if (initialTemplateId && tplList.some((t) => t.id === initialTemplateId)) {
        setSelectedTemplateId(initialTemplateId);
      } else if (appointmentTypeCode) {
        const codeUpper = appointmentTypeCode.toUpperCase();
        const match =
          tplList.find((t) =>
            (t.linkedAppointmentTypeCodes || []).some((c) => c.toUpperCase() === codeUpper)
          ) ||
          tplList.find((t) => {
            if (codeUpper.includes("MYOPIA")) return t.conditionKey === "myopia";
            if (codeUpper.includes("TBI") || codeUpper.includes("NEURO")) return t.conditionKey === "tbi";
            if (codeUpper.includes("ASD") || codeUpper.includes("AUTISM")) return t.conditionKey === "asd";
            if (codeUpper.includes("VSS")) return t.conditionKey === "vss";
            if (codeUpper.includes("LOW")) return t.conditionKey === "low_vision";
            if (
              codeUpper.includes("THERAPY") ||
              codeUpper.includes("VISION") ||
              codeUpper.includes("ORTHOPTIC") ||
              codeUpper.includes("CARE_PLAN")
            ) {
              return t.conditionKey.startsWith("nsbva");
            }
            return false;
          });
        if (match) {
          setSelectedTemplateId(match.id);
        }
      } else {
        // Without a hint the person chooses, so that no wrong form goes out by a quick click.
        setSelectedTemplateId((prev) => (tplList.some((t) => t.id === prev) ? prev : ""));
      }
    } catch {
      setError(
        isConsent
          ? "Failed to load consent templates."
          : "Failed to load follow-up templates."
      );
    } finally {
      setLoading(false);
    }
  }, [open, patientId, appointmentTypeCode, initialTemplateId, activeCategory, isConsent]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const statusByTemplate = useMemo(() => {
    const map = new Map<string, SubmissionSummary>();
    for (const s of submissions) {
      const existing = map.get(s.templateId);
      if (!existing || s.status === "SUBMITTED") {
        if (existing?.status !== "SUBMITTED") {
          map.set(s.templateId, s);
        }
      }
    }
    return map;
  }, [submissions]);

  const handleSend = async (sendWhatsapp: boolean) => {
    if (!selectedTemplateId) {
      setError(
        isConsent
          ? "Please select a consent form template before sending."
          : "Please select a follow-up survey template before sending."
      );
      return;
    }
    const cleanPhone = recipientPhone.trim();
    if (sendWhatsapp && cleanPhone.replace(/[^\d]/g, "").length < 10) {
      setError("Please enter a valid 10-digit WhatsApp number (or click Generate Link Only).");
      return;
    }
    setSending(true);
    setError(null);
    setSentResult(null);
    try {
      const res = await fetch("/api/crm/forms/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          templateId: selectedTemplateId,
          patientId,
          appointmentId: appointmentId || null,
          branchId: branchId || null,
          recipientPhone: cleanPhone || undefined,
          sendWhatsapp,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data.error ||
            (isConsent ? "Failed to generate consent link" : "Failed to generate follow-up link")
        );
      }
      setSentResult({
        publicUrl: data.publicUrl,
        whatsappFallbackUrl: data.whatsappFallbackUrl ?? null,
        whatsappDelivered: Boolean(data.whatsappDelivered),
        whatsappWarning: data.whatsappWarning ?? null,
      });
      onSent?.();
      void loadData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isConsent
          ? "Failed to send consent form"
          : "Failed to send follow-up survey"
      );
    } finally {
      setSending(false);
    }
  };

  const handleCopy = async () => {
    if (!sentResult?.publicUrl) return;
    await navigator.clipboard.writeText(sentResult.publicUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const chooseCategory = (category: "CONSENT" | "FOLLOW_UP") => {
    setActiveCategory(category);
    setSelectedTemplateId("");
    setSearch("");
    setSentResult(null);
    setError(null);
  };
  const selected = templates.find((tpl) => tpl.id === selectedTemplateId);
  const query = search.trim().toLowerCase();
  const shown = templates.filter((tpl) => `${tpl.shortTitle} ${tpl.title}`.toLowerCase().includes(query));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] max-w-xl flex-col gap-0 overflow-hidden p-0 max-sm:h-[100dvh] max-sm:max-h-none">
        <DialogHeader className="shrink-0 border-b border-slate-200 px-4 py-3 pr-12 text-left sm:px-5">
          <DialogTitle className="text-base">
            {sentResult ? "Form is ready" : "Send a form"}
          </DialogTitle>
          <DialogDescription className="text-xs">To {patientName}. No login is needed to sign.</DialogDescription>
        </DialogHeader>

        {sentResult ? (
          <div className="flex-1 space-y-3.5 overflow-y-auto p-4 sm:p-5">
            <p role="status" className="flex items-start gap-2 text-[13px] font-semibold text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {sentResult.whatsappDelivered
                ? `${selected?.shortTitle ?? "The form"} was sent on WhatsApp.`
                : `The link for ${selected?.shortTitle ?? "the form"} is ready. It works for 14 days.`}
            </p>
            {sentResult.whatsappWarning && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                {sentResult.whatsappWarning}
              </p>
            )}
            <div className="flex items-center gap-2">
              <Input
                readOnly
                aria-label="Link to the form"
                value={sentResult.publicUrl}
                onFocus={(e) => e.target.select()}
                className="h-9 flex-1 font-mono text-xs"
              />
              <Button type="button" variant="outline" onClick={() => void handleCopy()}>
                {copied ? <Check /> : <Copy />}
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant="outline" className="max-md:h-11">
                <a href={`${sentResult.publicUrl}?kiosk=1`} target="_blank" rel="noreferrer">
                  <Tablet />
                  Sign here on the tablet
                </a>
              </Button>
              <Button asChild size="sm" variant="outline" className="max-md:h-11">
                <a href={sentResult.publicUrl} target="_blank" rel="noreferrer">
                  <ExternalLink />
                  Open the form
                </a>
              </Button>
              {sentResult.whatsappFallbackUrl && (
                <Button asChild size="sm" variant="outline" className="max-md:h-11">
                  <a href={sentResult.whatsappFallbackUrl} target="_blank" rel="noreferrer">
                    <MessageCircle />
                    Send from WhatsApp Web
                  </a>
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 sm:p-5">
            <div role="group" aria-label="Kind of form" className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: "CONSENT", label: "Consent forms", icon: FileSignature },
                  { id: "FOLLOW_UP", label: "Follow-up surveys", icon: ClipboardCheck },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={activeCategory === id}
                  onClick={() => chooseCategory(id)}
                  className={cn(
                    "inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 max-md:min-h-11",
                    activeCategory === id ? "bg-white text-blue-800 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden />
                  {label}
                </button>
              ))}
            </div>

            {templates.length > 5 && (
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" aria-hidden />
                <Input
                  type="search"
                  aria-label="Search forms"
                  placeholder="Search forms"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="h-9 pl-8 text-[13px]"
                />
              </div>
            )}

            {loading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading forms…
              </div>
            ) : shown.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                {templates.length === 0
                  ? "No active forms of this kind. They are switched on in Settings."
                  : `No form matches "${search.trim()}".`}
              </p>
            ) : (
              <fieldset className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                <legend className="sr-only">Choose a form</legend>
                {shown.map((tpl) => {
                  const sub = statusByTemplate.get(tpl.id);
                  const isSelected = selectedTemplateId === tpl.id;
                  return (
                    <label
                      key={tpl.id}
                      className={cn(
                        "flex min-h-11 cursor-pointer items-center gap-3 px-3.5 py-2.5 first:rounded-t-xl last:rounded-b-xl has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-inset has-[:focus-visible]:ring-blue-500",
                        isSelected ? "bg-blue-50" : "hover:bg-slate-50"
                      )}
                    >
                      <input
                        type="radio"
                        name="form-template"
                        value={tpl.id}
                        checked={isSelected}
                        onChange={() => {
                          setSelectedTemplateId(tpl.id);
                          setError(null);
                        }}
                        className="h-4 w-4 shrink-0 accent-blue-600"
                      />
                      <span className="min-w-0 flex-1">
                        <span className={cn("block text-[13px] font-semibold", isSelected ? "text-blue-900" : "text-slate-900")}>
                          {tpl.shortTitle}
                        </span>
                        <span className="block truncate text-xs text-slate-500">{tpl.title}</span>
                      </span>
                      {sub?.status === "SUBMITTED" ? (
                        <Badge variant="success">Signed</Badge>
                      ) : sub?.status === "PENDING" ? (
                        <Badge variant="warning">Waiting</Badge>
                      ) : null}
                    </label>
                  );
                })}
              </fieldset>
            )}

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-700">WhatsApp number</span>
              <Input
                type="tel"
                value={recipientPhone}
                onChange={(e) => setRecipientPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="h-9 text-[13px] tabular-nums"
              />
            </label>
          </div>
        )}

        <div className="shrink-0 space-y-2.5 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:px-5">
          {error && (
            <p role="alert" className="flex items-start gap-1.5 text-xs font-medium text-rose-700">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              {error}
            </p>
          )}
          {sentResult ? (
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="max-md:h-11"
                onClick={() => {
                  setSentResult(null);
                  setSelectedTemplateId("");
                }}
              >
                Send another
              </Button>
              <Button type="button" size="sm" className="max-md:h-11" onClick={() => onOpenChange(false)}>
                Done
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <p className="min-w-0 text-xs text-slate-600" aria-live="polite">
                {selected ? (
                  <>
                    Selected: <span className="font-semibold text-slate-900">{selected.shortTitle}</span>
                  </>
                ) : (
                  "Choose a form to send."
                )}
              </p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={sending || !selected}
                  className="max-md:h-11"
                  onClick={() => void handleSend(false)}
                >
                  <Copy />
                  Get link only
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={sending || !selected}
                  className="max-md:h-11"
                  onClick={() => void handleSend(true)}
                >
                  {sending ? <Loader2 className="animate-spin" /> : <Send />}
                  Send on WhatsApp
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
