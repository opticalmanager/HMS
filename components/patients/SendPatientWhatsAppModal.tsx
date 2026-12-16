"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  MessageSquare,
  Send,
  Loader2,
  CheckCircle2,
  AlertCircle,
  FileText,
  Receipt,
  ClipboardList,
  Calendar,
  ExternalLink,
  Ban,
  Eye,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type PatientWhatsAppDocType =
  | "prescription"
  | "invoice"
  | "medical_record"
  | "appointment";

export interface SendWhatsAppPatientInfo {
  id: string;
  fullName: string;
  uhid?: string | null;
  phone?: string | null;
  phoneE164?: string | null;
  branchId?: string | null;
}

interface PatientRxRecord {
  id: string;
  diagnosis?: string | null;
  doctorName?: string | null;
  status?: string | null;
  createdAt: string;
  itemsJson?: Array<{ brandName?: string; genericName?: string; dosage?: string }>;
}

interface PatientInvoiceRecord {
  id: string;
  invoiceNumber: string;
  status: string;
  grandTotal?: string | number | null;
  totalAmount?: string | number | null;
  amountPaid?: string | number | null;
  createdAt: string;
}

interface PatientWorkupRecord {
  id: string;
  consultationNumber?: string | null;
  consultationDate: string;
  workupReason: string;
  doctorName?: string | null;
  chiefComplaints?: string[] | null;
  advice?: string | null;
}

interface PatientApptRecord {
  id: string;
  appointmentDate: string;
  timeSlot: string;
  tokenNumber?: number | null;
  doctorName?: string | null;
  branchName?: string | null;
  department?: string | null;
  status: string;
}

interface NotificationTemplateRow {
  templateKey: string;
  label: string;
  headerText: string | null;
  bodyTemplate: string;
  footerText: string | null;
  isActive: boolean;
}

interface SendPatientWhatsAppModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  patient: SendWhatsAppPatientInfo | null;
  branchId?: string | null;
  initialDocType?: PatientWhatsAppDocType;
  initialDocId?: string | null;
}

function interpolatePreview(
  template: NotificationTemplateRow | undefined,
  vars: Record<string, string>
): string {
  if (!template) return "";
  const replaceVars = (text: string) =>
    text
      .replace(/\{\{(\w+)\}\}/g, (_, key: string) => vars[key] ?? "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

  const parts: string[] = [];
  if (template.headerText) parts.push(`*${replaceVars(template.headerText)}*`);
  if (template.bodyTemplate) parts.push(replaceVars(template.bodyTemplate));
  if (template.footerText) parts.push(`_${replaceVars(template.footerText)}_`);
  return parts.join("\n\n");
}

export function SendPatientWhatsAppModal({
  open,
  onOpenChange,
  patient,
  branchId,
  initialDocType,
  initialDocId,
}: SendPatientWhatsAppModalProps) {
  const [phone, setPhone] = useState("");
  const [loadingRecords, setLoadingRecords] = useState(false);

  const [prescriptions, setPrescriptions] = useState<PatientRxRecord[]>([]);
  const [invoices, setInvoices] = useState<PatientInvoiceRecord[]>([]);
  const [workups, setWorkups] = useState<PatientWorkupRecord[]>([]);
  const [appointments, setAppointments] = useState<PatientApptRecord[]>([]);
  const [templates, setTemplates] = useState<NotificationTemplateRow[]>([]);

  const [selectedType, setSelectedType] = useState<PatientWhatsAppDocType | null>(null);
  const [selectedDocId, setSelectedDocId] = useState<string>("");
  const [showPreview, setShowPreview] = useState(true);

  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
    is404?: boolean;
  } | null>(null);

  useEffect(() => {
    if (!open || !patient) return;
    let active = true;

    setPhone(patient.phoneE164 || patient.phone || "");
    setFeedback(null);
    setLoadingRecords(true);

    Promise.all([
      fetch(`/api/crm/patients/${patient.id}?include=records`, { cache: "no-store" }).then(
        (r) => (r.ok ? r.json() : null)
      ),
      fetch("/api/crm/settings/notifications", { cache: "no-store" }).then((r) =>
        r.ok ? r.json() : null
      ),
    ])
      .then(([patientData, notifData]) => {
        if (!active) return;

        const rxs: PatientRxRecord[] = patientData?.prescriptions || [];
        const invs: PatientInvoiceRecord[] = patientData?.invoices || [];
        const wks: PatientWorkupRecord[] = patientData?.opdConsultations || [];
        const apts: PatientApptRecord[] = patientData?.appointments || [];

        setPrescriptions(rxs);
        setInvoices(invs);
        setWorkups(wks);
        setAppointments(apts);
        setTemplates(notifData?.templates || []);

        const availability: Record<PatientWhatsAppDocType, string[]> = {
          prescription: rxs.map((r) => r.id),
          invoice: invs.map((i) => i.id),
          medical_record: wks.map((w) => w.id),
          appointment: apts.map((a) => a.id),
        };

        // Pick initialDocType if available, else first available category
        const ordered: PatientWhatsAppDocType[] = [
          "prescription",
          "invoice",
          "medical_record",
          "appointment",
        ];
        const chosenType =
          initialDocType && availability[initialDocType].length > 0
            ? initialDocType
            : ordered.find((t) => availability[t].length > 0) || null;

        setSelectedType(chosenType);
        if (chosenType) {
          const ids = availability[chosenType];
          const chosenId =
            initialDocId && ids.includes(initialDocId) ? initialDocId : ids[0] || "";
          setSelectedDocId(chosenId);
        } else {
          setSelectedDocId("");
        }
      })
      .catch(() => {
        if (!active) return;
        setFeedback({
          type: "err",
          text: "Could not load patient documents. Please try again.",
        });
      })
      .finally(() => {
        if (active) setLoadingRecords(false);
      });

    return () => {
      active = false;
    };
  }, [open, patient, initialDocType, initialDocId]);

  const handleSelectType = (type: PatientWhatsAppDocType) => {
    setSelectedType(type);
    setFeedback(null);
    if (type === "prescription") setSelectedDocId(prescriptions[0]?.id || "");
    else if (type === "invoice") setSelectedDocId(invoices[0]?.id || "");
    else if (type === "medical_record") setSelectedDocId(workups[0]?.id || "");
    else setSelectedDocId(appointments[0]?.id || "");
  };

  const activeTemplateKey = useMemo(() => {
    if (!selectedType) return null;
    if (selectedType === "prescription") return "prescription.approved";
    if (selectedType === "invoice") {
      const inv = invoices.find((i) => i.id === selectedDocId) || invoices[0];
      const total = Number(inv?.grandTotal ?? inv?.totalAmount ?? 0);
      const paid = Number(inv?.amountPaid ?? 0);
      const isPaid =
        inv?.status === "paid" || inv?.status === "PAID" || total - paid <= 0.01;
      return isPaid ? "payment.received" : "invoice.issued";
    }
    if (selectedType === "medical_record") return "appointment.post_visit_thank_you";
    return "appointment.confirmed";
  }, [selectedType, selectedDocId, invoices]);

  const activeTemplate = useMemo(
    () => templates.find((t) => t.templateKey === activeTemplateKey),
    [templates, activeTemplateKey]
  );

  const previewText = useMemo(() => {
    if (!patient || !selectedType || !activeTemplate) return "";

    if (selectedType === "prescription") {
      const rx = prescriptions.find((r) => r.id === selectedDocId) || prescriptions[0];
      if (!rx) return "";
      return interpolatePreview(activeTemplate, {
        patientName: patient.fullName,
        doctorName: rx.doctorName || "Consulting Physician",
        date: new Date(rx.createdAt).toLocaleDateString("en-IN"),
        diagnosis: rx.diagnosis || "OPD Prescription",
        branchName: "Clinic",
      });
    }

    if (selectedType === "invoice") {
      const inv = invoices.find((i) => i.id === selectedDocId) || invoices[0];
      if (!inv) return "";
      const total = Number(inv.grandTotal ?? inv.totalAmount ?? 0);
      const paid = Number(inv.amountPaid ?? 0);
      return interpolatePreview(activeTemplate, {
        patientName: patient.fullName,
        invoiceNumber: inv.invoiceNumber,
        amount: `₹${(activeTemplateKey === "payment.received" ? paid || total : total).toLocaleString("en-IN")}`,
        balanceDue: `₹${Math.max(0, total - paid).toLocaleString("en-IN")}`,
        branchName: "Clinic",
      });
    }

    if (selectedType === "medical_record") {
      const wk = workups.find((w) => w.id === selectedDocId) || workups[0];
      if (!wk) return "";
      return interpolatePreview(activeTemplate, {
        patientName: patient.fullName,
        doctorName: wk.doctorName || "Consulting Physician",
        date: wk.consultationDate,
        branchName: "Clinic",
      });
    }

    const apt = appointments.find((a) => a.id === selectedDocId) || appointments[0];
    if (!apt) return "";
    return interpolatePreview(activeTemplate, {
      patientName: patient.fullName,
      doctorName: apt.doctorName || "Consulting Physician",
      branchName: apt.branchName || "Clinic",
      date: apt.appointmentDate,
      time: apt.timeSlot,
      tokenNumber: apt.tokenNumber ? `#${apt.tokenNumber}` : "—",
      department: apt.department || "OPD",
    });
  }, [
    patient,
    selectedType,
    selectedDocId,
    activeTemplate,
    activeTemplateKey,
    prescriptions,
    invoices,
    workups,
    appointments,
  ]);

  const handleSend = async () => {
    if (!patient || !selectedType) return;
    if (!phone.trim() || phone.replace(/\D/g, "").length < 10) {
      setFeedback({
        type: "err",
        text: "Valid 10-digit patient mobile number is required.",
      });
      return;
    }

    setSending(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/crm/whatsapp/outbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send_patient_document",
          patientId: patient.id,
          recipientPhone: phone.trim(),
          documentType: selectedType,
          documentId: selectedDocId || null,
          branchId: branchId || patient.branchId || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        const errMsg = data.error || "Failed to send WhatsApp message";
        setFeedback({
          type: "err",
          text: errMsg,
          is404: errMsg.includes("404") || data.code === "WEBHOOK_NOT_CONFIGURED",
        });
        return;
      }

      setFeedback({
        type: "ok",
        text: `Delivered to ${patient.fullName} via WhatsApp (${data.eventType || activeTemplateKey}).`,
      });
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to send WhatsApp message",
      });
    } finally {
      setSending(false);
    }
  };

  const docCards: Array<{
    type: PatientWhatsAppDocType;
    title: string;
    icon: React.ComponentType<{ className?: string }>;
    count: number;
    availableText: string;
    emptyText: string;
    options: Array<{ id: string; label: string }>;
  }> = [
    {
      type: "prescription",
      title: "Prescription (Rx)",
      icon: FileText,
      count: prescriptions.length,
      availableText: prescriptions[0]
        ? `Latest: ${prescriptions[0].diagnosis || "OPD Rx"} (${new Date(prescriptions[0].createdAt).toLocaleDateString("en-IN")})`
        : "",
      emptyText: "Not created yet — no prescription on file for this patient",
      options: prescriptions.map((rx) => ({
        id: rx.id,
        label: `${rx.diagnosis || "OPD Prescription"} · ${new Date(rx.createdAt).toLocaleDateString("en-IN")}${rx.doctorName ? ` (${rx.doctorName})` : ""}`,
      })),
    },
    {
      type: "invoice",
      title: "Invoice / Billing Receipt",
      icon: Receipt,
      count: invoices.length,
      availableText: invoices[0]
        ? `Latest: ${invoices[0].invoiceNumber} · ₹${Number(invoices[0].grandTotal ?? invoices[0].totalAmount ?? 0).toLocaleString("en-IN")} (${invoices[0].status})`
        : "",
      emptyText: "Not created yet — no invoice or bill found for this patient",
      options: invoices.map((inv) => ({
        id: inv.id,
        label: `${inv.invoiceNumber} · ₹${Number(inv.grandTotal ?? inv.totalAmount ?? 0).toLocaleString("en-IN")} (${inv.status})`,
      })),
    },
    {
      type: "medical_record",
      title: "Medical Record & Visit Summary",
      icon: ClipboardList,
      count: workups.length,
      availableText: workups[0]
        ? `Latest: ${workups[0].workupReason.replace(/_/g, " ")} (${workups[0].consultationDate})`
        : "",
      emptyText: "Not created yet — no OPD workup or clinical summary on file",
      options: workups.map((wk) => ({
        id: wk.id,
        label: `${wk.workupReason.replace(/_/g, " ")} · ${wk.consultationDate}${wk.doctorName ? ` (${wk.doctorName})` : ""}`,
      })),
    },
    {
      type: "appointment",
      title: "Appointment Confirmation",
      icon: Calendar,
      count: appointments.length,
      availableText: appointments[0]
        ? `Latest: ${appointments[0].appointmentDate} at ${appointments[0].timeSlot}${appointments[0].tokenNumber ? ` (#${appointments[0].tokenNumber})` : ""}`
        : "",
      emptyText: "Unavailable — no appointments booked for this patient",
      options: appointments.map((apt) => ({
        id: apt.id,
        label: `${apt.appointmentDate} · ${apt.timeSlot}${apt.tokenNumber ? ` (#${apt.tokenNumber})` : ""}${apt.doctorName ? ` · ${apt.doctorName}` : ""}`,
      })),
    },
  ];

  const selectedCard = docCards.find((c) => c.type === selectedType) || null;
  const anyAvailable = docCards.some((c) => c.count > 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
            <MessageSquare className="h-4 w-4 text-emerald-600" />
            Send to Patient via WhatsApp
          </DialogTitle>
          {patient && (
            <DialogDescription className="text-xs text-slate-500">
              Patient: <strong className="text-slate-700">{patient.fullName}</strong>
              {patient.uhid ? ` (${patient.uhid})` : ""}
            </DialogDescription>
          )}
        </DialogHeader>

        {patient && (
          <div className="space-y-3.5 py-1 text-xs">
            {/* Mobile Number */}
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                WhatsApp Mobile Number
              </label>
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="10-digit mobile number"
                className="h-8 text-xs tabular-nums"
              />
            </div>

            {/* Real Document Selector with Availability Status */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-slate-700">
                  Select Document to Send
                </label>
                <Link
                  href="/settings/notifications"
                  className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-600 hover:underline"
                >
                  WhatsApp Templates
                  <ExternalLink className="h-2.5 w-2.5" />
                </Link>
              </div>

              {loadingRecords ? (
                <div className="space-y-2">
                  {[1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="h-14 animate-pulse rounded-lg border border-slate-200 bg-slate-50"
                    />
                  ))}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {docCards.map((card) => {
                    const Icon = card.icon;
                    const isAvailable = card.count > 0;
                    const isSelected = selectedType === card.type && isAvailable;

                    return (
                      <button
                        key={card.type}
                        type="button"
                        disabled={!isAvailable}
                        onClick={() => isAvailable && handleSelectType(card.type)}
                        className={cn(
                          "w-full rounded-lg border p-2.5 text-left transition",
                          !isAvailable
                            ? "cursor-not-allowed border-slate-200/80 bg-slate-50/70 opacity-65"
                            : isSelected
                            ? "border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-200"
                            : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                            <Icon
                              className={cn(
                                "h-3.5 w-3.5",
                                isAvailable ? "text-emerald-600" : "text-slate-400"
                              )}
                            />
                            {card.title}
                          </span>
                          {isAvailable ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 tabular-nums">
                              <CheckCircle2 className="h-2.5 w-2.5" />
                              Available ({card.count})
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                              <Ban className="h-2.5 w-2.5" />
                              Not Created
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {isAvailable ? card.availableText : card.emptyText}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Specific Record Picker when multiple records exist */}
            {selectedCard && selectedCard.options.length > 1 && (
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Choose Specific {selectedCard.title}
                </label>
                <select
                  value={selectedDocId}
                  onChange={(e) => setSelectedDocId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-emerald-500 focus:outline-none"
                >
                  {selectedCard.options.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Live Notification Settings Template Preview */}
            {selectedType && previewText && (
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowPreview((p) => !p)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700"
                  >
                    <Eye className="h-3 w-3 text-emerald-600" />
                    Template Preview ({activeTemplateKey})
                  </button>
                  <span className="text-[10px] text-slate-400">
                    From Notification Settings
                  </span>
                </div>
                {showPreview && (
                  <pre className="mt-2 max-h-36 overflow-y-auto whitespace-pre-wrap rounded-md border border-emerald-200/70 bg-white p-2.5 font-sans text-[11px] leading-relaxed text-slate-700">
                    {previewText}
                  </pre>
                )}
              </div>
            )}

            {!loadingRecords && !anyAvailable && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                <span>
                  No prescriptions, invoices, medical records, or appointments have been
                  created for this patient yet. Create a document first before sending via
                  WhatsApp.
                </span>
              </div>
            )}

            {/* Feedback Banner */}
            {feedback && (
              <div
                className={cn(
                  "rounded-lg border p-2.5 text-[11px] font-medium space-y-1.5",
                  feedback.type === "ok"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-rose-200 bg-rose-50 text-rose-700"
                )}
              >
                <p>{feedback.text}</p>
                {feedback.is404 && (
                  <Link
                    href="/settings/clinic"
                    className="inline-flex items-center gap-1 font-bold text-rose-800 underline hover:text-rose-950"
                  >
                    Verify Broadcast Webhook URL in Settings → Clinic Profile
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                )}
              </div>
            )}

            {/* Footer */}
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-2.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOpenChange(false)}
                className="h-8 text-xs"
              >
                Close
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={sending || loadingRecords || !selectedType || !anyAvailable}
                onClick={handleSend}
                className="h-8 gap-1.5 bg-emerald-600 text-xs font-bold hover:bg-emerald-700"
              >
                {sending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                Send on WhatsApp
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
