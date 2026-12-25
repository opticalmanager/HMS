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
  Clock,
  AlertCircle,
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
import { Label } from "@/components/ui/label";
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
  onSent?: () => void;
}

/**
 * External WhatsApp / public link sender for post-visit Follow-Up Surveys only.
 * Consent Forms are strictly in-clinic only and are never exposed for external sharing.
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
  onSent,
}: SendConsentFormModalProps) {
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

  useEffect(() => {
    if (open) {
      setRecipientPhone(patientPhone || "");
      setSentResult(null);
      setError(null);
      setCopied(false);
    }
  }, [open, patientPhone]);

  const loadData = useCallback(async () => {
    if (!open || !patientId) return;
    setLoading(true);
    setError(null);
    try {
      const [tplRes, subRes] = await Promise.all([
        fetch("/api/crm/forms/templates?category=FOLLOW_UP&activeOnly=1", { cache: "no-store" }),
        fetch(`/api/crm/forms/submissions?patientId=${patientId}&category=FOLLOW_UP`, {
          cache: "no-store",
        }),
      ]);
      const tplData = await tplRes.json();
      const subData = await subRes.json();
      const tplList: FormTemplateItem[] = tplData.templates || [];
      setTemplates(tplList);
      setSubmissions(subData.submissions || []);

      if (appointmentTypeCode) {
        const codeUpper = appointmentTypeCode.toUpperCase();
        const match = tplList.find((t) =>
          (t.linkedAppointmentTypeCodes || []).some((c) => c.toUpperCase() === codeUpper)
        );
        if (match) setSelectedTemplateId(match.id);
      }
    } catch {
      setError("Failed to load follow-up templates.");
    } finally {
      setLoading(false);
    }
  }, [open, patientId, appointmentTypeCode]);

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
      setError("Please select a follow-up survey template before sending.");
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
        throw new Error(data.error || "Failed to generate follow-up link");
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
      setError(err instanceof Error ? err.message : "Failed to send follow-up survey");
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <ClipboardCheck className="h-4 w-4 text-emerald-600" />
            Send Follow-Up Survey to {patientName}
          </DialogTitle>
          <DialogDescription className="text-xs">
            Select a post-visit Follow-Up &amp; Satisfaction Survey to send on WhatsApp. (Consent
            forms are completed in-clinic only.)
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center py-8 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin mr-2" />
            Loading follow-up templates…
          </div>
        ) : (
          <div className="max-h-64 overflow-y-auto space-y-2 pr-0.5">
            {templates.map((tpl) => {
              const sub = statusByTemplate.get(tpl.id);
              const isSelected = selectedTemplateId === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    setSelectedTemplateId(tpl.id);
                    setError(null);
                  }}
                  className={cn(
                    "w-full rounded-xl border p-3 text-left transition-colors cursor-pointer",
                    isSelected
                      ? "border-blue-600 bg-blue-50/50 ring-1 ring-blue-600/20"
                      : "border-slate-200 bg-white hover:bg-slate-50"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">
                      {tpl.shortTitle}
                    </span>
                    {sub?.status === "SUBMITTED" ? (
                      <Badge variant="success" className="text-[10px]">
                        <CheckCircle2 className="h-3 w-3" />
                        Already Filled
                      </Badge>
                    ) : sub?.status === "PENDING" ? (
                      <Badge variant="warning" className="text-[10px]">
                        <Clock className="h-3 w-3" />
                        Pending
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="text-[10px]">
                        Not Sent
                      </Badge>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 line-clamp-1">{tpl.title}</p>
                </button>
              );
            })}
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {sentResult && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-2.5">
            <p className="text-xs font-semibold text-emerald-900 flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              {sentResult.whatsappDelivered
                ? "Follow-up survey sent via WhatsApp!"
                : "Follow-up link ready (14-day expiry)"}
            </p>
            {sentResult.whatsappWarning && (
              <p className="text-[11px] text-amber-800">{sentResult.whatsappWarning}</p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="xs" variant="outline" onClick={() => void handleCopy()}>
                {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copied ? "Copied" : "Copy Link"}
              </Button>
              <Button asChild size="xs" variant="outline">
                <a href={`${sentResult.publicUrl}?kiosk=1`} target="_blank" rel="noreferrer">
                  <Tablet className="h-3 w-3" />
                  Open on Tablet
                </a>
              </Button>
              {sentResult.whatsappFallbackUrl && (
                <Button
                  asChild
                  size="xs"
                  variant="outline"
                  className="text-emerald-700 border-emerald-300"
                >
                  <a href={sentResult.whatsappFallbackUrl} target="_blank" rel="noreferrer">
                    <MessageCircle className="h-3 w-3" />
                    WhatsApp Web
                    <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                </Button>
              )}
            </div>
          </div>
        )}

        <div className="space-y-1">
          <Label className="text-[11px] font-medium text-slate-600">
            Recipient WhatsApp Number
          </Label>
          <Input
            type="tel"
            value={recipientPhone}
            onChange={(e) => setRecipientPhone(e.target.value)}
            placeholder="e.g., +919876543210"
            className="h-8 text-xs font-mono"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={sending || !selectedTemplateId}
            onClick={() => void handleSend(false)}
          >
            <Copy className="h-3.5 w-3.5" />
            Generate Link Only
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={sending || !selectedTemplateId}
            onClick={() => void handleSend(true)}
          >
            {sending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            Send via WhatsApp
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
