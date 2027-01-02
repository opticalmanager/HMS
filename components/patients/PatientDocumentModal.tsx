"use client";

import React, { useEffect, useRef, useState } from "react";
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
  IndianRupee,
  Loader2,
  CheckCircle2,
  Plus,
  Trash2,
  AlertCircle,
  Stethoscope,
  Activity,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { OPD_WORKUP_META, type OpdWorkupReason } from "@/lib/validations/opd-workup";
import { formatCurrencyINR } from "@/utils/formatting";
import { MedicineTable } from "@/components/patients/profile/MedicinesTab";
import {
  InvoiceStatusBadge,
  MoreMenu,
  RecordStatusBadge,
  shortDate,
} from "@/components/patients/profile/shared";
import type { PatientCareSummary } from "@/lib/patients/care-summary";
import { billHref } from "@/lib/patients/visits";
import {
  formatWorkupKey,
  formatWorkupValue,
  WORKUP_INTERNAL_KEYS,
} from "@/lib/opd-workup-format";

export { formatWorkupKey, formatWorkupValue, WORKUP_INTERNAL_KEYS };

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
  seriesId?: string | null;
  sessionNumber?: number | null;
  totalSessions?: number | null;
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
  followUpInstructions?: string | null;
  advice?: string | null;
  itemsJson: RxItemRecord[] | null;
  therapiesJson?: Array<{
    itemType?: "therapy" | "test";
    therapyName: string;
    frequency?: string;
    duration?: string;
    instructions?: string;
  }> | null;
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
  taxRate?: number;
  gstRate?: number;
  discount?: number;
  tax?: number;
  taxAmount?: number;
  total?: number;
  totalPrice?: number;
  amount?: number;
  category?: "consultation" | "procedure" | "medicine" | "lab_test" | "nursing" | "room_rent" | "other";
}

export interface PatientInvoiceRecord {
  id: string;
  invoiceNumber: string;
  appointmentId?: string | null;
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
  care: PatientCareSummary;
  /** This person may open the bill form. */
  canBill: boolean;
  onSaved: () => Promise<void> | void;
  onPrint: (doc: PatientDocumentSelection) => void;
  onSendToPatient: (doc: PatientDocumentSelection) => void;
}

const workupFormOf = (doc: PatientDocumentSelection) => {
  const w = doc.type === "workup" ? doc.data : null;
  return {
    chiefComplaintsText: (w?.chiefComplaints || []).join(", "),
    historyOfPresentIllness: w?.historyOfPresentIllness || "",
    physicalExamination: w?.physicalExamination || "",
    advice: w?.advice || "",
    followUpDate: w?.followUpDate || "",
    systolicBp: w?.systolicBp != null ? String(w?.systolicBp) : "",
    diastolicBp: w?.diastolicBp != null ? String(w?.diastolicBp) : "",
    pulseRate: w?.pulseRate != null ? String(w?.pulseRate) : "",
    temperature: w?.temperature || "",
    spo2: w?.spo2 != null ? String(w?.spo2) : "",
    weightKg: w?.weightKg || "",
    heightCm: w?.heightCm || "",
    bloodSugarRandom: w?.bloodSugarRandom != null ? String(w?.bloodSugarRandom) : "",
    workupDataJson: { ...(w?.workupDataJson || {}) },
  };
};

const rxFormOf = (doc: PatientDocumentSelection) => {
  const rx = doc.type === "prescription" ? doc.data : null;
  return {
    chiefComplaint: rx?.chiefComplaint || "",
    diagnosis: rx?.diagnosis || "",
    followUpDate: rx?.followUpDate ? rx?.followUpDate.slice(0, 10) : "",
    items: (rx?.itemsJson || []).map((it) => ({
      brandName: it.brandName || it.genericName || "",
      genericName: it.genericName || "",
      dosage: it.dosage || "",
      frequency: it.frequency || "",
      durationDays: Number(it.durationDays || 0),
      instructions: it.instructions || "",
    })),
  };
};

const visitFormOf = (doc: PatientDocumentSelection) => {
  const a = doc.type === "appointment" ? doc.data : null;
  return {
    status: a?.status || "scheduled",
    priority: a?.priority || "normal",
    appointmentDate: a?.appointmentDate || "",
    timeSlot: a?.timeSlot || "",
    chiefComplaints: a?.chiefComplaints || "",
    diagnosisSummary: a?.diagnosisSummary || "",
    consultationNotes: a?.consultationNotes || "",
    treatmentPlan: a?.treatmentPlan || "",
  };
};

/** One popup for every record of a patient: read first, then edit, print, send or bill. */
export function PatientDocumentModal({ doc, ...props }: PatientDocumentModalProps) {
  if (!doc) return null;
  // A different record starts afresh. A new copy of the same one keeps the message about saving.
  return <RecordDialog key={`${doc.type}:${doc.data.id}:${props.initialMode}`} doc={doc} {...props} />;
}

function RecordDialog({
  open,
  onOpenChange,
  initialMode,
  doc,
  patientId,
  patientName,
  care,
  canBill,
  onSaved,
  onPrint,
  onSendToPatient,
}: PatientDocumentModalProps & { doc: PatientDocumentSelection }) {
  const [mode, setMode] = useState<"view" | "edit">(initialMode);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  /** Null while the payments of an invoice are loading. */
  const [invoicePayments, setInvoicePayments] = useState<InvoicePaymentRow[] | null>(null);
  const [workupForm, setWorkupForm] = useState(() => workupFormOf(doc));
  const [rxForm, setRxForm] = useState(() => rxFormOf(doc));
  const [apptForm, setApptForm] = useState(() => visitFormOf(doc));

  const invoiceId = doc.type === "invoice" ? doc.data.id : null;
  useEffect(() => {
    if (!invoiceId) return;
    let active = true;
    fetch(`/api/crm/invoices/${invoiceId}`)
      .then((res) => res.json())
      .then((data) => (data.success && Array.isArray(data.payments) ? data.payments : []))
      .catch(() => [])
      .then((rows: InvoicePaymentRow[]) => {
        if (active) setInvoicePayments(rows);
      });
    return () => {
      active = false;
    };
  }, [invoiceId]);

  const isLockedForEdit =
    doc.type === "invoice" || (doc.type === "prescription" && doc.data.status === "APPROVED");
  const isEditing = mode === "edit" && !isLockedForEdit;
  const isDraftBill = doc.type === "invoice" && doc.data.status === "DRAFT";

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
        const incomplete = rxForm.items.filter(
          (it) =>
            it.brandName.trim() && (!it.dosage.trim() || !it.frequency.trim() || !(it.durationDays > 0))
        );
        if (incomplete.length > 0) {
          throw new Error(
            `Enter the dosage, frequency and days for ${incomplete.map((it) => it.brandName.trim()).join(", ")}.`
          );
        }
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
                dosage: it.dosage.trim(),
                frequency: it.frequency.trim(),
                durationDays: Math.min(365, Math.round(it.durationDays)),
                instructions: it.instructions.trim() || undefined,
              })),
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.success) {
          throw new Error(json.error || "Failed to update prescription");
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
          when: doc.data.consultationDate,
          badge: <RecordStatusBadge status={doc.data.status} />,
          icon: FileText,
        };
      case "prescription":
        return {
          title: doc.data.diagnosis || "Prescription",
          when: doc.data.approvedAt ?? doc.data.createdAt,
          badge: <RecordStatusBadge status={doc.data.status} />,
          icon: Pill,
        };
      case "invoice":
        return {
          title: `Bill ${doc.data.invoiceNumber}`,
          when: doc.data.createdAt,
          badge: <InvoiceStatusBadge invoice={doc.data} />,
          icon: Receipt,
        };
      case "appointment":
        return {
          title: `Visit at ${doc.data.timeSlot}`,
          when: doc.data.appointmentDate,
          badge: <RecordStatusBadge status={doc.data.status} />,
          icon: Calendar,
        };
    }
  })();

  const Icon = docMeta.icon;
  const medicines =
    doc.type === "prescription" ? care.medicines.filter((m) => m.prescriptionId === doc.data.id) : [];
  const hasUnbilled =
    doc.type === "prescription" &&
    canBill &&
    medicines.some((m) => m.course.state !== "DRAFT" && m.bill?.status === "NOT_BILLED");
  const due =
    doc.type === "invoice" && (doc.data.status === "ISSUED" || doc.data.status === "PAID")
      ? Number(doc.data.balanceDue ?? 0)
      : 0;
  const opdAppointmentId = doc.type === "appointment" ? doc.data.id : doc.type === "invoice" ? null : doc.data.appointmentId;

  // Print is the main button unless billing or collecting money comes first.
  const hasMainAction = hasUnbilled || isDraftBill || (canBill && due > 0);

  const startEditing = () => {
    setWorkupForm(workupFormOf(doc));
    setRxForm(rxFormOf(doc));
    setApptForm(visitFormOf(doc));
    setMode("edit");
    setSaveSuccess(null);
    setSaveError(null);
  };
  const stopEditing = () => {
    setMode("view");
    setSaveError(null);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] max-w-3xl flex-col gap-0 overflow-hidden p-0 max-sm:h-[100dvh] max-sm:max-h-none">
        <DialogHeader className="shrink-0 border-b border-slate-200 px-4 py-3 text-left sm:px-5">
          <div className="flex items-start gap-3 pr-8">
            <Icon className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" aria-hidden />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <DialogTitle className="text-base font-bold text-slate-900">
                  {isEditing ? `Edit: ${docMeta.title}` : docMeta.title}
                </DialogTitle>
                {docMeta.badge}
              </div>
              <DialogDescription className="mt-0.5 text-xs text-slate-500">
                {patientName} · {shortDate(docMeta.when)}
                {doc.type !== "invoice" && doc.data.doctorName && ` · ${doc.data.doctorName}`}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs sm:p-5">
          {saveError && (
            <div role="alert" className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700 font-medium">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{saveError}</span>
            </div>
          )}
          {saveSuccess && (
            <div role="status" className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800 font-medium">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{saveSuccess}</span>
            </div>
          )}

          {/* ==================== 1. MEDICAL WORKUP ==================== */}
          {doc.type === "workup" && !isEditing && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div>
                  <span className="text-xs text-slate-500 block">
                    Consulting Doctor
                  </span>
                  <span className="font-semibold text-slate-900">
                    {doc.data.doctorName || "Attending Clinician"}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block">
                    Consultation Date
                  </span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {doc.data.consultationDate}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block">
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
                  <span className="text-xs text-slate-500 block mb-0.5">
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
                    <span className="text-xs text-slate-500 block mb-0.5">
                      History of Present Illness
                    </span>
                    <p className="text-slate-800 whitespace-pre-wrap">
                      {doc.data.historyOfPresentIllness}
                    </p>
                  </div>
                )}
                {doc.data.physicalExamination && (
                  <div>
                    <span className="text-xs text-slate-500 block mb-0.5">
                      Physical / Clinical Examination
                    </span>
                    <p className="text-slate-800 whitespace-pre-wrap">
                      {doc.data.physicalExamination}
                    </p>
                  </div>
                )}
                {(doc.data.diagnoses || []).length > 0 && (
                  <div>
                    <span className="text-xs text-slate-500 block mb-1">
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
                    <span className="text-xs text-slate-500 block mb-0.5">
                      Clinical Advice &amp; Instructions
                    </span>
                    <p className="text-slate-800 whitespace-pre-wrap">{doc.data.advice}</p>
                  </div>
                )}
              </div>

              {/* Specialty Workup Data (Excludes internal-only dictation transcript) */}
              {Object.entries(doc.data.workupDataJson || {}).filter(
                ([k, val]) =>
                  !WORKUP_INTERNAL_KEYS.has(k) &&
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
                          !WORKUP_INTERNAL_KEYS.has(k) &&
                          val !== null &&
                          val !== undefined &&
                          val !== ""
                      )
                      .map(([k, v]) => (
                        <div
                          key={k}
                          className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2"
                        >
                          <div className="text-xs text-slate-500">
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

          {doc.type === "workup" && isEditing && (
            <div className="space-y-3">
              <label className="block">
                <span className="mb-1 block font-medium text-slate-700">
                  Chief Complaints (comma-separated)
                </span>
                <Input
                  value={workupForm.chiefComplaintsText}
                  onChange={(e) =>
                    setWorkupForm({ ...workupForm, chiefComplaintsText: e.target.value })
                  }
                  placeholder="e.g. Blurred vision, Eye strain"
                  className="h-9 text-[13px]"
                />
              </label>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <label className="block">
                  <span className="mb-1 block font-medium text-slate-700">BP Systolic</span>
                  <Input
                    type="number"
                    value={workupForm.systolicBp}
                    onChange={(e) => setWorkupForm({ ...workupForm, systolicBp: e.target.value })}
                    className="h-9 text-[13px] tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-medium text-slate-700">BP Diastolic</span>
                  <Input
                    type="number"
                    value={workupForm.diastolicBp}
                    onChange={(e) =>
                      setWorkupForm({ ...workupForm, diastolicBp: e.target.value })
                    }
                    className="h-9 text-[13px] tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-medium text-slate-700">Pulse (bpm)</span>
                  <Input
                    type="number"
                    value={workupForm.pulseRate}
                    onChange={(e) => setWorkupForm({ ...workupForm, pulseRate: e.target.value })}
                    className="h-9 text-[13px] tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-medium text-slate-700">SpO2 (%)</span>
                  <Input
                    type="number"
                    value={workupForm.spo2}
                    onChange={(e) => setWorkupForm({ ...workupForm, spo2: e.target.value })}
                    className="h-9 text-[13px] tabular-nums"
                  />
                </label>
              </div>

              <label className="block">
                <span className="mb-1 block font-medium text-slate-700">
                  History of Present Illness
                </span>
                <Textarea
                  rows={2}
                  value={workupForm.historyOfPresentIllness}
                  onChange={(e) =>
                    setWorkupForm({ ...workupForm, historyOfPresentIllness: e.target.value })
                  }
                  className="min-h-[56px] text-xs"
                />
              </label>

              <label className="block">
                <span className="mb-1 block font-medium text-slate-700">
                  Physical / Clinical Examination
                </span>
                <Textarea
                  rows={2}
                  value={workupForm.physicalExamination}
                  onChange={(e) =>
                    setWorkupForm({ ...workupForm, physicalExamination: e.target.value })
                  }
                  className="min-h-[56px] text-xs"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <label className="block sm:col-span-2">
                  <span className="mb-1 block font-medium text-slate-700">
                    Clinical Advice &amp; Instructions
                  </span>
                  <Textarea
                    rows={2}
                    value={workupForm.advice}
                    onChange={(e) => setWorkupForm({ ...workupForm, advice: e.target.value })}
                    className="min-h-[56px] text-xs"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-medium text-slate-700">Follow-Up Date</span>
                  <Input
                    type="date"
                    value={workupForm.followUpDate}
                    onChange={(e) =>
                      setWorkupForm({ ...workupForm, followUpDate: e.target.value })
                    }
                    className="h-9 text-[13px]"
                  />
                </label>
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
                            className="h-9 text-[13px]"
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
          {doc.type === "prescription" && !isEditing && (
            <div className="space-y-4">
              {doc.data.status !== "APPROVED" && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                  This prescription is a draft. The doctor approves it in OPD before it can be billed.
                </p>
              )}
              <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-slate-500">Chief complaint</dt>
                  <dd className="font-medium text-slate-900">{doc.data.chiefComplaint || "Not recorded"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Follow-up</dt>
                  <dd className="font-medium text-slate-900">
                    {doc.data.followUpDate ? shortDate(doc.data.followUpDate) : "Not set"}
                    {doc.data.followUpInstructions && ` · ${doc.data.followUpInstructions}`}
                  </dd>
                </div>
              </dl>

              <section className="overflow-hidden rounded-xl border border-slate-200">
                <h3 className="border-b border-slate-200 px-4 py-2 text-[13px] font-semibold text-slate-900">
                  Medicines
                </h3>
                {medicines.length > 0 ? (
                  <MedicineTable medicines={medicines} />
                ) : (
                  <p className="px-4 py-3 text-slate-500">No medicines on this prescription.</p>
                )}
              </section>

              {(doc.data.therapiesJson ?? []).length > 0 && (
                <section className="rounded-xl border border-slate-200">
                  <h3 className="border-b border-slate-200 px-4 py-2 text-[13px] font-semibold text-slate-900">
                    Therapies and tests
                  </h3>
                  <ul className="divide-y divide-slate-100">
                    {doc.data.therapiesJson!.map((item, idx) => (
                      <li key={idx} className="px-4 py-2">
                        <span className="font-semibold text-slate-900">{item.therapyName}</span>
                        <span className="ml-2 text-slate-600">
                          {[
                            item.itemType === "test" ? "Test" : "Therapy",
                            item.frequency,
                            item.duration,
                            item.instructions,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {doc.data.advice && (
                <div>
                  <h3 className="text-xs text-slate-500">Advice</h3>
                  <p className="whitespace-pre-wrap text-slate-900">{doc.data.advice}</p>
                </div>
              )}
            </div>
          )}

          {doc.type === "prescription" && isEditing && (
            <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <label className="block">
                      <span className="mb-1 block font-medium text-slate-700">
                        Chief Complaint
                      </span>
                      <Input
                        value={rxForm.chiefComplaint}
                        onChange={(e) =>
                          setRxForm({ ...rxForm, chiefComplaint: e.target.value })
                        }
                        className="h-9 text-[13px]"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block font-medium text-slate-700">Diagnosis</span>
                      <Input
                        value={rxForm.diagnosis}
                        onChange={(e) => setRxForm({ ...rxForm, diagnosis: e.target.value })}
                        className="h-9 text-[13px]"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block font-medium text-slate-700">
                        Follow-Up Date
                      </span>
                      <Input
                        type="date"
                        value={rxForm.followUpDate}
                        onChange={(e) =>
                          setRxForm({ ...rxForm, followUpDate: e.target.value })
                        }
                        className="h-9 text-[13px]"
                      />
                    </label>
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
                                dosage: "",
                                frequency: "",
                                durationDays: 0,
                                instructions: "",
                              },
                            ],
                          }))
                        }
                        className="h-9 text-[13px] gap-1"
                      >
                        <Plus className="h-3 w-3" /> Add Medicine
                      </Button>
                    </div>
                    {rxForm.items.map((item, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-2 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/50 p-2.5 sm:grid-cols-12 sm:gap-1.5"
                      >
                        <Input
                          aria-label={`Medicine name, medicine ${idx + 1}`}
                          placeholder="Medicine name"
                          value={item.brandName}
                          onChange={(e) => {
                            const next = [...rxForm.items];
                            next[idx] = { ...next[idx], brandName: e.target.value };
                            setRxForm({ ...rxForm, items: next });
                          }}
                          className="col-span-2 sm:col-span-4 h-9 text-[13px] bg-white"
                        />
                        <Input
                          aria-label={`Dosage, medicine ${idx + 1}`}
                          placeholder="Dosage"
                          value={item.dosage}
                          onChange={(e) => {
                            const next = [...rxForm.items];
                            next[idx] = { ...next[idx], dosage: e.target.value };
                            setRxForm({ ...rxForm, items: next });
                          }}
                          className="sm:col-span-2 h-9 text-[13px] bg-white"
                        />
                        <Input
                          aria-label={`Frequency, medicine ${idx + 1}`}
                          placeholder="Frequency"
                          value={item.frequency}
                          onChange={(e) => {
                            const next = [...rxForm.items];
                            next[idx] = { ...next[idx], frequency: e.target.value };
                            setRxForm({ ...rxForm, items: next });
                          }}
                          className="sm:col-span-2 h-9 text-[13px] bg-white"
                        />
                        <Input
                          type="number"
                          min={1}
                          aria-label={`Days, medicine ${idx + 1}`}
                          placeholder="Days"
                          value={item.durationDays || ""}
                          onChange={(e) => {
                            const next = [...rxForm.items];
                            next[idx] = {
                              ...next[idx],
                              durationDays: Number(e.target.value) || 0,
                            };
                            setRxForm({ ...rxForm, items: next });
                          }}
                          className="sm:col-span-1 h-9 text-[13px] bg-white tabular-nums"
                        />
                        <Input
                          aria-label={`Instructions, medicine ${idx + 1}`}
                          placeholder="Instructions"
                          value={item.instructions}
                          onChange={(e) => {
                            const next = [...rxForm.items];
                            next[idx] = { ...next[idx], instructions: e.target.value };
                            setRxForm({ ...rxForm, items: next });
                          }}
                          className="sm:col-span-2 h-9 text-[13px] bg-white"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setRxForm((prev) => ({
                              ...prev,
                              items: prev.items.filter((_, i) => i !== idx),
                            }))
                          }
                          className="flex h-9 cursor-pointer items-center justify-center rounded-md text-rose-700 hover:bg-rose-50 sm:col-span-1"
                          aria-label={`Remove medicine ${idx + 1}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
            </div>
          )}

          {/* ==================== 3. INVOICE / BILL ==================== */}
          {doc.type === "invoice" && !isEditing && (
            <div className="space-y-4">
              {isDraftBill && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                  This bill is a draft. Nothing is due until it is issued.
                </p>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div>
                  <span className="text-xs text-slate-500 block">
                    Payment Status
                  </span>
                  <span className="font-bold uppercase text-slate-900">
                    {isDraftBill ? "Draft" : (doc.data.paymentStatus || doc.data.status).replaceAll("_", " ")}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block">
                    Payment Mode
                  </span>
                  <span className="font-semibold uppercase text-slate-900">
                    {doc.data.paymentMode || "—"}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block">
                    Amount Paid
                  </span>
                  <span className="font-bold text-emerald-700 tabular-nums">
                    {formatCurrencyINR(Number(doc.data.amountPaid || 0))}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block">
                    Balance Due
                  </span>
                  <span className="font-bold text-rose-700 tabular-nums">
                    {formatCurrencyINR(due)}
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
                  <span className="text-xs text-slate-500 block mb-0.5">
                    Notes
                  </span>
                  <p className="text-slate-800">{doc.data.notes}</p>
                </div>
              )}

              {invoicePayments === null ? (
                <div className="text-slate-400 flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Loading payment receipts...
                </div>
              ) : (
                invoicePayments.length > 0 && (
                  <div className="rounded-xl border border-slate-200 p-3 space-y-1.5">
                    <div className="text-xs text-slate-600">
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

          {/* ==================== 4. APPOINTMENT ==================== */}
          {doc.type === "appointment" && !isEditing && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div>
                  <span className="text-xs text-slate-500 block">
                    Doctor
                  </span>
                  <span className="font-semibold text-slate-900 flex items-center gap-1 mt-0.5">
                    <Stethoscope className="h-3.5 w-3.5 text-blue-600" />
                    {doc.data.doctorName || "Consulting Doctor"}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block">
                    Branch / Department
                  </span>
                  <span className="font-medium text-slate-900">
                    {doc.data.branchName || doc.data.branchCode || doc.data.department}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block">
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
                  <span className="text-xs text-slate-500 block">
                    Chief Complaints
                  </span>
                  <p className="text-slate-900">
                    {doc.data.chiefComplaints || "No chief complaints recorded"}
                  </p>
                </div>
                {doc.data.diagnosisSummary && (
                  <div>
                    <span className="text-xs text-slate-500 block">
                      Diagnosis Summary
                    </span>
                    <p className="text-slate-900">{doc.data.diagnosisSummary}</p>
                  </div>
                )}
                {doc.data.consultationNotes && (
                  <div>
                    <span className="text-xs text-slate-500 block">
                      Consultation Notes
                    </span>
                    <p className="text-slate-800 whitespace-pre-wrap">
                      {doc.data.consultationNotes}
                    </p>
                  </div>
                )}
                {doc.data.treatmentPlan && (
                  <div>
                    <span className="text-xs text-slate-500 block">
                      Treatment Plan
                    </span>
                    <p className="text-slate-800 whitespace-pre-wrap">{doc.data.treatmentPlan}</p>
                  </div>
                )}
              </div>
            </div>
          )}

          {doc.type === "appointment" && isEditing && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <label className="block">
                  <span className="mb-1 block font-medium text-slate-700">Date</span>
                  <Input
                    type="date"
                    value={apptForm.appointmentDate}
                    onChange={(e) =>
                      setApptForm({ ...apptForm, appointmentDate: e.target.value })
                    }
                    className="h-9 text-[13px]"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-medium text-slate-700">Time Slot</span>
                  <Input
                    value={apptForm.timeSlot}
                    onChange={(e) => setApptForm({ ...apptForm, timeSlot: e.target.value })}
                    className="h-9 text-[13px] font-mono"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-medium text-slate-700">Status</span>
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
                </label>
                <label className="block">
                  <span className="mb-1 block font-medium text-slate-700">Priority</span>
                  <select
                    value={apptForm.priority}
                    onChange={(e) => setApptForm({ ...apptForm, priority: e.target.value })}
                    className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs"
                  >
                    <option value="normal">Normal</option>
                    <option value="urgent">Urgent</option>
                    <option value="emergency">Emergency</option>
                  </select>
                </label>
              </div>

              <label className="block">
                <span className="mb-1 block font-medium text-slate-700">Chief Complaints</span>
                <Input
                  value={apptForm.chiefComplaints}
                  onChange={(e) => setApptForm({ ...apptForm, chiefComplaints: e.target.value })}
                  className="h-9 text-[13px]"
                />
              </label>

              <label className="block">
                <span className="mb-1 block font-medium text-slate-700">
                  Diagnosis Summary
                </span>
                <Input
                  value={apptForm.diagnosisSummary}
                  onChange={(e) => setApptForm({ ...apptForm, diagnosisSummary: e.target.value })}
                  className="h-9 text-[13px]"
                />
              </label>

              <label className="block">
                <span className="mb-1 block font-medium text-slate-700">
                  Consultation Notes
                </span>
                <Textarea
                  rows={2}
                  value={apptForm.consultationNotes}
                  onChange={(e) =>
                    setApptForm({ ...apptForm, consultationNotes: e.target.value })
                  }
                  className="min-h-[56px] text-xs"
                />
              </label>

              <label className="block">
                <span className="mb-1 block font-medium text-slate-700">Treatment Plan</span>
                <Textarea
                  rows={2}
                  value={apptForm.treatmentPlan}
                  onChange={(e) => setApptForm({ ...apptForm, treatmentPlan: e.target.value })}
                  className="min-h-[56px] text-xs"
                />
              </label>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:px-5">
          {isEditing ? (
            <>
              <Button type="button" variant="outline" size="sm" disabled={saving} onClick={stopEditing} className="max-md:h-11">
                Cancel
              </Button>
              <Button type="button" size="sm" disabled={saving} onClick={handleSave} className="max-md:h-11">
                {saving && <Loader2 className="animate-spin" />}
                Save changes
              </Button>
            </>
          ) : (
            <>
              <MoreMenu
                label="More actions for this record"
                text="More"
                size="sm"
                actions={[
                  { label: "Edit", icon: Pencil, onSelect: startEditing, isHidden: isLockedForEdit },
                  { label: "Print", icon: Printer, onSelect: () => onPrint(doc), isHidden: isDraftBill || !hasMainAction },
                  { label: "Send on WhatsApp", icon: Send, onSelect: () => onSendToPatient(doc), isHidden: isDraftBill },
                  {
                    label: "Open in OPD",
                    icon: Stethoscope,
                    href: `/opd?patientId=${patientId}${opdAppointmentId ? `&appointmentId=${opdAppointmentId}` : ""}`,
                    isHidden: doc.type === "invoice",
                  },
                ]}
              />
              <div className="ml-auto flex items-center gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)} className="max-md:h-11">
                  Close
                </Button>
                {hasUnbilled && doc.type === "prescription" ? (
                  <Button size="sm" asChild className="max-md:h-11">
                    <Link
                      href={billHref(patientId, {
                        appointmentId: doc.data.appointmentId,
                        doctorId: doc.data.doctorId,
                        prescriptionId: doc.data.id,
                      })}
                    >
                      <Receipt />
                      Bill medicines
                    </Link>
                  </Button>
                ) : isDraftBill ? (
                  canBill && (
                    <Button size="sm" asChild className="max-md:h-11">
                      <Link href={`/billing?draft=${doc.data.id}`}>
                        <Pencil />
                        Continue draft
                      </Link>
                    </Button>
                  )
                ) : canBill && due > 0 ? (
                  <Button size="sm" asChild className="max-md:h-11">
                    <Link href={`/billing/invoices/${doc.data.id}`}>
                      <IndianRupee />
                      Collect payment
                    </Link>
                  </Button>
                ) : (
                  <Button type="button" size="sm" onClick={() => onPrint(doc)} className="max-md:h-11">
                    <Printer />
                    Print
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
