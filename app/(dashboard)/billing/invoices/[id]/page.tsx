"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Printer,
  CheckCircle2,
  Clock,
  AlertCircle,
  Wallet,
  PencilLine,
  Plus,
  User,
  RefreshCw,
  Loader2,
  SlidersHorizontal,
  MessageSquare,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { PrintoutEngine, type MockPrintData } from "@/components/print/PrintoutEngine";
import {
  DEFAULT_PRINT_CONFIGS,
  normalizePrintConfig,
  type DefaultPrintConfig,
  type PrintTemplateType,
} from "@/lib/print-defaults";
import { formatCurrencyINR } from "@/utils/formatting";

interface InvoiceItemRecord {
  description?: string;
  name?: string;
  quantity?: number;
  unitPrice?: number;
  discount?: number;
  gstRate?: number;
  taxRate?: number;
  taxRatePercent?: number;
  taxAmount?: number;
  total?: number;
  amount?: number;
}

interface InvoiceRecord {
  id: string;
  invoiceNumber: string;
  patientId: string;
  status: string;
  invoiceType: string;
  items: InvoiceItemRecord[];
  subtotal: string | number;
  taxTotal: string | number;
  discountTotal: string | number;
  grandTotal: string | number;
  amountPaid: string | number;
  balanceDue: string | number;
  paymentStatus: "pending" | "partially_paid" | "paid" | "refunded";
  paymentMode: string;
  notes: string | null;
  createdAt: string;
  billingEntityId?: string | null;
  billingEntitySnapshotJson?: {
    id: string;
    name: string;
    legalName?: string | null;
    code: string;
    invoicePrefix: string;
    logoUrl?: string | null;
    isGstEnabled: boolean;
    defaultGstMode: "exempt" | "exclude" | "include";
    gstin?: string | null;
    stateCode?: string;
    address?: string;
    phone?: string | null;
    email?: string | null;
    bannerTitle?: string | null;
  } | null;
}

interface PaymentRecord {
  id: string;
  receiptNumber: string;
  amount: string | number;
  paymentMode: string;
  transactionReference: string | null;
  paymentTimestamp: string;
}

interface PatientSummary {
  id: string;
  uhid: string | null;
  fullName: string;
  phone: string | null;
  phoneE164: string | null;
  age: number | null;
  gender: string | null;
  address: string | null;
}

export default function InvoiceDetailPage() {
  const params = useParams<{ id: string }>();
  const invoiceId = params?.id;

  const [invoice, setInvoice] = useState<InvoiceRecord | null>(null);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [patient, setPatient] = useState<PatientSummary | null>(null);
  const [doctorName, setDoctorName] = useState<string>("");
  const [operatorName, setOperatorName] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Print Settings Template state
  const [templateType, setTemplateType] = useState<PrintTemplateType>("opd_billing");
  const [printConfig, setPrintConfig] = useState<DefaultPrintConfig>(
    () => DEFAULT_PRINT_CONFIGS.opd_billing
  );

  // Collect Balance Payment state
  const [collectAmount, setCollectAmount] = useState<string>("");
  const [collectMode, setCollectMode] = useState<"upi" | "cash" | "card" | "netbanking" | "insurance">("upi");
  const [collectRef, setCollectRef] = useState<string>("");
  const [collecting, setCollecting] = useState(false);
  const [collectMsg, setCollectMsg] = useState<string | null>(null);
  const [sendingWa, setSendingWa] = useState(false);

  const loadInvoice = useCallback(async () => {
    if (!invoiceId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/crm/invoices/${invoiceId}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to load invoice");
      }
      setInvoice(data.invoice);
      setPayments(data.payments || []);
      setPatient(data.patient || null);
      setDoctorName(data.doctorName || "");
      setOperatorName(data.operatorName || "");
      const due = Number(data.invoice?.balanceDue || 0);
      setCollectAmount(due > 0 ? String(due) : "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load invoice");
    } finally {
      setLoading(false);
    }
  }, [invoiceId]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadInvoice();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadInvoice]);

  useEffect(() => {
    let active = true;
    fetch(`/api/crm/print-settings?templateType=${templateType}`)
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        if (json?.success && json.data) {
          setPrintConfig(normalizePrintConfig(templateType, json.data));
        } else {
          setPrintConfig(DEFAULT_PRINT_CONFIGS[templateType] || DEFAULT_PRINT_CONFIGS.opd_billing);
        }
      })
      .catch(() => {
        if (active) {
          setPrintConfig(DEFAULT_PRINT_CONFIGS[templateType] || DEFAULT_PRINT_CONFIGS.opd_billing);
        }
      });
    return () => {
      active = false;
    };
  }, [templateType]);

  const handleCollectPayment = async (fullBalance: boolean) => {
    if (!invoice) return;
    const due = Number(invoice.balanceDue || 0);
    const amountToPay = fullBalance ? due : parseFloat(collectAmount);
    if (!amountToPay || amountToPay <= 0) return;

    setCollecting(true);
    setCollectMsg(null);
    setError(null);
    try {
      const res = await fetch(`/api/crm/invoices/${invoice.id}/payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: amountToPay,
          paymentMode: collectMode,
          transactionReference: collectRef.trim() || null,
          isAdvance: amountToPay < due,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to record payment");
      }
      setCollectMsg(
        amountToPay >= due
          ? "Invoice marked as Fully Paid!"
          : `Collected ${formatCurrencyINR(amountToPay)} successfully.`
      );
      setCollectRef("");
      await loadInvoice();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to record payment");
    } finally {
      setCollecting(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white" />
        <div className="h-[520px] animate-pulse rounded-xl border border-slate-200 bg-white" />
      </div>
    );
  }

  if (error && !invoice) {
    return (
      <div className="space-y-4">
        <Link
          href="/billing"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Billing
        </Link>
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs font-medium text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      </div>
    );
  }

  if (!invoice) return null;

  const grandTotal = Number(invoice.grandTotal || 0);
  const amountPaid = Number(invoice.amountPaid || 0);
  const balanceDue = Number(invoice.balanceDue || 0);
  const isDraft = invoice.status === "DRAFT";
  const isPaid = invoice.paymentStatus === "paid" || balanceDue <= 0;

  const printData: Partial<MockPrintData> = {
    patientName: patient?.fullName || "Patient",
    uhid: patient?.uhid || "",
    age: patient?.age ?? "",
    gender: patient?.gender || "",
    phone: patient?.phoneE164 || patient?.phone || "",
    address: patient?.address || "",
    doctorName: doctorName || "",
    operatorName: operatorName || "",
    billNo: invoice.invoiceNumber,
    invoiceNo: invoice.invoiceNumber,
    receiptNo: payments[0]?.receiptNumber || invoice.invoiceNumber,
    date: new Date(invoice.createdAt).toLocaleDateString("en-IN"),
    time: new Date(invoice.createdAt).toLocaleTimeString("en-IN", { timeStyle: "short" }),
    paidAmount: amountPaid,
    balanceDue,
    paymentStatus: invoice.paymentStatus,
    paymentMode: invoice.paymentMode,
    invoiceNotes: invoice.notes || undefined,
    billingEntity: invoice.billingEntitySnapshotJson
      ? {
          name: invoice.billingEntitySnapshotJson.name,
          legalName: invoice.billingEntitySnapshotJson.legalName,
          logoUrl: invoice.billingEntitySnapshotJson.logoUrl,
          gstin: invoice.billingEntitySnapshotJson.gstin,
          stateCode: invoice.billingEntitySnapshotJson.stateCode,
          address: invoice.billingEntitySnapshotJson.address,
          phone: invoice.billingEntitySnapshotJson.phone,
          email: invoice.billingEntitySnapshotJson.email,
          bannerTitle: invoice.billingEntitySnapshotJson.bannerTitle,
          isGstEnabled: invoice.billingEntitySnapshotJson.isGstEnabled,
        }
      : undefined,
    paymentTransactions: payments.map((p) => ({
      receiptNumber: p.receiptNumber,
      amount: Number(p.amount || 0),
      paymentMode: p.paymentMode,
      transactionReference: p.transactionReference,
      paymentTimestamp: p.paymentTimestamp,
    })),
    billingItems: (invoice.items || []).map((item, idx) => {
      const qty = Number(item.quantity ?? 1);
      const rate = Number(item.unitPrice ?? 0);
      const discount = Number(item.discount ?? 0);
      const gstRate = Number(item.gstRate ?? item.taxRate ?? item.taxRatePercent ?? 0);
      const taxable = Number(item.amount ?? Math.max(0, qty * rate - discount));
      const tax = Number(item.taxAmount ?? 0);
      const amount = Number(item.total ?? taxable + tax);
      return {
        srNo: idx + 1,
        description: item.description || item.name || "Service",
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
  };

  return (
    <div className="space-y-5">
      {/* Top Action Bar (hidden on print) */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-2">
          <Link
            href="/billing?tab=history"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Invoice Register
          </Link>
          <Link
            href="/billing"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" />
            New Invoice
          </Link>
          {patient && (
            <Link
              href={`/patients/${patient.id}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
            >
              <User className="h-3.5 w-3.5" />
              Patient Profile
            </Link>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
            {(
              [
                { id: "opd_billing", label: "A4 Tax Bill" },
                { id: "opd_receipt", label: "Receipt" },
                { id: "thermal_print", label: "80mm Thermal" },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTemplateType(t.id)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                  templateType === t.id
                    ? "bg-white text-blue-700 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <Link
            href="/settings/printouts"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Template Settings
          </Link>

          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={sendingWa || !patient || isDraft}
            title={isDraft ? "Issue the bill before sending it" : undefined}
            onClick={async () => {
              if (!invoice || !patient) return;
              const phone = (patient.phoneE164 || patient.phone || "").trim();
              if (!phone || phone.replace(/\D/g, "").length < 10) {
                toast.error("Patient mobile number is missing or invalid.");
                return;
              }
              setSendingWa(true);
              try {
                const res = await fetch("/api/crm/whatsapp/outbox", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    action: "send_patient_document",
                    patientId: invoice.patientId,
                    recipientPhone: phone,
                    documentType: "invoice",
                    documentId: invoice.id,
                  }),
                });
                const json = await res.json().catch(() => ({}));
                if (!res.ok || !json.success) {
                  throw new Error(json.error || "Failed to send invoice via WhatsApp.");
                }
                toast.success(`Invoice ${invoice.invoiceNumber} sent to ${phone} via WhatsApp.`);
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Failed to send WhatsApp notification.");
              } finally {
                setSendingWa(false);
              }
            }}
            className="h-8 border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-xs font-semibold gap-1.5 cursor-pointer"
          >
            {sendingWa ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <MessageSquare className="h-3.5 w-3.5" />
            )}
            Send via WhatsApp
          </Button>

          <Button
            type="button"
            size="sm"
            disabled={isDraft}
            title={isDraft ? "Issue the bill before printing it" : undefined}
            onClick={() => window.print()}
            className="h-8 bg-blue-600 hover:bg-blue-700 text-xs font-semibold gap-1.5"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Invoice
          </Button>
        </div>
      </div>

      {/* Invoice Status & Payment Settlement Strip (hidden on print) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 print:hidden">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="font-mono text-base font-bold text-slate-900">
                {invoice.invoiceNumber}
              </span>
              <Badge
                variant={
                  invoice.status === "VOID"
                    ? "destructive"
                    : invoice.status === "DRAFT"
                    ? "outline"
                    : isPaid
                    ? "success"
                    : "warning"
                }
                className="text-[11px] uppercase"
              >
                {invoice.status === "VOID"
                  ? "VOID"
                  : invoice.status === "DRAFT"
                  ? "DRAFT"
                  : isPaid
                  ? "PAID"
                  : invoice.paymentStatus === "partially_paid"
                  ? "PARTIALLY PAID"
                  : "UNPAID / DUE"}
              </Badge>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={loadInvoice}
            >
              <RefreshCw className="h-3 w-3" /> Refresh
            </Button>
          </div>

          <div className="grid grid-cols-3 gap-3 pt-1">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-[10px] font-semibold uppercase text-slate-500">Grand Total</p>
              <p className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                {formatCurrencyINR(grandTotal)}
              </p>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
              <p className="text-[10px] font-semibold uppercase text-emerald-700">Paid</p>
              <p className="mt-0.5 text-base font-bold text-emerald-700 tabular-nums">
                {formatCurrencyINR(amountPaid)}
              </p>
            </div>
            <div
              className={`rounded-lg border p-3 ${
                balanceDue > 0
                  ? "border-amber-200 bg-amber-50/70"
                  : "border-slate-200 bg-slate-50"
              }`}
            >
              <p className="text-[10px] font-semibold uppercase text-slate-500">Balance Due</p>
              <p
                className={`mt-0.5 text-base font-bold tabular-nums ${
                  balanceDue > 0 ? "text-amber-800" : "text-slate-600"
                }`}
              >
                {formatCurrencyINR(balanceDue)}
              </p>
            </div>
          </div>

          {payments.length > 0 && (
            <div className="pt-2 border-t border-slate-100">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Recorded Payments ({payments.length})
              </p>
              <div className="space-y-1 text-xs">
                {payments.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded bg-slate-50 px-2.5 py-1.5"
                  >
                    <span className="font-mono text-slate-700">
                      {p.receiptNumber} · <span className="uppercase">{p.paymentMode}</span>
                    </span>
                    <span className="font-bold text-emerald-700 tabular-nums">
                      {formatCurrencyINR(Number(p.amount))}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Collect Balance / Mark Fully Paid Card */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 shadow-2xs flex flex-col justify-between space-y-3">
          {isDraft ? (
            <div className="flex h-full flex-col items-center justify-center space-y-2.5 py-4 text-center">
              <p className="text-sm font-bold text-slate-900">This bill is still a draft</p>
              <p className="text-xs text-slate-500">
                Payment can be collected after the bill is issued.
              </p>
              <Link
                href={`/billing?draft=${invoice.id}`}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <PencilLine className="h-3.5 w-3.5" />
                Continue Draft
              </Link>
            </div>
          ) : isPaid ? (
            <div className="flex flex-col items-center justify-center h-full py-4 text-center space-y-1.5">
              <CheckCircle2 className="h-8 w-8 text-emerald-600" />
              <p className="text-sm font-bold text-slate-900">Invoice Fully Settled</p>
              <p className="text-xs text-slate-500">
                Full payment has been recorded in PostgreSQL.
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-2.5">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <Wallet className="h-3.5 w-3.5 text-blue-600" />
                  Collect Balance Payment
                </h2>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] font-medium text-slate-600 block mb-1">
                      Amount (₹)
                    </label>
                    <Input
                      type="number"
                      min={1}
                      max={balanceDue}
                      value={collectAmount}
                      onChange={(e) => setCollectAmount(e.target.value)}
                      className="h-8 text-xs font-bold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-slate-600 block mb-1">
                      Mode
                    </label>
                    <select
                      value={collectMode}
                      onChange={(e) => setCollectMode(e.target.value as typeof collectMode)}
                      className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs"
                    >
                      <option value="upi">UPI</option>
                      <option value="cash">Cash</option>
                      <option value="card">Card</option>
                      <option value="netbanking">NetBanking</option>
                      <option value="insurance">Insurance</option>
                    </select>
                  </div>
                </div>

                <Input
                  value={collectRef}
                  onChange={(e) => setCollectRef(e.target.value)}
                  placeholder="Optional UTR / Reference"
                  className="h-8 text-xs"
                />

                {collectMsg && (
                  <p className="text-xs font-semibold text-emerald-700">{collectMsg}</p>
                )}
                {error && <p className="text-xs font-semibold text-rose-600">{error}</p>}
              </div>

              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={collecting}
                  onClick={() => handleCollectPayment(false)}
                  className="flex-1 h-8 text-xs font-semibold"
                >
                  {collecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Record Partial"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={collecting}
                  onClick={() => handleCollectPayment(true)}
                  className="flex-1 h-8 bg-emerald-600 hover:bg-emerald-700 text-xs font-bold"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                  Mark Fully Paid
                </Button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Live Clinic Printout Template Preview */}
      <div
        data-print-viewport
        className="rounded-xl border border-slate-200 bg-slate-900/95 p-4 sm:p-6 flex justify-center overflow-auto print:border-0 print:bg-white print:p-0 print:block print:overflow-visible"
      >
        <div className="shadow-2xl print:shadow-none">
          <PrintoutEngine
            templateType={templateType}
            config={printConfig}
            data={printData}
          />
        </div>
      </div>
    </div>
  );
}
