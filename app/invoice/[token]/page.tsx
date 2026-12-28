"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { AlertCircle, CheckCircle2, Clock, Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PrintoutEngine, type MockPrintData } from "@/components/print/PrintoutEngine";
import { DEFAULT_PRINT_CONFIGS, type PrintTemplateType } from "@/lib/print-defaults";
import { formatCurrencyINR } from "@/utils/formatting";

interface PublicInvoiceItem {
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

interface PublicInvoicePayload {
  invoice: {
    id: string;
    invoiceNumber: string;
    status: string;
    invoiceType: string;
    items: PublicInvoiceItem[];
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
  };
  payments: Array<{
    id: string;
    receiptNumber: string;
    amount: string | number;
    paymentMode: string;
    transactionReference: string | null;
    paymentTimestamp: string;
  }>;
  patient: {
    uhid: string | null;
    fullName: string;
    age: number | null;
    gender: string | null;
    address: string | null;
  } | null;
  branch: {
    name: string;
    addressLine1: string;
    city: string;
    pincode: string;
    phone: string;
  } | null;
  clinic: {
    name: string;
    logoUrl: string | null;
  } | null;
  doctorName: string;
}

export default function PublicInvoicePage() {
  const params = useParams<{ token: string }>();
  const token = params?.token;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [payload, setPayload] = useState<PublicInvoicePayload | null>(null);
  const [templateType, setTemplateType] = useState<PrintTemplateType>("opd_billing");

  useEffect(() => {
    if (!token) return;
    let active = true;
    fetch(`/api/public/invoices/${encodeURIComponent(token)}`, { cache: "no-store" })
      .then((res) => res.json().then((json) => ({ ok: res.ok, json })))
      .then(({ ok, json }) => {
        if (!active) return;
        if (!ok || !json.success) {
          setError(json.error || "Invalid or expired invoice link.");
          return;
        }
        setPayload(json);
      })
      .catch(() => {
        if (active) setError("Unable to load invoice. Please check your connection.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 p-6">
        <div className="flex items-center gap-2 text-sm text-slate-600 bg-white px-5 py-3 rounded-xl border border-slate-200 shadow-xs">
          <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
          Loading your invoice...
        </div>
      </div>
    );
  }

  if (error || !payload) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 p-6">
        <div className="max-w-md w-full rounded-xl border border-rose-200 bg-white p-6 text-center space-y-2 shadow-xs">
          <AlertCircle className="h-8 w-8 text-rose-500 mx-auto" />
          <h1 className="text-base font-bold text-slate-900">Invoice Unavailable</h1>
          <p className="text-xs text-slate-600">
            {error || "This invoice link is invalid or no longer available."}
          </p>
        </div>
      </div>
    );
  }

  const { invoice, payments, patient, branch, clinic, doctorName } = payload;
  const grandTotal = Number(invoice.grandTotal || 0);
  const amountPaid = Number(invoice.amountPaid || 0);
  const balanceDue = Number(invoice.balanceDue ?? Math.max(0, grandTotal - amountPaid));
  const isPaid = invoice.paymentStatus === "paid" || balanceDue <= 0.01;

  const branchAddress = branch
    ? [branch.addressLine1, branch.city, branch.pincode].filter(Boolean).join(", ")
    : "";

  const printData: MockPrintData = {
    clinicName: invoice.billingEntitySnapshotJson?.name || clinic?.name || "Visual Eyez India",
    clinicAddress: invoice.billingEntitySnapshotJson?.address || branchAddress,
    clinicPhone: invoice.billingEntitySnapshotJson?.phone || branch?.phone || "",
    patientName: patient?.fullName || "Patient",
    uhid: patient?.uhid || "",
    age: patient?.age ?? "",
    gender: patient?.gender || "",
    address: patient?.address || "",
    doctorName: doctorName || "",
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
    <div className="min-h-screen bg-slate-200/70 py-6 px-3 sm:px-6 print:bg-white print:p-0">
      <div className="max-w-4xl mx-auto space-y-4 print:space-y-0">
        {/* Top Action Strip (hidden when printing) */}
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-xs flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-mono text-sm font-bold text-slate-900">
              {invoice.invoiceNumber}
            </span>
            <Badge variant={invoice.status === "VOID" ? "destructive" : isPaid ? "success" : "warning"}>
              {invoice.status === "VOID" ? (
                "VOID"
              ) : isPaid ? (
                <span className="inline-flex items-center gap-1">
                  <CheckCircle2 className="h-3 w-3" /> Paid ({formatCurrencyINR(amountPaid)})
                </span>
              ) : (
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" /> Due {formatCurrencyINR(balanceDue)}
                </span>
              )}
            </Badge>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
              {(
                [
                  { id: "opd_billing", label: "Tax Invoice" },
                  { id: "opd_receipt", label: "Receipt" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTemplateType(t.id)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                    templateType === t.id
                      ? "bg-white text-blue-700 shadow-2xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => window.print()}
              className="h-8 bg-blue-600 hover:bg-blue-700 text-xs font-semibold gap-1.5 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              Print / Save PDF
            </Button>
          </div>
        </div>

        {/* Rendered A4 Invoice */}
        <div className="overflow-x-auto rounded-xl border border-slate-300/80 bg-white shadow-sm print:border-none print:shadow-none print:overflow-visible">
          <PrintoutEngine
            id="public-invoice-printout"
            templateType={templateType}
            config={DEFAULT_PRINT_CONFIGS[templateType]}
            data={printData}
          />
        </div>
      </div>
    </div>
  );
}
