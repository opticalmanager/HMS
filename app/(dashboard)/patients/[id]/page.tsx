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
} from "lucide-react";
import { cn } from "@/lib/utils";
import { UniversalPrintModal } from "@/components/print/UniversalPrintModal";
import type { MockPrintData } from "@/components/print/PrintoutEngine";
import type { PrintTemplateType } from "@/lib/print-defaults";
import { OPD_WORKUP_META, type OpdWorkupReason } from "@/lib/validations/opd-workup";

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

interface PatientAppointment {
  id: string;
  appointmentDate: string;
  timeSlot: string;
  status: string;
  tokenNumber: number | null;
  department: string;
  chiefComplaints: string | null;
  isWalkIn: boolean;
  doctorId: string;
  doctorName: string | null;
  branchId: string | null;
  branchName: string | null;
  branchCode: string | null;
}

interface PatientWorkup {
  id: string;
  appointmentId: string | null;
  consultationDate: string;
  workupReason: OpdWorkupReason;
  status: "DRAFT" | "FINALIZED";
  chiefComplaint: string | null;
  diagnosis: string | null;
  clinicalNotes: string | null;
  workupData: Record<string, unknown> | null;
  finalizedAt: string | null;
  updatedAt: string;
}

interface RxItemJson {
  brandName?: string;
  genericName?: string;
  dosage?: string;
  frequency?: string;
  durationDays?: number;
  instructions?: string;
}

interface PatientPrescription {
  id: string;
  status: string;
  chiefComplaint: string | null;
  diagnosis: string | null;
  advice: string | null;
  followUpDate: string | null;
  itemsJson: RxItemJson[] | null;
  createdAt: string;
  approvedAt: string | null;
}

interface InvoiceItemJson {
  description?: string;
  tariffName?: string;
  name?: string;
  quantity?: number;
  qty?: number;
  unitPrice?: number;
  rate?: number;
  discount?: number;
  tax?: number;
  totalPrice?: number;
  amount?: number;
}

interface PatientInvoice {
  id: string;
  invoiceNumber: string;
  status: string;
  itemsJson: InvoiceItemJson[] | null;
  subtotal: string | number;
  taxAmount: string | number;
  totalAmount: string | number;
  notes: string | null;
  createdAt: string;
  issuedAt: string | null;
}

function formatWorkupKey(key: string): string {
  return key
    .replace(/([A-Z])/g, " $1")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

export default function PatientDetailPage() {
  const params = useParams<{ id: string }>();
  const patientId = params?.id;

  const [patient, setPatient] = useState<PatientEntity | null>(null);
  const [appointments, setAppointments] = useState<PatientAppointment[]>([]);
  const [workups, setWorkups] = useState<PatientWorkup[]>([]);
  const [prescriptions, setPrescriptions] = useState<PatientPrescription[]>([]);
  const [invoices, setInvoices] = useState<PatientInvoice[]>([]);

  const [activeTab, setActiveTab] = useState<"workups" | "prescriptions" | "invoices" | "appointments">("workups");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  const openPrintPrescription = (rx: PatientPrescription) => {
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
      doctorName: latestAppt?.doctorName || "Consulting Doctor",
      date: new Date(rx.createdAt).toLocaleDateString("en-IN"),
      time: new Date(rx.createdAt).toLocaleTimeString("en-IN", { timeStyle: "short" }),
      complaints: rx.chiefComplaint ? [rx.chiefComplaint] : [],
      diagnosis: rx.diagnosis || "",
      advice: rx.advice ? [rx.advice] : [],
      followUp: rx.followUpDate || "",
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

  const openPrintInvoice = (inv: PatientInvoice) => {
    if (!patient) return;
    const latestAppt = appointments[0];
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
      billingItems: (inv.itemsJson || []).map((item, idx) => {
        const qty = Number(item.quantity ?? item.qty ?? 1);
        const rate = Number(item.unitPrice ?? item.rate ?? 0);
        const discount = Number(item.discount ?? 0);
        const tax = Number(item.tax ?? 0);
        const amount = Number(item.totalPrice ?? item.amount ?? qty * rate - discount + tax);
        return {
          srNo: idx + 1,
          description: item.description || item.tariffName || item.name || "Service",
          hsn: "",
          qty,
          rate,
          discount,
          tax,
          amount,
        };
      }),
    });
    setPrintOpen(true);
  };

  const openPrintCasePaper = () => {
    if (!patient) return;
    const latestAppt = appointments[0];
    const latestWorkup = workups[0];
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
      doctorName: latestAppt?.doctorName || "Consulting Doctor",
      date: latestWorkup?.consultationDate || new Date().toLocaleDateString("en-IN"),
      complaints: latestWorkup?.chiefComplaint ? [latestWorkup.chiefComplaint] : [],
      diagnosis: latestWorkup?.diagnosis || "",
      advice: latestWorkup?.clinicalNotes ? [latestWorkup.clinicalNotes] : [],
    });
    setPrintOpen(true);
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
            href="/opd"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to OPD Clinical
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
            onClick={openPrintCasePaper}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5 text-blue-600" />
            Print Case Paper
          </button>
          <Link
            href={`/copilot?patientId=${patient.id}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Open in AI Copilot
          </Link>
          <Link
            href="/appointments"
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
              const entries = Object.entries(w.workupData || {}).filter(
                ([, val]) => val !== null && val !== undefined && val !== ""
              );
              return (
                <div
                  key={w.id}
                  className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2.5">
                      <span className="text-sm font-bold text-slate-900">
                        {meta?.label || w.workupReason}
                      </span>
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
                    </div>
                    <span className="text-xs text-slate-500 tabular-nums">
                      Date: {w.consultationDate}
                    </span>
                  </div>

                  {(w.chiefComplaint || w.diagnosis || w.clinicalNotes) && (
                    <div className="grid grid-cols-1 gap-2 rounded-lg bg-slate-50 p-3 text-xs sm:grid-cols-3">
                      {w.chiefComplaint && (
                        <div>
                          <span className="font-semibold text-slate-500">Chief Complaint: </span>
                          <span className="text-slate-800">{w.chiefComplaint}</span>
                        </div>
                      )}
                      {w.diagnosis && (
                        <div>
                          <span className="font-semibold text-slate-500">Diagnosis: </span>
                          <span className="text-slate-800">{w.diagnosis}</span>
                        </div>
                      )}
                      {w.clinicalNotes && (
                        <div>
                          <span className="font-semibold text-slate-500">Notes: </span>
                          <span className="text-slate-800">{w.clinicalNotes}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {entries.length > 0 && (
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                      {entries.slice(0, 16).map(([k, v]) => (
                        <div
                          key={k}
                          className="rounded-lg border border-slate-100 bg-slate-50/50 px-2.5 py-1.5 text-[11px]"
                        >
                          <p className="text-[10px] font-semibold text-slate-400">
                            {formatWorkupKey(k)}
                          </p>
                          <p className="truncate font-medium text-slate-800">
                            {typeof v === "object" ? JSON.stringify(v) : String(v)}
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
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">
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
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-500 tabular-nums">
                      {new Date(rx.createdAt).toLocaleDateString("en-IN")}
                    </span>
                    <button
                      type="button"
                      onClick={() => openPrintPrescription(rx)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Print Rx (Clinic Template)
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
            invoices.map((inv) => (
              <div
                key={inv.id}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono text-sm font-bold text-slate-900">
                      {inv.invoiceNumber}
                    </span>
                    <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[10px] font-bold uppercase text-blue-700">
                      {inv.status}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-bold text-slate-900 tabular-nums">
                      ₹{Number(inv.totalAmount || 0).toLocaleString("en-IN")}
                    </span>
                    <button
                      type="button"
                      onClick={() => openPrintInvoice(inv)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Print Bill (Clinic Template)
                    </button>
                  </div>
                </div>

                {inv.itemsJson && inv.itemsJson.length > 0 && (
                  <div className="space-y-1 text-xs">
                    {inv.itemsJson.map((item, idx) => (
                      <div key={idx} className="flex justify-between text-slate-600">
                        <span>
                          {item.description || item.tariffName || item.name || "Service"} ×{" "}
                          {item.quantity ?? item.qty ?? 1}
                        </span>
                        <span className="font-semibold text-slate-900 tabular-nums">
                          ₹
                          {Number(
                            item.totalPrice ??
                              item.amount ??
                              (item.quantity ?? item.qty ?? 1) * (item.unitPrice ?? item.rate ?? 0)
                          ).toLocaleString("en-IN")}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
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
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs"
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
                <Link
                  href={`/opd?patientId=${patient.id}&appointmentId=${apt.id}`}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Open Visit in OPD
                </Link>
              </div>
            ))
          )}
        </div>
      )}

      {/* Clinic Print Settings Modal */}
      <UniversalPrintModal
        open={printOpen}
        onOpenChange={setPrintOpen}
        templateType={printTemplate}
        title={printTitle}
        data={printData}
        availableTemplates={printTemplatesList}
      />
    </div>
  );
}
