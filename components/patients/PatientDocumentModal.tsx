"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  FileText,
  Pill,
  Receipt,
  Calendar,
  Eye,
  Pencil,
  Printer,
  Send,
  Loader2,
  CheckCircle2,
  Clock,
  Lock,
  Plus,
  Trash2,
  ExternalLink,
  AlertCircle,
  Stethoscope,
  Activity,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { OPD_WORKUP_META, type OpdWorkupReason } from "@/lib/validations/opd-workup";
import { formatCurrencyINR } from "@/utils/formatting";

export interface PatientAppointmentRecord {
  id: string;
  appointmentDate: string;
  timeSlot: string;
  status: string;
  priority?: string | null;
  tokenNumber: number | null;
  department: string;
  chiefComplaints: string | null;
  consultationFee?: string | number | null;
  consultationNotes?: string | null;
  diagnosisSummary?: string | null;
  treatmentPlan?: string | null;
  isPaid?: boolean | null;
  isWalkIn?: boolean;
  doctorId: string;
  doctorName: string | null;
  branchId: string | null;
  branchName: string | null;
  branchCode: string | null;
}

export interface PatientWorkupRecord {
  id: string;
  consultationNumber?: string | null;
  appointmentId: string | null;
  doctorRecordId?: string | null;
  doctorName?: string | null;
  consultationDate: string;
  workupReason: OpdWorkupReason;
  status: "DRAFT" | "FINALIZED";
  chiefComplaints?: string[] | null;
  historyOfPresentIllness?: string | null;
  physicalExamination?: string | null;
  diagnoses?: Array<{ icdCode?: string; description: string; isPrimary?: boolean }> | null;
  labInvestigations?: string[] | null;
  advice?: string | null;
  followUpDate?: string | null;
  workupDataJson?: Record<string, unknown> | null;
  systolicBp?: number | null;
  diastolicBp?: number | null;
  pulseRate?: number | null;
  temperature?: string | null;
  respiratoryRate?: number | null;
  spo2?: number | null;
  heightCm?: string | null;
  weightKg?: string | null;
  bmi?: string | null;
  bloodSugarRandom?: number | null;
  finalizedAt: string | null;
  createdAt?: string;
  updatedAt: string;
}

export interface RxItemRecord {
  brandName?: string;
  genericName?: string;
  dosage?: string;
  frequency?: string;
  durationDays?: number;
  instructions?: string;
}

export interface PatientPrescriptionRecord {
  id: string;
  appointmentId?: string | null;
  doctorId?: string | null;
  doctorName?: string | null;
  status: string;
  chiefComplaint: string | null;
  diagnosis: string | null;
  followUpDate: string | null;
  itemsJson: RxItemRecord[] | null;
  createdAt: string;
  approvedAt: string | null;
}

export interface InvoiceItemRecord {
  id?: string;
  description?: string;
  tariffName?: string;
  name?: string;
  quantity?: number;
  qty?: number;
  unitPrice?: number;
  rate?: number;
  discountPercent?: number;
  taxRatePercent?: number;
  discount?: number;
  tax?: number;
  totalPrice?: number;
  amount?: number;
  category?: "consultation" | "procedure" | "medicine" | "lab_test" | "nursing" | "room_rent" | "other";
}

export interface PatientInvoiceRecord {
  id: string;
  invoiceNumber: string;
  status: string;
  invoiceType?: string;
  items?: InvoiceItemRecord[] | null;
  itemsJson?: InvoiceItemRecord[] | null;
  subtotal: string | number;
  taxTotal?: string | number;
  taxAmount?: string | number;
  discountTotal?: string | number;
  grandTotal?: string | number;
  totalAmount?: string | number;
  amountPaid?: string | number;
  balanceDue?: string | number;
  paymentStatus?: string;
  paymentMode?: string;
  notes: string | null;
  createdAt: string;
  updatedAt?: string;
}

export type PatientDocumentSelection =
  | { type: "workup"; data: PatientWorkupRecord }
  | { type: "prescription"; data: PatientPrescriptionRecord }
  | { type: "invoice"; data: PatientInvoiceRecord }
  | { type: "appointment"; data: PatientAppointmentRecord };

interface InvoicePaymentRow {
  id: string;
  receiptNumber: string;
  amount: string;
  paymentMode: string;
  paymentTimestamp: string;
}

interface PatientDocumentModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialMode: "view" | "edit";
  doc: PatientDocumentSelection | null;
  patientId: string;
  patientName: string;
  onSaved: () => Promise<void> | void;
  onPrint: (doc: PatientDocumentSelection) => void;
  onSendToPatient: (doc: PatientDocumentSelection) => void;
}

export function formatWorkupKey(key: string): string {
  return key
    .replace(/([A-Z])/g, " $1")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

export function formatWorkupValue(val: unknown): string {
  if (val === null || val === undefined || val === "") return "—";
  if (typeof val === "boolean") return val ? "Yes" : "No";
  if (Array.isArray(val)) return val.map((v) => String(v)).join(", ");
  if (typeof val === "object") {
    return Object.entries(val as Record<string, unknown>)
      .filter(([, v]) => v !== null && v !== undefined && v !== "")
      .map(([k, v]) => `${formatWorkupKey(k)}: ${String(v)}`)
      .join(" | ");
  }
  return String(val);
}

export function PatientDocumentModal({
  open,
  onOpenChange,
  initialMode,
  doc,
  patientId,
  patientName,
  onSaved,
  onPrint,
  onSendToPatient,
}: PatientDocumentModalProps) {
  const [mode, setMode] = useState<"view" | "edit">(initialMode);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  // Invoice payment history (fetched when viewing an invoice)
  const [invoicePayments, setInvoicePayments] = useState<InvoicePaymentRow[]>([]);
  const [loadingInvoiceExtra, setLoadingInvoiceExtra] = useState(false);

  // Workup edit state
  const [workupForm, setWorkupForm] = useState({
    chiefComplaintsText: "",
    historyOfPresentIllness: "",
    physicalExamination: "",
    advice: "",
    followUpDate: "",
    systolicBp: "",
    diastolicBp: "",
    pulseRate: "",
    temperature: "",
    spo2: "",
    weightKg: "",
    heightCm: "",
    bloodSugarRandom: "",
    workupDataJson: {} as Record<string, unknown>,
  });

  // Prescription edit state
  const [rxForm, setRxForm] = useState({
    chiefComplaint: "",
    diagnosis: "",
    followUpDate: "",
    items: [] as Array<{
      brandName: string;
      genericName: string;
      dosage: string;
      frequency: string;
      durationDays: number;
      instructions: string;
    }>,
  });

  // Invoice edit state
  const [invoiceForm, setInvoiceForm] = useState({
    notes: "",
    items: [] as Array<{
      description: string;
      quantity: number;
      unitPrice: number;
      discountPercent: number;
      taxRatePercent: number;
      category: "consultation" | "procedure" | "medicine" | "lab_test" | "nursing" | "room_rent" | "other";
    }>,
  });

  // Appointment edit state
  const [apptForm, setApptForm] = useState({
    status: "scheduled",
    priority: "normal",
    appointmentDate: "",
    timeSlot: "",
    chiefComplaints: "",
    diagnosisSummary: "",
    consultationNotes: "",
    treatmentPlan: "",
  });

  useEffect(() => {
    setMode(initialMode);
    setSaveError(null);
    setSaveSuccess(null);
    setInvoicePayments([]);

    if (!doc) return;

    if (doc.type === "workup") {
      const w = doc.data;
      setWorkupForm({
        chiefComplaintsText: (w.chiefComplaints || []).join(", "),
        historyOfPresentIllness: w.historyOfPresentIllness || "",
        physicalExamination: w.physicalExamination || "",
        advice: w.advice || "",
        followUpDate: w.followUpDate || "",
        systolicBp: w.systolicBp != null ? String(w.systolicBp) : "",
        diastolicBp: w.diastolicBp != null ? String(w.diastolicBp) : "",
        pulseRate: w.pulseRate != null ? String(w.pulseRate) : "",
        temperature: w.temperature || "",
        spo2: w.spo2 != null ? String(w.spo2) : "",
        weightKg: w.weightKg || "",
        heightCm: w.heightCm || "",
        bloodSugarRandom: w.bloodSugarRandom != null ? String(w.bloodSugarRandom) : "",
        workupDataJson: { ...(w.workupDataJson || {}) },
      });
    } else if (doc.type === "prescription") {
      const rx = doc.data;
      setRxForm({
        chiefComplaint: rx.chiefComplaint || "",
        diagnosis: rx.diagnosis || "",
        followUpDate: rx.followUpDate ? rx.followUpDate.slice(0, 10) : "",
        items: (rx.itemsJson || []).map((it) => ({
          brandName: it.brandName || it.genericName || "",
          genericName: it.genericName || "",
          dosage: it.dosage || "1-0-1",
          frequency: it.frequency || "Twice daily",
          durationDays: Number(it.durationDays || 5),
          instructions: it.instructions || "",
        })),
      });
    } else if (doc.type === "invoice") {
      const inv = doc.data;
      const rawItems = inv.items || inv.itemsJson || [];
      setInvoiceForm({
        notes: inv.notes || "",
        items: rawItems.map((it) => ({
          description: it.description || it.tariffName || it.name || "Service",
          quantity: Number(it.quantity ?? it.qty ?? 1),
          unitPrice: Number(it.unitPrice ?? it.rate ?? 0),
          discountPercent: Number(it.discountPercent ?? 0),
          taxRatePercent: Number(it.taxRatePercent ?? 0),
          category: it.category || "consultation",
        })),
      });

      if (open) {
        setLoadingInvoiceExtra(true);
        fetch(`/api/crm/invoices/${inv.id}`)
          .then((r) => r.json())
          .then((res) => {
            if (res.success && Array.isArray(res.payments)) {
              setInvoicePayments(res.payments);
            }
          })
          .catch(() => {})
          .finally(() => setLoadingInvoiceExtra(false));
      }
    } else if (doc.type === "appointment") {
      const a = doc.data;
      setApptForm({
        status: a.status || "scheduled",
        priority: a.priority || "normal",
        appointmentDate: a.appointmentDate || "",
        timeSlot: a.timeSlot || "",
        chiefComplaints: a.chiefComplaints || "",
        diagnosisSummary: a.diagnosisSummary || "",
        consultationNotes: a.consultationNotes || "",
        treatmentPlan: a.treatmentPlan || "",
      });
    }
  }, [doc, initialMode, open]);

  if (!doc) return null;

  const isLockedForEdit =
    (doc.type === "prescription" && doc.data.status === "APPROVED") ||
    (doc.type === "invoice" && doc.data.status !== "DRAFT");

  const handleSave = async () => {
    setSaving(true);
    setSaveError(null);
    setSaveSuccess(null);
    try {
      if (doc.type === "workup") {
        const res = await fetch(`/api/crm/opd/consultations/${doc.data.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chiefComplaints: workupForm.chiefComplaintsText
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
            historyOfPresentIllness: workupForm.historyOfPresentIllness.trim() || null,
            physicalExamination: workupForm.physicalExamination.trim() || null,
            advice: workupForm.advice.trim() || null,
            followUpDate: workupForm.followUpDate.trim() || null,
            systolicBp: workupForm.systolicBp ? Number(workupForm.systolicBp) : null,
            diastolicBp: workupForm.diastolicBp ? Number(workupForm.diastolicBp) : null,
            pulseRate: workupForm.pulseRate ? Number(workupForm.pulseRate) : null,
            temperature: workupForm.temperature.trim() || null,
            spo2: workupForm.spo2 ? Number(workupForm.spo2) : null,
            weightKg: workupForm.weightKg.trim() || null,
            heightCm: workupForm.heightCm.trim() || null,
            bloodSugarRandom: workupForm.bloodSugarRandom
              ? Number(workupForm.bloodSugarRandom)
              : null,
            workupDataJson: workupForm.workupDataJson,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.success) {
          throw new Error(json.error || "Failed to update workup");
        }
      } else if (doc.type === "prescription") {
        const res = await fetch(`/api/crm/prescriptions/${doc.data.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chiefComplaint: rxForm.chiefComplaint.trim() || null,
            diagnosis: rxForm.diagnosis.trim() || null,
            followUpDate: rxForm.followUpDate.trim() || null,
            items: rxForm.items
              .filter((it) => it.brandName.trim())
              .map((it) => ({
                brandName: it.brandName.trim(),
                genericName: it.genericName.trim() || null,
                dosage: it.dosage.trim() || "1-0-1",
                frequency: it.frequency.trim() || "Daily",
                durationDays: Math.max(1, Math.min(365, Number(it.durationDays) || 5)),
                instructions: it.instructions.trim() || undefined,
              })),
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.success) {
          throw new Error(json.error || "Failed to update prescription");
        }
      } else if (doc.type === "invoice") {
        const validItems = invoiceForm.items.filter((it) => it.description.trim());
        if (validItems.length === 0) {
          throw new Error("At least one line item with a description is required.");
        }
        const res = await fetch(`/api/crm/invoices/${doc.data.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            notes: invoiceForm.notes.trim() || null,
            items: validItems,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.success) {
          throw new Error(json.error || "Failed to update invoice");
        }
      } else if (doc.type === "appointment") {
        const res = await fetch(`/api/crm/appointments/${doc.data.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: apptForm.status,
            priority: apptForm.priority,
            appointmentDate: apptForm.appointmentDate,
            timeSlot: apptForm.timeSlot,
            chiefComplaints: apptForm.chiefComplaints.trim() || undefined,
            diagnosisSummary: apptForm.diagnosisSummary.trim() || null,
            consultationNotes: apptForm.consultationNotes.trim() || null,
            treatmentPlan: apptForm.treatmentPlan.trim() || null,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.success) {
          throw new Error(json.error || "Failed to update appointment");
        }
      }

      setSaveSuccess("Changes saved successfully.");
      await onSaved();
      setMode("view");
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Failed to save changes");
    } finally {
      setSaving(false);
    }
  };

  const docMeta = (() => {
    switch (doc.type) {
      case "workup":
        return {
          title: OPD_WORKUP_META[doc.data.workupReason]?.label || doc.data.workupReason,
          subtitle: `${doc.data.consultationNumber || "OPD Workup"} • ${doc.data.consultationDate}`,
          status: doc.data.status,
          icon: FileText,
        };
      case "prescription":
        return {
          title: doc.data.diagnosis || "OPD Prescription (Rx)",
          subtitle: `${patientName} • ${new Date(doc.data.createdAt).toLocaleDateString("en-IN")}`,
          status: doc.data.status,
          icon: Pill,
        };
      case "invoice":
        return {
          title: `Invoice ${doc.data.invoiceNumber}`,
          subtitle: `${patientName} • ${new Date(doc.data.createdAt).toLocaleDateString("en-IN")}`,
          status: doc.data.status,
          icon: Receipt,
        };
      case "appointment":
        return {
          title: `Appointment ${doc.data.tokenNumber ? `#${doc.data.tokenNumber}` : ""}`,
          subtitle: `${doc.data.appointmentDate} · ${doc.data.timeSlot}`,
          status: doc.data.status.replace("_", " ").toUpperCase(),
          icon: Calendar,
        };
    }
  })();

  const Icon = docMeta.icon;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] p-0 overflow-hidden flex flex-col">
        {/* Modal Header */}
        <DialogHeader className="px-5 py-4 border-b border-slate-200 bg-slate-50/90 shrink-0">
          <div className="flex flex-wrap items-start justify-between gap-3 pr-7">
            <div className="flex items-start gap-3">
              <div className="h-9 w-9 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center shrink-0">
                <Icon className="h-4 w-4 text-blue-600" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <DialogTitle className="text-base font-bold text-slate-900">
                    {docMeta.title}
                  </DialogTitle>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase",
                      docMeta.status === "FINALIZED" ||
                        docMeta.status === "APPROVED" ||
                        docMeta.status === "PAID" ||
                        docMeta.status === "COMPLETED"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : "border-amber-200 bg-amber-50 text-amber-700"
                    )}
                  >
                    {docMeta.status === "FINALIZED" || docMeta.status === "APPROVED" ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : (
                      <Clock className="h-3 w-3" />
                    )}
                    {docMeta.status}
                  </span>
                </div>
                <DialogDescription className="text-xs text-slate-500 mt-0.5">
                  {docMeta.subtitle}
                </DialogDescription>
              </div>
            </div>

            {/* View / Edit Segmented Control */}
            <div className="flex items-center bg-slate-200/80 p-0.5 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => {
                  setMode("view");
                  setSaveError(null);
                }}
                className={cn(
                  "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-all",
                  mode === "view"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                )}
              >
                <Eye className="h-3 w-3" />
                View
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("edit");
                  setSaveSuccess(null);
                  setSaveError(null);
                }}
                className={cn(
                  "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-all",
                  mode === "edit"
                    ? "bg-white text-blue-700 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                )}
              >
                {isLockedForEdit ? <Lock className="h-3 w-3" /> : <Pencil className="h-3 w-3" />}
                Edit
              </button>
            </div>
          </div>
        </DialogHeader>

        {/* Scrollable Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4 text-xs">
          {saveError && (
            <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700 font-medium">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{saveError}</span>
            </div>
          )}
          {saveSuccess && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800 font-medium">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{saveSuccess}</span>
            </div>
          )}

          {/* ==================== 1. MEDICAL WORKUP ==================== */}
          {doc.type === "workup" && mode === "view" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    Consulting Doctor
                  </span>
                  <span className="font-semibold text-slate-900">
                    {doc.data.doctorName || "Attending Clinician"}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    Consultation Date
                  </span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {doc.data.consultationDate}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    Follow-Up Date
                  </span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {doc.data.followUpDate || "Not specified"}
                  </span>
                </div>
              </div>

              {/* Vitals Strip */}
              {(doc.data.systolicBp ||
                doc.data.pulseRate ||
                doc.data.temperature ||
                doc.data.spo2 ||
                doc.data.weightKg ||
                doc.data.bloodSugarRandom) && (
                <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <Activity className="h-3.5 w-3.5 text-blue-600" />
                    Recorded Vitals
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {doc.data.systolicBp && (
                      <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
                        <span className="text-[10px] text-slate-500 block">BP</span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {doc.data.systolicBp}/{doc.data.diastolicBp || "—"} mmHg
                        </span>
                      </div>
                    )}
                    {doc.data.pulseRate && (
                      <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
                        <span className="text-[10px] text-slate-500 block">Pulse</span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {doc.data.pulseRate} bpm
                        </span>
                      </div>
                    )}
                    {doc.data.temperature && (
                      <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
                        <span className="text-[10px] text-slate-500 block">Temp</span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {doc.data.temperature} °F
                        </span>
                      </div>
                    )}
                    {doc.data.spo2 && (
                      <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
                        <span className="text-[10px] text-slate-500 block">SpO2</span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {doc.data.spo2}%
                        </span>
                      </div>
                    )}
                    {doc.data.weightKg && (
                      <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
                        <span className="text-[10px] text-slate-500 block">Weight</span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {doc.data.weightKg} kg
                        </span>
                      </div>
                    )}
                    {doc.data.heightCm && (
                      <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
                        <span className="text-[10px] text-slate-500 block">Height</span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {doc.data.heightCm} cm
                        </span>
                      </div>
                    )}
                    {doc.data.bloodSugarRandom && (
                      <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
                        <span className="text-[10px] text-slate-500 block">RBS</span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {doc.data.bloodSugarRandom} mg/dL
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Clinical Findings */}
              <div className="space-y-2.5 rounded-xl border border-slate-200 p-4">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block mb-0.5">
                    Chief Complaints
                  </span>
                  <p className="text-slate-900 font-medium">
                    {(doc.data.chiefComplaints || []).length > 0
                      ? doc.data.chiefComplaints!.join(", ")
                      : "No chief complaints recorded"}
                  </p>
                </div>
                {doc.data.historyOfPresentIllness && (
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block mb-0.5">
                      History of Present Illness
                    </span>
                    <p className="text-slate-800 whitespace-pre-wrap">
                      {doc.data.historyOfPresentIllness}
                    </p>
                  </div>
                )}
                {doc.data.physicalExamination && (
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block mb-0.5">
                      Physical / Clinical Examination
                    </span>
                    <p className="text-slate-800 whitespace-pre-wrap">
                      {doc.data.physicalExamination}
                    </p>
                  </div>
                )}
                {(doc.data.diagnoses || []).length > 0 && (
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">
                      Diagnoses
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {doc.data.diagnoses!.map((d, i) => (
                        <span
                          key={i}
                          className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 font-semibold text-blue-800"
                        >
                          {d.icdCode ? `[${d.icdCode}] ` : ""}
                          {d.description}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {doc.data.advice && (
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block mb-0.5">
                      Clinical Advice &amp; Instructions
                    </span>
                    <p className="text-slate-800 whitespace-pre-wrap">{doc.data.advice}</p>
                  </div>
                )}
              </div>

              {/* Specialty Workup Data (Excludes internal-only dictation transcript) */}
              {Object.entries(doc.data.workupDataJson || {}).filter(
                ([k, val]) =>
                  k !== "internalDictationTranscript" &&
                  k !== "source" &&
                  k !== "capturedAt" &&
                  val !== null &&
                  val !== undefined &&
                  val !== ""
              ).length > 0 && (
                <div className="rounded-xl border border-slate-200 p-4 space-y-2.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Structured Specialty Workup Fields
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {Object.entries(doc.data.workupDataJson || {})
                      .filter(
                        ([k, val]) =>
                          k !== "internalDictationTranscript" &&
                          k !== "source" &&
                          k !== "capturedAt" &&
                          val !== null &&
                          val !== undefined &&
                          val !== ""
                      )
                      .map(([k, v]) => (
                        <div
                          key={k}
                          className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2"
                        >
                          <div className="text-[10px] font-bold uppercase text-slate-400">
                            {formatWorkupKey(k)}
                          </div>
                          <div className="text-slate-900 font-medium mt-0.5 break-words">
                            {formatWorkupValue(v)}
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {/* Internal-Only Verbatim Dictation Reference (Never Printed / Shared with Patient) */}
              {typeof doc.data.workupDataJson?.internalDictationTranscript === "string" &&
                doc.data.workupDataJson.internalDictationTranscript.trim().length > 0 && (
                  <details className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-2.5 print:hidden">
                    <summary className="cursor-pointer text-[11px] font-semibold text-slate-600 hover:text-slate-900 select-none">
                      Internal Doctor Dictation Transcript (Staff Reference Only — Excluded from Patient Printouts)
                    </summary>
                    <p className="mt-2 pt-2 border-t border-slate-200/80 text-xs text-slate-600 italic whitespace-pre-wrap leading-relaxed">
                      &ldquo;{String(doc.data.workupDataJson.internalDictationTranscript)}&rdquo;
                    </p>
                  </details>
                )}
            </div>
          )}

          {doc.type === "workup" && mode === "edit" && (
            <div className="space-y-3">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Chief Complaints (comma-separated)
                </label>
                <Input
                  value={workupForm.chiefComplaintsText}
                  onChange={(e) =>
                    setWorkupForm({ ...workupForm, chiefComplaintsText: e.target.value })
                  }
                  placeholder="e.g. Blurred vision, Eye strain"
                  className="h-8 text-xs"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">BP Systolic</label>
                  <Input
                    type="number"
                    value={workupForm.systolicBp}
                    onChange={(e) => setWorkupForm({ ...workupForm, systolicBp: e.target.value })}
                    className="h-8 text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">BP Diastolic</label>
                  <Input
                    type="number"
                    value={workupForm.diastolicBp}
                    onChange={(e) =>
                      setWorkupForm({ ...workupForm, diastolicBp: e.target.value })
                    }
                    className="h-8 text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Pulse (bpm)</label>
                  <Input
                    type="number"
                    value={workupForm.pulseRate}
                    onChange={(e) => setWorkupForm({ ...workupForm, pulseRate: e.target.value })}
                    className="h-8 text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">SpO2 (%)</label>
                  <Input
                    type="number"
                    value={workupForm.spo2}
                    onChange={(e) => setWorkupForm({ ...workupForm, spo2: e.target.value })}
                    className="h-8 text-xs tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  History of Present Illness
                </label>
                <Textarea
                  rows={2}
                  value={workupForm.historyOfPresentIllness}
                  onChange={(e) =>
                    setWorkupForm({ ...workupForm, historyOfPresentIllness: e.target.value })
                  }
                  className="min-h-[56px] text-xs"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Physical / Clinical Examination
                </label>
                <Textarea
                  rows={2}
                  value={workupForm.physicalExamination}
                  onChange={(e) =>
                    setWorkupForm({ ...workupForm, physicalExamination: e.target.value })
                  }
                  className="min-h-[56px] text-xs"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="sm:col-span-2">
                  <label className="font-semibold text-slate-700 block mb-1">
                    Clinical Advice &amp; Instructions
                  </label>
                  <Textarea
                    rows={2}
                    value={workupForm.advice}
                    onChange={(e) => setWorkupForm({ ...workupForm, advice: e.target.value })}
                    className="min-h-[56px] text-xs"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Follow-Up Date</label>
                  <Input
                    type="date"
                    value={workupForm.followUpDate}
                    onChange={(e) =>
                      setWorkupForm({ ...workupForm, followUpDate: e.target.value })
                    }
                    className="h-8 text-xs"
                  />
                </div>
              </div>

              {Object.keys(workupForm.workupDataJson).length > 0 && (
                <div className="rounded-xl border border-slate-200 p-3 space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Specialty Fields
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {Object.entries(workupForm.workupDataJson).map(([k, v]) => {
                      if (typeof v === "object" && v !== null) return null;
                      return (
                        <div key={k}>
                          <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">
                            {formatWorkupKey(k)}
                          </label>
                          <Input
                            value={v === null || v === undefined ? "" : String(v)}
                            onChange={(e) =>
                              setWorkupForm((prev) => ({
                                ...prev,
                                workupDataJson: {
                                  ...prev.workupDataJson,
                                  [k]: e.target.value,
                                },
                              }))
                            }
                            className="h-7 text-xs"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ==================== 2. PRESCRIPTION ==================== */}
          {doc.type === "prescription" && mode === "view" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    Prescribing Doctor
                  </span>
                  <span className="font-semibold text-slate-900">
                    {doc.data.doctorName || "Consulting Doctor"}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    Chief Complaint
                  </span>
                  <span className="font-medium text-slate-900">
                    {doc.data.chiefComplaint || "—"}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    Follow-Up Date
                  </span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {doc.data.followUpDate
                      ? new Date(doc.data.followUpDate).toLocaleDateString("en-IN")
                      : "Not specified"}
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="bg-slate-50 px-3.5 py-2 border-b border-slate-200 font-bold text-[11px] uppercase tracking-wider text-slate-600">
                  Prescribed Medicines ({(doc.data.itemsJson || []).length})
                </div>
                {(doc.data.itemsJson || []).length === 0 ? (
                  <div className="p-4 text-center text-slate-500">No medicines listed.</div>
                ) : (
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 text-[11px] font-semibold text-slate-500">
                        <th className="py-2 px-3">Medicine</th>
                        <th className="py-2 px-3">Dosage</th>
                        <th className="py-2 px-3">Frequency</th>
                        <th className="py-2 px-3">Duration</th>
                        <th className="py-2 px-3">Instructions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {doc.data.itemsJson!.map((m, idx) => (
                        <tr key={idx}>
                          <td className="py-2 px-3 font-semibold text-slate-900">
                            {m.brandName || m.genericName || "Medicine"}
                            {m.genericName && m.brandName && (
                              <span className="block text-[10px] font-normal text-slate-500">
                                {m.genericName}
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-slate-700">{m.dosage || "—"}</td>
                          <td className="py-2 px-3 text-slate-700">{m.frequency || "—"}</td>
                          <td className="py-2 px-3 text-slate-700 tabular-nums">
                            {m.durationDays ? `${m.durationDays} days` : "—"}
                          </td>
                          <td className="py-2 px-3 text-slate-600">{m.instructions || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {doc.type === "prescription" && mode === "edit" && (
            <div className="space-y-3">
              {doc.data.status === "APPROVED" ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-2">
                  <div className="flex items-center gap-2 font-bold text-amber-900">
                    <Lock className="h-4 w-4" />
                    Approved Prescription is Clinically Locked
                  </div>
                  <p className="text-amber-800">
                    Signed and approved prescriptions cannot be altered for patient safety. You can
                    print, send this prescription to the patient, or open OPD Clinical to create a
                    new revised prescription.
                  </p>
                  <Link
                    href={`/opd?patientId=${patientId}${
                      doc.data.appointmentId ? `&appointmentId=${doc.data.appointmentId}` : ""
                    }`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open in OPD Clinical
                  </Link>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">
                        Chief Complaint
                      </label>
                      <Input
                        value={rxForm.chiefComplaint}
                        onChange={(e) =>
                          setRxForm({ ...rxForm, chiefComplaint: e.target.value })
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">Diagnosis</label>
                      <Input
                        value={rxForm.diagnosis}
                        onChange={(e) => setRxForm({ ...rxForm, diagnosis: e.target.value })}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">
                        Follow-Up Date
                      </label>
                      <Input
                        type="date"
                        value={rxForm.followUpDate}
                        onChange={(e) =>
                          setRxForm({ ...rxForm, followUpDate: e.target.value })
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-700">Medicines</span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setRxForm((prev) => ({
                            ...prev,
                            items: [
                              ...prev.items,
                              {
                                brandName: "",
                                genericName: "",
                                dosage: "1-0-1",
                                frequency: "Twice daily",
                                durationDays: 5,
                                instructions: "After food",
                              },
                            ],
                          }))
                        }
                        className="h-7 text-xs gap-1"
                      >
                        <Plus className="h-3 w-3" /> Add Medicine
                      </Button>
                    </div>
                    {rxForm.items.map((item, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-12 gap-1.5 items-center rounded-lg border border-slate-200 p-2 bg-slate-50/50"
                      >
                        <Input
                          placeholder="Medicine name"
                          value={item.brandName}
                          onChange={(e) => {
                            const next = [...rxForm.items];
                            next[idx] = { ...next[idx], brandName: e.target.value };
                            setRxForm({ ...rxForm, items: next });
                          }}
                          className="col-span-4 h-7 text-xs bg-white"
                        />
                        <Input
                          placeholder="Dosage"
                          value={item.dosage}
                          onChange={(e) => {
                            const next = [...rxForm.items];
                            next[idx] = { ...next[idx], dosage: e.target.value };
                            setRxForm({ ...rxForm, items: next });
                          }}
                          className="col-span-2 h-7 text-xs bg-white"
                        />
                        <Input
                          placeholder="Frequency"
                          value={item.frequency}
                          onChange={(e) => {
                            const next = [...rxForm.items];
                            next[idx] = { ...next[idx], frequency: e.target.value };
                            setRxForm({ ...rxForm, items: next });
                          }}
                          className="col-span-2 h-7 text-xs bg-white"
                        />
                        <Input
                          type="number"
                          min={1}
                          placeholder="Days"
                          value={item.durationDays}
                          onChange={(e) => {
                            const next = [...rxForm.items];
                            next[idx] = {
                              ...next[idx],
                              durationDays: Number(e.target.value) || 1,
                            };
                            setRxForm({ ...rxForm, items: next });
                          }}
                          className="col-span-1 h-7 text-xs bg-white tabular-nums"
                        />
                        <Input
                          placeholder="Instructions"
                          value={item.instructions}
                          onChange={(e) => {
                            const next = [...rxForm.items];
                            next[idx] = { ...next[idx], instructions: e.target.value };
                            setRxForm({ ...rxForm, items: next });
                          }}
                          className="col-span-2 h-7 text-xs bg-white"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setRxForm((prev) => ({
                              ...prev,
                              items: prev.items.filter((_, i) => i !== idx),
                            }))
                          }
                          className="col-span-1 flex justify-center text-rose-500 hover:text-rose-700 cursor-pointer"
                          title="Remove"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {/* ==================== 3. INVOICE / BILL ==================== */}
          {doc.type === "invoice" && mode === "view" && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    Payment Status
                  </span>
                  <span className="font-bold uppercase text-slate-900">
                    {doc.data.paymentStatus || doc.data.status}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    Payment Mode
                  </span>
                  <span className="font-semibold uppercase text-slate-900">
                    {doc.data.paymentMode || "—"}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    Amount Paid
                  </span>
                  <span className="font-bold text-emerald-700 tabular-nums">
                    {formatCurrencyINR(Number(doc.data.amountPaid || 0))}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    Balance Due
                  </span>
                  <span className="font-bold text-rose-700 tabular-nums">
                    {formatCurrencyINR(Number(doc.data.balanceDue || 0))}
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                      <th className="py-2 px-3">Service / Item</th>
                      <th className="py-2 px-3 text-right">Qty</th>
                      <th className="py-2 px-3 text-right">Rate</th>
                      <th className="py-2 px-3 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(doc.data.items || doc.data.itemsJson || []).map((item, idx) => {
                      const qty = Number(item.quantity ?? item.qty ?? 1);
                      const rate = Number(item.unitPrice ?? item.rate ?? 0);
                      const amt = Number(item.amount ?? item.totalPrice ?? qty * rate);
                      return (
                        <tr key={idx}>
                          <td className="py-2 px-3 font-semibold text-slate-900">
                            {item.description || item.tariffName || item.name || "Service"}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums">{qty}</td>
                          <td className="py-2 px-3 text-right tabular-nums">
                            {formatCurrencyINR(rate)}
                          </td>
                          <td className="py-2 px-3 text-right font-semibold tabular-nums">
                            {formatCurrencyINR(amt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <div className="bg-slate-50 border-t border-slate-200 px-3.5 py-2.5 space-y-1 text-right">
                  <div className="text-slate-600">
                    Subtotal:{" "}
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {formatCurrencyINR(Number(doc.data.subtotal || 0))}
                    </span>
                  </div>
                  {Number(doc.data.discountTotal || 0) > 0 && (
                    <div className="text-emerald-700">
                      Discount: -{formatCurrencyINR(Number(doc.data.discountTotal || 0))}
                    </div>
                  )}
                  {Number(doc.data.taxTotal ?? doc.data.taxAmount ?? 0) > 0 && (
                    <div className="text-slate-600">
                      Tax:{" "}
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {formatCurrencyINR(Number(doc.data.taxTotal ?? doc.data.taxAmount ?? 0))}
                      </span>
                    </div>
                  )}
                  <div className="text-sm font-extrabold text-slate-950">
                    Grand Total:{" "}
                    <span className="tabular-nums">
                      {formatCurrencyINR(Number(doc.data.grandTotal ?? doc.data.totalAmount ?? 0))}
                    </span>
                  </div>
                </div>
              </div>

              {doc.data.notes && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block mb-0.5">
                    Notes
                  </span>
                  <p className="text-slate-800">{doc.data.notes}</p>
                </div>
              )}

              {loadingInvoiceExtra ? (
                <div className="text-slate-400 flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Loading payment receipts...
                </div>
              ) : (
                invoicePayments.length > 0 && (
                  <div className="rounded-xl border border-slate-200 p-3 space-y-1.5">
                    <div className="text-[10px] font-bold uppercase text-slate-500">
                      Recorded Payments
                    </div>
                    {invoicePayments.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between text-xs border-t border-slate-100 pt-1.5"
                      >
                        <span className="font-mono font-semibold text-slate-800">
                          {p.receiptNumber} ({p.paymentMode.toUpperCase()})
                        </span>
                        <span className="font-bold text-emerald-700 tabular-nums">
                          {formatCurrencyINR(Number(p.amount || 0))}
                        </span>
                      </div>
                    ))}
                  </div>
                )
              )}
            </div>
          )}

          {doc.type === "invoice" && mode === "edit" && (
            <div className="space-y-3">
              {doc.data.status !== "DRAFT" ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-2">
                  <div className="flex items-center gap-2 font-bold text-amber-900">
                    <Lock className="h-4 w-4" />
                    {doc.data.status} Invoice is Financially Locked
                  </div>
                  <p className="text-amber-800">
                    Issued or paid invoices cannot be edited directly. Open the Billing console to
                    record payments or view the full invoice ledger.
                  </p>
                  <Link
                    href={`/billing/invoices/${doc.data.id}`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open in Billing Console
                  </Link>
                </div>
              ) : (
                <>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-700">Line Items</span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setInvoiceForm((prev) => ({
                            ...prev,
                            items: [
                              ...prev.items,
                              {
                                description: "",
                                quantity: 1,
                                unitPrice: 0,
                                discountPercent: 0,
                                taxRatePercent: 0,
                                category: "consultation",
                              },
                            ],
                          }))
                        }
                        className="h-7 text-xs gap-1"
                      >
                        <Plus className="h-3 w-3" /> Add Item
                      </Button>
                    </div>
                    {invoiceForm.items.map((item, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-12 gap-1.5 items-center rounded-lg border border-slate-200 p-2 bg-slate-50/50"
                      >
                        <Input
                          placeholder="Service description"
                          value={item.description}
                          onChange={(e) => {
                            const next = [...invoiceForm.items];
                            next[idx] = { ...next[idx], description: e.target.value };
                            setInvoiceForm({ ...invoiceForm, items: next });
                          }}
                          className="col-span-5 h-7 text-xs bg-white"
                        />
                        <Input
                          type="number"
                          min={1}
                          placeholder="Qty"
                          value={item.quantity}
                          onChange={(e) => {
                            const next = [...invoiceForm.items];
                            next[idx] = { ...next[idx], quantity: Number(e.target.value) || 1 };
                            setInvoiceForm({ ...invoiceForm, items: next });
                          }}
                          className="col-span-2 h-7 text-xs bg-white tabular-nums"
                        />
                        <Input
                          type="number"
                          min={0}
                          placeholder="Rate"
                          value={item.unitPrice}
                          onChange={(e) => {
                            const next = [...invoiceForm.items];
                            next[idx] = { ...next[idx], unitPrice: Number(e.target.value) || 0 };
                            setInvoiceForm({ ...invoiceForm, items: next });
                          }}
                          className="col-span-2 h-7 text-xs bg-white tabular-nums"
                        />
                        <Input
                          type="number"
                          min={0}
                          max={100}
                          placeholder="Disc %"
                          value={item.discountPercent}
                          onChange={(e) => {
                            const next = [...invoiceForm.items];
                            next[idx] = {
                              ...next[idx],
                              discountPercent: Number(e.target.value) || 0,
                            };
                            setInvoiceForm({ ...invoiceForm, items: next });
                          }}
                          className="col-span-2 h-7 text-xs bg-white tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setInvoiceForm((prev) => ({
                              ...prev,
                              items: prev.items.filter((_, i) => i !== idx),
                            }))
                          }
                          className="col-span-1 flex justify-center text-rose-500 hover:text-rose-700 cursor-pointer"
                          title="Remove"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">Invoice Notes</label>
                    <Textarea
                      rows={2}
                      value={invoiceForm.notes}
                      onChange={(e) => setInvoiceForm({ ...invoiceForm, notes: e.target.value })}
                      className="min-h-[56px] text-xs"
                    />
                  </div>
                </>
              )}
            </div>
          )}

          {/* ==================== 4. APPOINTMENT ==================== */}
          {doc.type === "appointment" && mode === "view" && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    Doctor
                  </span>
                  <span className="font-semibold text-slate-900 flex items-center gap-1 mt-0.5">
                    <Stethoscope className="h-3.5 w-3.5 text-blue-600" />
                    {doc.data.doctorName || "Consulting Doctor"}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    Branch / Department
                  </span>
                  <span className="font-medium text-slate-900">
                    {doc.data.branchName || doc.data.branchCode || doc.data.department}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    Priority &amp; Fee
                  </span>
                  <span className="font-semibold text-slate-900 capitalize">
                    {doc.data.priority || "normal"} ·{" "}
                    {formatCurrencyINR(Number(doc.data.consultationFee || 0))}
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 p-4 space-y-2.5">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    Chief Complaints
                  </span>
                  <p className="text-slate-900">
                    {doc.data.chiefComplaints || "No chief complaints recorded"}
                  </p>
                </div>
                {doc.data.diagnosisSummary && (
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">
                      Diagnosis Summary
                    </span>
                    <p className="text-slate-900">{doc.data.diagnosisSummary}</p>
                  </div>
                )}
                {doc.data.consultationNotes && (
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">
                      Consultation Notes
                    </span>
                    <p className="text-slate-800 whitespace-pre-wrap">
                      {doc.data.consultationNotes}
                    </p>
                  </div>
                )}
                {doc.data.treatmentPlan && (
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">
                      Treatment Plan
                    </span>
                    <p className="text-slate-800 whitespace-pre-wrap">{doc.data.treatmentPlan}</p>
                  </div>
                )}
              </div>

              <div>
                <Link
                  href={`/opd?patientId=${patientId}&appointmentId=${doc.data.id}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open Visit in OPD Clinical
                </Link>
              </div>
            </div>
          )}

          {doc.type === "appointment" && mode === "edit" && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Date</label>
                  <Input
                    type="date"
                    value={apptForm.appointmentDate}
                    onChange={(e) =>
                      setApptForm({ ...apptForm, appointmentDate: e.target.value })
                    }
                    className="h-8 text-xs"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Time Slot</label>
                  <Input
                    value={apptForm.timeSlot}
                    onChange={(e) => setApptForm({ ...apptForm, timeSlot: e.target.value })}
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Status</label>
                  <select
                    value={apptForm.status}
                    onChange={(e) => setApptForm({ ...apptForm, status: e.target.value })}
                    className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs"
                  >
                    <option value="pending_approval">Pending Approval</option>
                    <option value="scheduled">Scheduled</option>
                    <option value="arrived">Arrived</option>
                    <option value="in_consultation">In Consultation</option>
                    <option value="completed">Completed</option>
                    <option value="cancelled">Cancelled</option>
                    <option value="no_show">No Show</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Priority</label>
                  <select
                    value={apptForm.priority}
                    onChange={(e) => setApptForm({ ...apptForm, priority: e.target.value })}
                    className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs"
                  >
                    <option value="normal">Normal</option>
                    <option value="urgent">Urgent</option>
                    <option value="emergency">Emergency</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Chief Complaints</label>
                <Input
                  value={apptForm.chiefComplaints}
                  onChange={(e) => setApptForm({ ...apptForm, chiefComplaints: e.target.value })}
                  className="h-8 text-xs"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Diagnosis Summary
                </label>
                <Input
                  value={apptForm.diagnosisSummary}
                  onChange={(e) => setApptForm({ ...apptForm, diagnosisSummary: e.target.value })}
                  className="h-8 text-xs"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Consultation Notes
                </label>
                <Textarea
                  rows={2}
                  value={apptForm.consultationNotes}
                  onChange={(e) =>
                    setApptForm({ ...apptForm, consultationNotes: e.target.value })
                  }
                  className="min-h-[56px] text-xs"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Treatment Plan</label>
                <Textarea
                  rows={2}
                  value={apptForm.treatmentPlan}
                  onChange={(e) => setApptForm({ ...apptForm, treatmentPlan: e.target.value })}
                  className="min-h-[56px] text-xs"
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/90 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onPrint(doc)}
              className="h-8 text-xs gap-1.5 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5 text-blue-600" />
              Print
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onSendToPatient(doc)}
              className="h-8 text-xs gap-1.5 border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              Send to Patient
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              className="h-8 text-xs cursor-pointer"
            >
              Close
            </Button>
            {mode === "edit" && !isLockedForEdit && (
              <Button
                type="button"
                size="sm"
                disabled={saving}
                onClick={handleSave}
                className="h-8 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold gap-1.5 cursor-pointer"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Save Changes
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
