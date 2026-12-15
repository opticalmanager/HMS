"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  FileText,
  Pill,
  Receipt,
  Printer,
  Sparkles,
  Phone,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Building2,
  Stethoscope,
  RefreshCw,
  AlertCircle,
  MessageSquare,
  Pencil,
  Send,
  Loader2,
  Eye,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { UniversalPrintModal } from "@/components/print/UniversalPrintModal";
import { TokenSlipPrintModal } from "@/components/appointments/TokenSlipPrintModal";
import type { MockPrintData } from "@/components/print/PrintoutEngine";
import type { PrintTemplateType } from "@/lib/print-defaults";
import { OPD_WORKUP_META } from "@/lib/validations/opd-workup";
import {
  PatientDocumentModal,
  formatWorkupKey,
  formatWorkupValue,
  type PatientAppointmentRecord,
  type PatientWorkupRecord,
  type PatientPrescriptionRecord,
  type PatientInvoiceRecord,
  type PatientDocumentSelection,
} from "@/components/patients/PatientDocumentModal";
import type { Appointment } from "@/types/hms";

interface PatientEntity {
  id: string;
  uhid: string | null;
  fullName: string;
  gender: string | null;
  age: number | null;
  dateOfBirth: string | null;
  phone: string | null;
  phoneE164: string | null;
  email: string | null;
  address: string | null;
  bloodGroup: string | null;
  allergies: string[] | null;
  chronicConditions: string[] | null;
  createdAt: string;
}

export default function PatientDetailPage() {
  const params = useParams<{ id: string }>();
  const patientId = params?.id;

  const [patient, setPatient] = useState<PatientEntity | null>(null);
  const [appointments, setAppointments] = useState<PatientAppointmentRecord[]>([]);
  const [workups, setWorkups] = useState<PatientWorkupRecord[]>([]);
  const [prescriptions, setPrescriptions] = useState<PatientPrescriptionRecord[]>([]);
  const [invoices, setInvoices] = useState<PatientInvoiceRecord[]>([]);

  const [activeTab, setActiveTab] = useState<"workups" | "prescriptions" | "invoices" | "appointments">("workups");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Document Viewer / Editor Modal state
  const [docModalOpen, setDocModalOpen] = useState(false);
  const [docModalMode, setDocModalMode] = useState<"view" | "edit">("view");
  const [selectedDoc, setSelectedDoc] = useState<PatientDocumentSelection | null>(null);

  // Token Slip Print Modal state (for Appointment documents)
  const [tokenPrintOpen, setTokenPrintOpen] = useState(false);
  const [tokenPrintAppt, setTokenPrintAppt] = useState<Appointment | null>(null);

  // Print Modal state using Clinic Print Settings
  const [printOpen, setPrintOpen] = useState(false);
  const [printTemplate, setPrintTemplate] = useState<PrintTemplateType>("opd_treatment");
  const [printTitle, setPrintTitle] = useState<string>("Clinic Printout");
  const [printData, setPrintData] = useState<Partial<MockPrintData>>({});
  const [printTemplatesList, setPrintTemplatesList] = useState<
    Array<{ id: PrintTemplateType; label: string }>
  >([
    { id: "opd_treatment", label: "OPD Treatment (Rx)" },
    { id: "opd_case_paper", label: "OPD Case Paper" },
  ]);

  // WhatsApp Send Modal
  const [waOpen, setWaOpen] = useState(false);
  const [waPhone, setWaPhone] = useState("");
  const [waTemplate, setWaTemplate] = useState<
    "bill_receipt_v1" | "prescription_ready_v1" | "appointment_confirmation_v1"
  >("prescription_ready_v1");
  const [waDocContext, setWaDocContext] = useState<PatientDocumentSelection | null>(null);
  const [waSending, setWaSending] = useState(false);
  const [waFeedback, setWaFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Edit Patient Profile Modal
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({
    fullName: "",
    phone: "",
    age: "",
    gender: "male" as "male" | "female" | "other",
    bloodGroup: "",
    address: "",
    allergiesText: "",
  });
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const loadPatientRecords = useCallback(async () => {
    if (!patientId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/crm/patients/${patientId}?include=records`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to load patient record");
      }
      setPatient(data.patient);
      setAppointments(data.appointments || []);
      setWorkups(data.opdConsultations || []);
      setPrescriptions(data.prescriptions || []);
      setInvoices(data.invoices || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load patient");
    } finally {
      setLoading(false);
    }
  }, [patientId]);

  useEffect(() => {
    loadPatientRecords();
  }, [loadPatientRecords]);

  const openDocModal = (
    selection: PatientDocumentSelection,
    mode: "view" | "edit" = "view"
  ) => {
    setSelectedDoc(selection);
    setDocModalMode(mode);
    setDocModalOpen(true);
  };

  const openPrintPrescription = (rx: PatientPrescriptionRecord) => {
    if (!patient) return;
    const latestAppt = appointments[0];
    setPrintTemplate("opd_treatment");
    setPrintTitle(`Prescription — ${patient.fullName}`);
    setPrintTemplatesList([
      { id: "opd_treatment", label: "OPD Treatment (Rx)" },
      { id: "opd_case_paper", label: "OPD Case Paper" },
    ]);
    setPrintData({
      patientName: patient.fullName,
      uhid: patient.uhid || "N/A",
      age: patient.age ?? "",
      gender: patient.gender || "",
      phone: patient.phoneE164 || patient.phone || "",
      address: patient.address || "",
      doctorName: rx.doctorName || latestAppt?.doctorName || "Consulting Doctor",
      date: new Date(rx.createdAt).toLocaleDateString("en-IN"),
      time: new Date(rx.createdAt).toLocaleTimeString("en-IN", { timeStyle: "short" }),
      complaints: rx.chiefComplaint ? [rx.chiefComplaint] : [],
      diagnosis: rx.diagnosis || "",
      followUp: rx.followUpDate ? new Date(rx.followUpDate).toLocaleDateString("en-IN") : "",
      medicines: (rx.itemsJson || []).map((item) => ({
        name: item.brandName || item.genericName || "Medicine",
        dosage: item.dosage || "",
        frequency: item.frequency || "",
        duration: item.durationDays ? `${item.durationDays} Days` : "",
        instructions: item.instructions || "",
      })),
    });
    setPrintOpen(true);
  };

  const openPrintInvoice = (inv: PatientInvoiceRecord) => {
    if (!patient) return;
    const latestAppt = appointments[0];
    const rawItems = inv.items || inv.itemsJson || [];
    setPrintTemplate("opd_billing");
    setPrintTitle(`Bill ${inv.invoiceNumber} — ${patient.fullName}`);
    setPrintTemplatesList([
      { id: "opd_billing", label: "OPD Bill (A4)" },
      { id: "opd_receipt", label: "OPD Receipt" },
      { id: "thermal_print", label: "80mm Thermal Bill" },
    ]);
    setPrintData({
      patientName: patient.fullName,
      uhid: patient.uhid || "N/A",
      age: patient.age ?? "",
      gender: patient.gender || "",
      phone: patient.phoneE164 || patient.phone || "",
      doctorName: latestAppt?.doctorName || "Consulting Doctor",
      billNo: inv.invoiceNumber,
      invoiceNo: inv.invoiceNumber,
      date: new Date(inv.createdAt).toLocaleDateString("en-IN"),
      time: new Date(inv.createdAt).toLocaleTimeString("en-IN", { timeStyle: "short" }),
      paidAmount: Number(inv.amountPaid ?? 0),
      balanceDue: Number(inv.balanceDue ?? 0),
      paymentStatus: inv.paymentStatus || inv.status,
      paymentMode: inv.paymentMode || undefined,
      invoiceNotes: inv.notes || undefined,
      billingItems: rawItems.map((item, idx) => {
        const qty = Number(item.quantity ?? item.qty ?? 1);
        const rate = Number(item.unitPrice ?? item.rate ?? 0);
        const discount = Number(item.discount ?? 0);
        const gstRate = Number(item.taxRatePercent ?? 0);
        const taxable = Number(item.amount ?? Math.max(0, qty * rate - discount));
        const tax = Number(item.tax ?? 0);
        const amount = Number(item.totalPrice ?? taxable + tax);
        return {
          srNo: idx + 1,
          description: item.description || item.tariffName || item.name || "Service",
          hsn: "",
          qty,
          rate,
          discount,
          gstRate,
          taxable,
          tax,
          amount,
        };
      }),
    });
    setPrintOpen(true);
  };

  const openPrintCasePaper = (specificWorkup?: PatientWorkupRecord) => {
    if (!patient) return;
    const latestAppt = appointments[0];
    const targetWorkup = specificWorkup || workups[0];
    const diagText =
      (targetWorkup?.diagnoses || [])
        .map((d) => d.description)
        .filter(Boolean)
        .join(", ") || "";
    setPrintTemplate("opd_case_paper");
    setPrintTitle(`OPD Case Paper — ${patient.fullName}`);
    setPrintTemplatesList([
      { id: "opd_case_paper", label: "OPD Case Paper" },
      { id: "opd_treatment", label: "OPD Treatment (Rx)" },
    ]);
    setPrintData({
      patientName: patient.fullName,
      uhid: patient.uhid || "N/A",
      age: patient.age ?? "",
      gender: patient.gender || "",
      phone: patient.phoneE164 || patient.phone || "",
      address: patient.address || "",
      doctorName: targetWorkup?.doctorName || latestAppt?.doctorName || "Consulting Doctor",
      date: targetWorkup?.consultationDate || new Date().toLocaleDateString("en-IN"),
      complaints: targetWorkup?.chiefComplaints || [],
      diagnosis: diagText,
      advice: targetWorkup?.advice
        ? [targetWorkup.advice]
        : targetWorkup?.physicalExamination
        ? [targetWorkup.physicalExamination]
        : [],
      followUp: targetWorkup?.followUpDate || "",
    });
    setPrintOpen(true);
  };

  const openPrintAppointmentToken = (apt: PatientAppointmentRecord) => {
    if (!patient) return;
    const mapped: Appointment = {
      id: apt.id,
      organizationId: "",
      patientId: patient.id,
      patientName: patient.fullName,
      patientUhid: patient.uhid || "N/A",
      patientPhone: patient.phoneE164 || patient.phone || "",
      doctorId: apt.doctorId,
      doctorName: apt.doctorName || "Consulting Doctor",
      department: apt.department,
      appointmentDate: apt.appointmentDate,
      timeSlot: apt.timeSlot,
      status: (apt.status as Appointment["status"]) || "scheduled",
      priority: (apt.priority as Appointment["priority"]) || "normal",
      tokenNumber: apt.tokenNumber || 1,
      consultationFee: Number(apt.consultationFee || 0),
      isPaid: Boolean(apt.isPaid),
      branchId: apt.branchId || "",
      branchName: apt.branchName || undefined,
      branchCode: apt.branchCode || undefined,
      notes: apt.chiefComplaints || undefined,
      createdAt: apt.appointmentDate,
      updatedAt: apt.appointmentDate,
    };
    setTokenPrintAppt(mapped);
    setTokenPrintOpen(true);
  };

  const handlePrintFromDocModal = (selection: PatientDocumentSelection) => {
    if (selection.type === "workup") {
      openPrintCasePaper(selection.data);
    } else if (selection.type === "prescription") {
      openPrintPrescription(selection.data);
    } else if (selection.type === "invoice") {
      openPrintInvoice(selection.data);
    } else if (selection.type === "appointment") {
      openPrintAppointmentToken(selection.data);
    }
  };

  const openWaModal = (docContext?: PatientDocumentSelection) => {
    if (!patient) return;
    setWaPhone(patient.phoneE164 || patient.phone || "");
    setWaDocContext(docContext || null);
    if (docContext?.type === "invoice") {
      setWaTemplate("bill_receipt_v1");
    } else if (docContext?.type === "appointment" || docContext?.type === "workup") {
      setWaTemplate(
        docContext.type === "appointment"
          ? "appointment_confirmation_v1"
          : "prescription_ready_v1"
      );
    } else {
      setWaTemplate("prescription_ready_v1");
    }
    setWaFeedback(null);
    setWaOpen(true);
  };

  const handleSendWhatsApp = async () => {
    if (!patient) return;
    if (!waPhone.trim() || waPhone.replace(/\D/g, "").length < 10) {
      setWaFeedback({ type: "err", text: "Valid 10-digit patient mobile number is required." });
      return;
    }
    setWaSending(true);
    setWaFeedback(null);
    try {
      const docPayload: Record<string, unknown> = {};
      if (waDocContext?.type === "workup") {
        const w = waDocContext.data;
        docPayload.consultationNumber = w.consultationNumber || undefined;
        docPayload.appointmentDate = w.consultationDate;
        docPayload.doctorName = w.doctorName || undefined;
        docPayload.documentSummary = [
          OPD_WORKUP_META[w.workupReason]?.label || w.workupReason,
          w.chiefComplaints?.length ? `Complaints: ${w.chiefComplaints.join(", ")}` : null,
          w.advice ? `Advice: ${w.advice}` : null,
        ]
          .filter(Boolean)
          .join(" | ");
      } else if (waDocContext?.type === "prescription") {
        const rx = waDocContext.data;
        docPayload.doctorName = rx.doctorName || undefined;
        docPayload.appointmentDate = new Date(rx.createdAt).toISOString().slice(0, 10);
        docPayload.documentSummary = [
          rx.diagnosis ? `Diagnosis: ${rx.diagnosis}` : "OPD Prescription",
          rx.itemsJson?.length
            ? `Rx: ${rx.itemsJson.map((m) => `${m.brandName || m.genericName} (${m.dosage || ""})`).join(", ")}`
            : null,
        ]
          .filter(Boolean)
          .join(" | ");
      } else if (waDocContext?.type === "invoice") {
        const inv = waDocContext.data;
        const total = Number(inv.grandTotal ?? inv.totalAmount ?? 0).toFixed(2);
        docPayload.invoiceNumber = inv.invoiceNumber;
        docPayload.amount = total;
        docPayload.documentSummary = `Invoice ${inv.invoiceNumber} — Total ₹${total} (${inv.status})`;
      } else if (waDocContext?.type === "appointment") {
        const apt = waDocContext.data;
        docPayload.doctorName = apt.doctorName || undefined;
        docPayload.branchId = apt.branchId || undefined;
        docPayload.appointmentDate = apt.appointmentDate;
        docPayload.timeSlot = apt.timeSlot;
        docPayload.tokenNumber = apt.tokenNumber;
        docPayload.documentSummary = `Token #${apt.tokenNumber || "-"} on ${apt.appointmentDate} at ${apt.timeSlot}`;
      }

      const res = await fetch("/api/crm/whatsapp/outbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send_test",
          recipientPhone: waPhone.trim(),
          patientName: patient.fullName,
          templateName: waTemplate,
          ...docPayload,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to queue WhatsApp message");
      }
      setWaFeedback({
        type: "ok",
        text: "Document queued for WhatsApp delivery to patient.",
      });
    } catch (err) {
      setWaFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to send WhatsApp message",
      });
    } finally {
      setWaSending(false);
    }
  };

  const openEditModal = () => {
    if (!patient) return;
    setEditForm({
      fullName: patient.fullName || "",
      phone: patient.phone || "",
      age: patient.age ? String(patient.age) : "",
      gender: (patient.gender as "male" | "female" | "other") || "male",
      bloodGroup: patient.bloodGroup || "",
      address: patient.address || "",
      allergiesText: (patient.allergies || []).join(", "),
    });
    setEditError(null);
    setEditOpen(true);
  };

  const handleSaveEdit = async () => {
    if (!patient) return;
    setSavingEdit(true);
    setEditError(null);
    try {
      const payload: Record<string, unknown> = {
        fullName: editForm.fullName.trim(),
        phone: editForm.phone.trim(),
        gender: editForm.gender,
        address: editForm.address.trim() || undefined,
        allergies: editForm.allergiesText
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      };
      if (editForm.age && !isNaN(Number(editForm.age))) {
        payload.age = Number(editForm.age);
      }
      if (editForm.bloodGroup) {
        payload.bloodGroup = editForm.bloodGroup;
      }
      const res = await fetch(`/api/crm/patients/${patient.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update patient profile");
      }
      setEditOpen(false);
      await loadPatientRecords();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Failed to save profile");
    } finally {
      setSavingEdit(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-32 animate-pulse rounded-xl border border-slate-200 bg-white" />
        <div className="h-96 animate-pulse rounded-xl border border-slate-200 bg-white" />
      </div>
    );
  }

  if (error || !patient) {
    return (
      <div className="space-y-4">
        <Link
          href="/opd"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to OPD Clinical
        </Link>
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs font-medium text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error || "Patient not found"}</span>
        </div>
      </div>
    );
  }

  const allergies = patient.allergies || [];

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link
            href="/patients"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Patients
          </Link>
          <Link
            href="/opd"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            OPD Clinical
          </Link>
          <button
            type="button"
            onClick={loadPatientRecords}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openEditModal}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Pencil className="h-3.5 w-3.5 text-slate-500" />
            Edit Profile
          </button>
          <button
            type="button"
            onClick={() => openWaModal()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Send WhatsApp
          </button>
          <button
            type="button"
            onClick={() => openPrintCasePaper()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5 text-blue-600" />
            Print Case Paper
          </button>
          <Link
            href={`/billing?patientId=${patient.id}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Receipt className="h-3.5 w-3.5 text-emerald-600" />
            Create Bill
          </Link>
          <Link
            href={`/dashboard/copilot?patientId=${patient.id}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
          >
            <Sparkles className="h-3.5 w-3.5" />
            AI Copilot
          </Link>
          <Link
            href={`/appointments?patientId=${patient.id}`}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Calendar className="h-3.5 w-3.5" />
            Book Appointment
          </Link>
        </div>
      </div>

      {/* Patient Profile Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-bold text-slate-900">{patient.fullName}</h1>
              {patient.uhid && (
                <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                  {patient.uhid}
                </span>
              )}
              {patient.gender && (
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold capitalize text-slate-700">
                  {patient.gender}
                  {patient.age ? ` · ${patient.age}Y` : ""}
                </span>
              )}
              {patient.bloodGroup && (
                <span className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">
                  {patient.bloodGroup}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
              {(patient.phoneE164 || patient.phone) && (
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Phone className="h-3.5 w-3.5 text-slate-400" />
                  {patient.phoneE164 || patient.phone}
                </span>
              )}
              {patient.address && <span>{patient.address}</span>}
            </div>

            {allergies.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-800">
                  <AlertTriangle className="h-3 w-3" />
                  Allergies: {allergies.join(", ")}
                </span>
              </div>
            )}
          </div>

          {/* Summary KPIs */}
          <div className="grid grid-cols-4 gap-2 shrink-0">
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-center">
              <p className="text-[10px] font-semibold uppercase text-slate-500">Workups</p>
              <p className="text-base font-bold text-slate-900 tabular-nums">{workups.length}</p>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-center">
              <p className="text-[10px] font-semibold uppercase text-emerald-700">Rx</p>
              <p className="text-base font-bold text-emerald-700 tabular-nums">{prescriptions.length}</p>
            </div>
            <div className="rounded-lg border border-blue-200 bg-blue-50/60 px-3 py-2 text-center">
              <p className="text-[10px] font-semibold uppercase text-blue-700">Bills</p>
              <p className="text-base font-bold text-blue-700 tabular-nums">{invoices.length}</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-center">
              <p className="text-[10px] font-semibold uppercase text-slate-500">Visits</p>
              <p className="text-base font-bold text-slate-900 tabular-nums">{appointments.length}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Section Tabs */}
      <div className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-slate-100/80 p-1">
        {(
          [
            { id: "workups", label: `Medical Workups (${workups.length})`, icon: FileText },
            { id: "prescriptions", label: `Prescriptions (${prescriptions.length})`, icon: Pill },
            { id: "invoices", label: `Bills & Invoices (${invoices.length})`, icon: Receipt },
            { id: "appointments", label: `Appointments (${appointments.length})`, icon: Calendar },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition",
                activeTab === tab.id
                  ? "bg-white text-blue-700 shadow-2xs ring-1 ring-slate-200/80"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: OPD MEDICAL WORKUPS */}
      {activeTab === "workups" && (
        <div className="space-y-3">
          {workups.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-xs text-slate-500">
              No OPD medical workup sheets recorded yet.
            </div>
          ) : (
            workups.map((w) => {
              const meta = OPD_WORKUP_META[w.workupReason];
              const entries = Object.entries(w.workupDataJson || {}).filter(
                ([, val]) => val !== null && val !== undefined && val !== ""
              );
              const diagnosisText = (w.diagnoses || [])
                .map((d) => d.description)
                .filter(Boolean)
                .join(", ");
              const complaintsText = (w.chiefComplaints || []).join(", ");

              return (
                <div
                  key={w.id}
                  onClick={() => openDocModal({ type: "workup", data: w }, "view")}
                  className="group rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3 cursor-pointer hover:border-blue-300 hover:shadow-sm transition-all"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-sm font-bold text-slate-900 group-hover:text-blue-700 transition-colors">
                        {meta?.label || w.workupReason}
                      </span>
                      {w.consultationNumber && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                          {w.consultationNumber}
                        </span>
                      )}
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold",
                          w.status === "FINALIZED"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                            : "border-amber-200 bg-amber-50 text-amber-700"
                        )}
                      >
                        {w.status === "FINALIZED" ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : (
                          <Clock className="h-3 w-3" />
                        )}
                        {w.status}
                      </span>
                      <span className="text-xs text-slate-500 tabular-nums">
                        Date: {w.consultationDate}
                      </span>
                    </div>

                    <div
                      className="flex flex-wrap items-center gap-1.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => openDocModal({ type: "workup", data: w }, "view")}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Eye className="h-3 w-3 text-slate-500" />
                        View
                      </button>
                      <button
                        type="button"
                        onClick={() => openDocModal({ type: "workup", data: w }, "edit")}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Pencil className="h-3 w-3 text-blue-600" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => openPrintCasePaper(w)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Printer className="h-3 w-3 text-blue-600" />
                        Print
                      </button>
                      <button
                        type="button"
                        onClick={() => openWaModal({ type: "workup", data: w })}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                      >
                        <Send className="h-3 w-3" />
                        Send
                      </button>
                    </div>
                  </div>

                  {(complaintsText || diagnosisText || w.advice || w.physicalExamination) && (
                    <div className="grid grid-cols-1 gap-2 rounded-lg bg-slate-50 p-3 text-xs sm:grid-cols-3">
                      {complaintsText && (
                        <div>
                          <span className="font-semibold text-slate-500">Chief Complaint: </span>
                          <span className="text-slate-800">{complaintsText}</span>
                        </div>
                      )}
                      {diagnosisText && (
                        <div>
                          <span className="font-semibold text-slate-500">Diagnosis: </span>
                          <span className="text-slate-800">{diagnosisText}</span>
                        </div>
                      )}
                      {(w.advice || w.physicalExamination) && (
                        <div>
                          <span className="font-semibold text-slate-500">
                            {w.advice ? "Advice: " : "Examination: "}
                          </span>
                          <span className="text-slate-800">
                            {w.advice || w.physicalExamination}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {entries.length > 0 && (
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                      {entries.slice(0, 8).map(([k, v]) => (
                        <div
                          key={k}
                          className="rounded-lg border border-slate-100 bg-slate-50/50 px-2.5 py-1.5 text-[11px]"
                        >
                          <p className="text-[10px] font-semibold text-slate-400">
                            {formatWorkupKey(k)}
                          </p>
                          <p className="truncate font-medium text-slate-800">
                            {formatWorkupValue(v)}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2: PRESCRIPTIONS */}
      {activeTab === "prescriptions" && (
        <div className="space-y-3">
          {prescriptions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-xs text-slate-500">
              No prescriptions created for this patient yet.
            </div>
          ) : (
            prescriptions.map((rx) => (
              <div
                key={rx.id}
                onClick={() => openDocModal({ type: "prescription", data: rx }, "view")}
                className="group rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3 cursor-pointer hover:border-blue-300 hover:shadow-sm transition-all"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-slate-900 group-hover:text-blue-700 transition-colors">
                      {rx.diagnosis || "OPD Prescription"}
                    </span>
                    <span
                      className={cn(
                        "rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase",
                        rx.status === "APPROVED"
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : "border-amber-200 bg-amber-50 text-amber-700"
                      )}
                    >
                      {rx.status}
                    </span>
                    <span className="text-xs text-slate-500 tabular-nums">
                      {new Date(rx.createdAt).toLocaleDateString("en-IN")}
                    </span>
                  </div>
                  <div
                    className="flex flex-wrap items-center gap-1.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => openDocModal({ type: "prescription", data: rx }, "view")}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Eye className="h-3 w-3 text-slate-500" />
                      View
                    </button>
                    {rx.status !== "APPROVED" && (
                      <button
                        type="button"
                        onClick={() => openDocModal({ type: "prescription", data: rx }, "edit")}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Pencil className="h-3 w-3 text-blue-600" />
                        Edit
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openPrintPrescription(rx)}
                      className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 cursor-pointer"
                    >
                      <Printer className="h-3 w-3" />
                      Print Rx
                    </button>
                    <button
                      type="button"
                      onClick={() => openWaModal({ type: "prescription", data: rx })}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                    >
                      <Send className="h-3 w-3" />
                      Send
                    </button>
                  </div>
                </div>

                {rx.itemsJson && rx.itemsJson.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-100 text-[11px] font-semibold text-slate-500">
                          <th className="py-2 pr-4">Medicine</th>
                          <th className="py-2 pr-4">Dosage</th>
                          <th className="py-2 pr-4">Frequency</th>
                          <th className="py-2 pr-4">Duration</th>
                          <th className="py-2">Instructions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {rx.itemsJson.map((m, idx) => (
                          <tr key={idx}>
                            <td className="py-2 pr-4 font-semibold text-slate-900">
                              {m.brandName || m.genericName || "Medicine"}
                            </td>
                            <td className="py-2 pr-4 text-slate-600">{m.dosage || "—"}</td>
                            <td className="py-2 pr-4 text-slate-600">{m.frequency || "—"}</td>
                            <td className="py-2 pr-4 text-slate-600 tabular-nums">
                              {m.durationDays ? `${m.durationDays} days` : "—"}
                            </td>
                            <td className="py-2 text-slate-600">{m.instructions || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 3: BILLS & INVOICES */}
      {activeTab === "invoices" && (
        <div className="space-y-3">
          {invoices.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-xs text-slate-500">
              No bills or invoices created for this patient yet.
            </div>
          ) : (
            invoices.map((inv) => {
              const lineItems = inv.items || inv.itemsJson || [];
              const displayTotal = Number(inv.grandTotal ?? inv.totalAmount ?? 0);
              return (
                <div
                  key={inv.id}
                  onClick={() => openDocModal({ type: "invoice", data: inv }, "view")}
                  className="group rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3 cursor-pointer hover:border-blue-300 hover:shadow-sm transition-all"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono text-sm font-bold text-slate-900 group-hover:text-blue-700 transition-colors">
                        {inv.invoiceNumber}
                      </span>
                      <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[10px] font-bold uppercase text-blue-700">
                        {inv.status}
                      </span>
                      <span className="text-sm font-bold text-slate-900 tabular-nums">
                        ₹{displayTotal.toLocaleString("en-IN")}
                      </span>
                    </div>
                    <div
                      className="flex flex-wrap items-center gap-1.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => openDocModal({ type: "invoice", data: inv }, "view")}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Eye className="h-3 w-3 text-slate-500" />
                        View
                      </button>
                      {inv.status === "DRAFT" && (
                        <button
                          type="button"
                          onClick={() => openDocModal({ type: "invoice", data: inv }, "edit")}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <Pencil className="h-3 w-3 text-blue-600" />
                          Edit
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openPrintInvoice(inv)}
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 cursor-pointer"
                      >
                        <Printer className="h-3 w-3" />
                        Print Bill
                      </button>
                      <button
                        type="button"
                        onClick={() => openWaModal({ type: "invoice", data: inv })}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                      >
                        <Send className="h-3 w-3" />
                        Send
                      </button>
                    </div>
                  </div>

                  {lineItems.length > 0 && (
                    <div className="space-y-1 text-xs">
                      {lineItems.map((item, idx) => (
                        <div key={idx} className="flex justify-between text-slate-600">
                          <span>
                            {item.description || item.tariffName || item.name || "Service"} ×{" "}
                            {item.quantity ?? item.qty ?? 1}
                          </span>
                          <span className="font-semibold text-slate-900 tabular-nums">
                            ₹
                            {Number(
                              item.amount ??
                                item.totalPrice ??
                                (item.quantity ?? item.qty ?? 1) * (item.unitPrice ?? item.rate ?? 0)
                            ).toLocaleString("en-IN")}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 4: APPOINTMENTS */}
      {activeTab === "appointments" && (
        <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 shadow-2xs">
          {appointments.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              No appointments recorded.
            </div>
          ) : (
            appointments.map((apt) => (
              <div
                key={apt.id}
                onClick={() => openDocModal({ type: "appointment", data: apt }, "view")}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs cursor-pointer hover:bg-slate-50/80 transition-colors"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    {apt.tokenNumber && (
                      <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                        #{apt.tokenNumber}
                      </span>
                    )}
                    <span className="font-bold text-slate-900 tabular-nums">
                      {apt.appointmentDate} · {apt.timeSlot}
                    </span>
                    <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold capitalize text-slate-700">
                      {apt.status.replace("_", " ")}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-slate-500">
                    {apt.doctorName && (
                      <span className="inline-flex items-center gap-1">
                        <Stethoscope className="h-3 w-3" />
                        {apt.doctorName}
                      </span>
                    )}
                    {apt.branchCode && (
                      <span className="inline-flex items-center gap-1">
                        <Building2 className="h-3 w-3" />
                        {apt.branchCode}
                      </span>
                    )}
                  </div>
                </div>
                <div
                  className="flex flex-wrap items-center gap-1.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => openDocModal({ type: "appointment", data: apt }, "view")}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Eye className="h-3 w-3 text-slate-500" />
                    View
                  </button>
                  <button
                    type="button"
                    onClick={() => openDocModal({ type: "appointment", data: apt }, "edit")}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Pencil className="h-3 w-3 text-blue-600" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => openPrintAppointmentToken(apt)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Printer className="h-3 w-3 text-blue-600" />
                    Token
                  </button>
                  <button
                    type="button"
                    onClick={() => openWaModal({ type: "appointment", data: apt })}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                  >
                    <Send className="h-3 w-3" />
                    Send
                  </button>
                  <Link
                    href={`/opd?patientId=${patient.id}&appointmentId=${apt.id}`}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Open in OPD
                  </Link>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Document Viewer & Editor Modal */}
      <PatientDocumentModal
        open={docModalOpen}
        onOpenChange={setDocModalOpen}
        initialMode={docModalMode}
        doc={selectedDoc}
        patientId={patient.id}
        patientName={patient.fullName}
        onSaved={loadPatientRecords}
        onPrint={handlePrintFromDocModal}
        onSendToPatient={(sel) => {
          setDocModalOpen(false);
          openWaModal(sel);
        }}
      />

      {/* Token Slip Print Modal (for Appointment Token) */}
      <TokenSlipPrintModal
        open={tokenPrintOpen}
        onOpenChange={setTokenPrintOpen}
        appointment={tokenPrintAppt}
      />

      {/* Clinic Print Settings Modal */}
      <UniversalPrintModal
        open={printOpen}
        onOpenChange={setPrintOpen}
        templateType={printTemplate}
        title={printTitle}
        data={printData}
        availableTemplates={printTemplatesList}
      />

      {/* Send via WhatsApp Modal */}
      <Dialog open={waOpen} onOpenChange={setWaOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <MessageSquare className="h-4 w-4 text-emerald-600" />
              Send to Patient via WhatsApp
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Send prescription, invoice, or medical record to <strong>{patient.fullName}</strong>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1 text-xs">
            {waDocContext && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] text-emerald-900">
                <span className="font-bold uppercase tracking-wider text-[10px] block text-emerald-700">
                  Selected Document Attached
                </span>
                {waDocContext.type === "workup" &&
                  `${OPD_WORKUP_META[waDocContext.data.workupReason]?.label || waDocContext.data.workupReason} (${waDocContext.data.consultationDate})`}
                {waDocContext.type === "prescription" &&
                  `Prescription: ${waDocContext.data.diagnosis || "OPD Rx"} (${new Date(waDocContext.data.createdAt).toLocaleDateString("en-IN")})`}
                {waDocContext.type === "invoice" &&
                  `Invoice ${waDocContext.data.invoiceNumber} — ₹${Number(waDocContext.data.grandTotal ?? waDocContext.data.totalAmount ?? 0).toLocaleString("en-IN")}`}
                {waDocContext.type === "appointment" &&
                  `Appointment ${waDocContext.data.tokenNumber ? `#${waDocContext.data.tokenNumber}` : ""} on ${waDocContext.data.appointmentDate} · ${waDocContext.data.timeSlot}`}
              </div>
            )}
            <div>
              <label className="font-semibold text-slate-700 block mb-1">WhatsApp Mobile</label>
              <Input
                value={waPhone}
                onChange={(e) => setWaPhone(e.target.value)}
                className="h-8 text-xs tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              {(
                [
                  { id: "prescription_ready_v1", title: "Prescription (Rx)", desc: "Latest digital prescription & instructions" },
                  { id: "bill_receipt_v1", title: "Invoice / Bill Receipt", desc: "Tax invoice & payment receipt details" },
                  { id: "appointment_confirmation_v1", title: "Medical Record Summary", desc: "Visit & clinical care summary" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setWaTemplate(opt.id)}
                  className={`w-full text-left rounded-lg border p-2.5 transition ${
                    waTemplate === opt.id
                      ? "border-emerald-500 bg-emerald-50/70"
                      : "border-slate-200 bg-white hover:bg-slate-50"
                  }`}
                >
                  <div className="font-semibold text-slate-900">{opt.title}</div>
                  <div className="text-[11px] text-slate-500">{opt.desc}</div>
                </button>
              ))}
            </div>
            {waFeedback && (
              <div
                className={`rounded-lg border p-2 font-medium ${
                  waFeedback.type === "ok"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-rose-200 bg-rose-50 text-rose-700"
                }`}
              >
                {waFeedback.text}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button type="button" variant="outline" size="sm" onClick={() => setWaOpen(false)} className="h-8 text-xs">
                Close
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={waSending}
                onClick={handleSendWhatsApp}
                className="h-8 bg-emerald-600 hover:bg-emerald-700 text-xs font-bold gap-1.5"
              >
                {waSending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                Send on WhatsApp
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Edit Patient Profile Modal */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900">
              Edit Patient Profile
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Update demographics, contact details, and allergies for {patient.uhid}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1 text-xs">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Full Name</label>
              <Input
                value={editForm.fullName}
                onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                className="h-8 text-xs"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Mobile</label>
                <Input
                  value={editForm.phone}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  className="h-8 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Age</label>
                <Input
                  type="number"
                  value={editForm.age}
                  onChange={(e) => setEditForm({ ...editForm, age: e.target.value })}
                  className="h-8 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Gender</label>
                <select
                  value={editForm.gender}
                  onChange={(e) => setEditForm({ ...editForm, gender: e.target.value as "male" | "female" | "other" })}
                  className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs"
                >
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="other">Other</option>
                </select>
              </div>
            </div>
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Address</label>
              <Input
                value={editForm.address}
                onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                className="h-8 text-xs"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Allergies (comma separated)</label>
              <Input
                value={editForm.allergiesText}
                onChange={(e) => setEditForm({ ...editForm, allergiesText: e.target.value })}
                placeholder="e.g. Penicillin, Sulfa"
                className="h-8 text-xs"
              />
            </div>
            {editError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-rose-700 font-medium">
                {editError}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button type="button" variant="outline" size="sm" onClick={() => setEditOpen(false)} className="h-8 text-xs">
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={savingEdit}
                onClick={handleSaveEdit}
                className="h-8 bg-blue-600 hover:bg-blue-700 text-xs font-bold"
              >
                {savingEdit ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null}
                Save Changes
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
