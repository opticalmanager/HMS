"use client";

import * as React from "react";
import { useEvaPageBridge } from "@/components/copilot/EvaAssistantProvider";
import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Search,
  Printer,
  CheckCircle2,
  Eye,
  MessageSquare,
  Wallet,
  Calendar,
  RefreshCw,
  Loader2,
  User,
  Send,
  AlertCircle,
  Receipt,
  ChevronDown,
  Check,
  FilePlus2,
  FileText,
  Landmark,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { InvoiceBuilder, type InvoiceBillingEntity } from "@/components/billing/InvoiceBuilder";
import { useActiveBranch } from "@/hooks/useActiveBranch";
import { formatCurrencyINR, formatClinicalDate } from "@/utils/formatting";
import type { Invoice, PaymentMode } from "@/types/hms";

type BillingInvoiceRow = Invoice & {
  billingEntityId?: string | null;
  billingEntityName?: string | null;
  billingEntityCode?: string | null;
};

const ACTIVE_ENTITY_STORAGE_KEY = "hms_active_billing_entity_code_v1";

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function BillingPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { activeBranchId } = useActiveBranch();

  const patientIdParam = searchParams.get("patientId") || "";
  const appointmentIdParam = searchParams.get("appointmentId") || "";
  const doctorIdParam = searchParams.get("doctorId") || "";
  const tabParam = searchParams.get("tab") || "";

  const [activeTab, setActiveTab] = React.useState(
    tabParam === "history" || tabParam === "drawer" ? tabParam : "create"
  );
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<"all" | "paid" | "partially_paid" | "pending">("all");
  const [ledgerDateFilter, setLedgerDateFilter] = React.useState<string>("");

  const [prefillPatient, setPrefillPatient] = React.useState<{
    patientId: string;
    patientName: string;
    patientPhone: string;
    uhid: string;
    patientAge?: number | string;
    patientGender?: string;
    patientAddress?: string;
    appointmentId?: string;
    doctorName?: string;
    initialConsultationFee?: number;
  } | null>(null);

  React.useEffect(() => {
    if (!patientIdParam) {
      void Promise.resolve().then(() => setPrefillPatient(null));
      return;
    }
    let active = true;
    const loadBillingContext = async () => {
      try {
        const [patRes, docRes] = await Promise.all([
          fetch(`/api/crm/patients/${patientIdParam}`),
          doctorIdParam ? fetch("/api/crm/doctors") : Promise.resolve(null),
        ]);
        if (!active) return;

        let doctorName = "";
        let fee = 500;
        if (docRes && docRes.ok) {
          const docData = await docRes.json();
          const matchedDoc = (docData?.doctors || []).find(
            (d: { id: string; fullName: string; consultationFee?: string | number }) =>
              d.id === doctorIdParam
          );
          if (matchedDoc) {
            doctorName = matchedDoc.fullName;
            fee = Number(matchedDoc.consultationFee) || 500;
          }
        }

        if (patRes.ok) {
          const patData = await patRes.json();
          const p = patData?.patient;
          if (p) {
            setPrefillPatient({
              patientId: p.id,
              patientName: p.fullName || "",
              patientPhone: p.phone || "",
              uhid: p.uhid || "",
              patientAge: p.age ?? "",
              patientGender: p.gender || "",
              patientAddress: p.address || "",
              appointmentId: appointmentIdParam || undefined,
              doctorName,
              initialConsultationFee: fee,
            });
          }
        }
      } catch {
        // ignore fallback to manual search
      }
    };
    void loadBillingContext();
    return () => {
      active = false;
    };
  }, [patientIdParam, appointmentIdParam, doctorIdParam]);

  const [invoicesList, setInvoicesList] = React.useState<BillingInvoiceRow[]>([]);
  const [loadingInvoices, setLoadingInvoices] = React.useState(false);

  const [billingEntities, setBillingEntities] = React.useState<InvoiceBillingEntity[]>([]);
  const [activeEntityCode, setActiveEntityCode] = React.useState<string>("");
  const [showAllEntities, setShowAllEntities] = React.useState(false);
  const [loadingEntities, setLoadingEntities] = React.useState(true);
  const [entityMenuOpen, setEntityMenuOpen] = React.useState(false);
  const entityMenuRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!entityMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (entityMenuRef.current && !entityMenuRef.current.contains(e.target as Node)) {
        setEntityMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setEntityMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [entityMenuOpen]);

  const entityParam = (searchParams.get("entity") || "").trim().toUpperCase();

  React.useEffect(() => {
    let active = true;
    const loadEntities = async () => {
      setLoadingEntities(true);
      try {
        const res = await fetch("/api/crm/settings/billing-entities");
        const data = await res.json().catch(() => ({}));
        if (!active) return;
        if (res.ok && data?.success && Array.isArray(data.entities)) {
          const list = data.entities as InvoiceBillingEntity[];
          setBillingEntities(list);
          if (list.length > 0) {
            const savedCode =
              typeof window !== "undefined"
                ? (window.localStorage.getItem(ACTIVE_ENTITY_STORAGE_KEY) || "").toUpperCase()
                : "";
            const preferred =
              (entityParam && list.find((e) => e.code.toUpperCase() === entityParam)) ||
              (savedCode && list.find((e) => e.code.toUpperCase() === savedCode)) ||
              list.find((e) => e.isDefault) ||
              list[0];
            if (preferred) setActiveEntityCode(preferred.code);
          }
        }
      } catch {
        // Fallback silently to default single-entity mode
      } finally {
        if (active) setLoadingEntities(false);
      }
    };
    void loadEntities();
    return () => {
      active = false;
    };
  }, [entityParam]);

  const activeBillingEntity = React.useMemo(() => {
    if (billingEntities.length === 0) return null;
    return (
      billingEntities.find((e) => e.code === activeEntityCode) ||
      billingEntities.find((e) => e.isDefault) ||
      billingEntities[0]
    );
  }, [billingEntities, activeEntityCode]);

  const handleSelectEntity = React.useCallback(
    (code: string) => {
      setActiveEntityCode(code);
      setShowAllEntities(false);
      if (typeof window !== "undefined") {
        window.localStorage.setItem(ACTIVE_ENTITY_STORAGE_KEY, code);
      }
      const nextParams = new URLSearchParams(searchParams.toString());
      nextParams.set("entity", code);
      router.replace(`/billing?${nextParams.toString()}`, { scroll: false });
    },
    [router, searchParams]
  );

  const loadDbInvoices = React.useCallback(async () => {
    setLoadingInvoices(true);
    try {
      const branchQs =
        activeBranchId && activeBranchId !== "all"
          ? `&branchId=${encodeURIComponent(activeBranchId)}`
          : "";
      const entityQs =
        !showAllEntities && activeBillingEntity?.id
          ? `&billingEntityId=${encodeURIComponent(activeBillingEntity.id)}`
          : "";
      const res = await fetch(`/api/crm/invoices?limit=150${branchQs}${entityQs}`);
      const data = await res.json();
      if (res.ok && data?.success && Array.isArray(data.invoices)) {
        setInvoicesList(
          data.invoices.map((inv: Record<string, unknown>) => ({
            id: String(inv.id),
            invoiceNumber: String(inv.invoiceNumber || ""),
            organizationId: String(inv.organizationId || ""),
            branchId: String(inv.branchId || ""),
            billingEntityId: inv.billingEntityId ? String(inv.billingEntityId) : null,
            billingEntityName: inv.billingEntityName ? String(inv.billingEntityName) : null,
            billingEntityCode: inv.billingEntityCode ? String(inv.billingEntityCode) : null,
            patientId: String(inv.patientId || ""),
            patientName: String(inv.patientName || "Unknown Patient"),
            patientPhone: String(inv.patientPhone || ""),
            invoiceType: (String(inv.invoiceType || "opd") as Invoice["invoiceType"]),
            items: Array.isArray(inv.items)
              ? (inv.items as Invoice["items"])
              : Array.isArray(inv.itemsJson)
              ? (inv.itemsJson as Invoice["items"])
              : [],
            subtotal: Number(inv.subtotal) || 0,
            taxTotal: Number(inv.taxTotal) || 0,
            discountTotal: Number(inv.discountTotal) || 0,
            grandTotal: Number(inv.grandTotal) || 0,
            amountPaid: Number(inv.amountPaid) || 0,
            balanceDue: Number(inv.balanceDue) || 0,
            paymentStatus:
              inv.paymentStatus === "paid" ||
              String(inv.status || "").toUpperCase() === "PAID"
                ? "paid"
                : inv.paymentStatus === "partially_paid" ||
                  (Number(inv.amountPaid) > 0 && Number(inv.balanceDue) > 0)
                ? "partially_paid"
                : "pending",
            paymentMode: (String(inv.paymentMode || "cash") as PaymentMode),
            createdAt: String(inv.createdAt || new Date().toISOString()),
          }))
        );
      }
    } catch {
      // ignore
    } finally {
      setLoadingInvoices(false);
    }
  }, [activeBranchId, activeBillingEntity, showAllEntities]);

  React.useEffect(() => {
    if (loadingEntities) return;
    void Promise.resolve().then(() => loadDbInvoices());
  }, [loadingEntities, loadDbInvoices]);

  // Payment Update Modal State
  const [paymentModalInv, setPaymentModalInv] = React.useState<Invoice | null>(null);
  const [payAmount, setPayAmount] = React.useState<string>("");
  const [payDate, setPayDate] = React.useState<string>(getLocalTodayIso());
  const [payMode, setPayMode] = React.useState<"upi" | "cash" | "card" | "netbanking" | "insurance">("upi");
  const [payRef, setPayRef] = React.useState<string>("");
  const [savingPayment, setSavingPayment] = React.useState(false);
  const [payError, setPayError] = React.useState<string | null>(null);

  const openPaymentModal = (inv: Invoice) => {
    const due = Math.max(0, Number(inv.balanceDue || inv.grandTotal - inv.amountPaid));
    setPaymentModalInv(inv);
    setPayAmount(due > 0 ? String(due) : "");
    setPayDate(getLocalTodayIso());
    setPayMode((inv.paymentMode as typeof payMode) || "upi");
    setPayRef("");
    setPayError(null);
  };

  const handleSavePayment = async () => {
    if (!paymentModalInv) return;
    const due = Math.max(0, Number(paymentModalInv.balanceDue || paymentModalInv.grandTotal - paymentModalInv.amountPaid));
    const parsedAmt = parseFloat(payAmount);
    if (!parsedAmt || parsedAmt <= 0) {
      setPayError("Enter an amount greater than ₹0.");
      return;
    }

    setSavingPayment(true);
    setPayError(null);
    try {
      // Ensure issued before recording payment
      await fetch(`/api/crm/invoices/${paymentModalInv.id}/issue`, { method: "POST" }).catch(() => null);

      const res = await fetch(`/api/crm/invoices/${paymentModalInv.id}/payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: parsedAmt,
          paymentMode: payMode,
          transactionReference: payRef.trim() || null,
          paymentDate: payDate || null,
          isAdvance: parsedAmt < due,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update payment");
      }
      setPaymentModalInv(null);
      await loadDbInvoices();
    } catch (err) {
      setPayError(err instanceof Error ? err.message : "Failed to save payment");
    } finally {
      setSavingPayment(false);
    }
  };

  // WhatsApp Send Modal State
  const [waModalInv, setWaModalInv] = React.useState<Invoice | null>(null);
  const [waTemplate, setWaTemplate] = React.useState<
    "bill_receipt_v1" | "prescription_ready_v1" | "appointment_confirmation_v1"
  >("bill_receipt_v1");
  const [waPhone, setWaPhone] = React.useState<string>("");
  const [waSending, setWaSending] = React.useState(false);
  const [waFeedback, setWaFeedback] = React.useState<{ type: "ok" | "err"; text: string } | null>(null);

  useEvaPageBridge("billing-page", {
    pageLabel: "Billing & Invoicing",
    activeBranchId: activeBranchId ?? null,
    moduleState: {
      activeTab,
      statusFilter,
      search,
    },
    onBillingControl: async (payload) => {
      if (payload.activeTab) setActiveTab(payload.activeTab);
      if (payload.statusFilter) setStatusFilter(payload.statusFilter);
      if (payload.search !== undefined) setSearch(payload.search);
      if (payload.prefillInvoice) {
        setActiveTab("create");
        if (payload.prefillInvoice.patientQuery?.trim()) {
          try {
            const res = await fetch(
              `/api/crm/patients?query=${encodeURIComponent(payload.prefillInvoice.patientQuery.trim())}&limit=5&compact=true`
            );
            const data = await res.json().catch(() => ({}));
            if (data?.success && Array.isArray(data.patients) && data.patients.length > 0) {
              const p = data.patients[0] as {
                id: string;
                fullName: string;
                phone?: string;
                uhid?: string;
                age?: number;
                gender?: string;
                address?: string;
              };
              setPrefillPatient({
                patientId: p.id,
                patientName: p.fullName,
                patientPhone: p.phone || "",
                uhid: p.uhid || "",
                patientAge: p.age,
                patientGender: p.gender,
                patientAddress: p.address,
              });
            }
          } catch {
            // proceed with create tab open
          }
        }
      }
      return true;
    },
  });

  const openWaModal = (inv: Invoice) => {
    setWaModalInv(inv);
    setWaPhone(inv.patientPhone || "");
    setWaTemplate("bill_receipt_v1");
    setWaFeedback(null);
  };

  const handleSendWhatsApp = async () => {
    if (!waModalInv) return;
    if (!waPhone.trim() || waPhone.replace(/\D/g, "").length < 10) {
      setWaFeedback({ type: "err", text: "Valid 10-digit patient mobile number is required." });
      return;
    }

    setWaSending(true);
    setWaFeedback(null);
    try {
      const res = await fetch("/api/crm/whatsapp/outbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send_patient_document",
          patientId: waModalInv.patientId,
          recipientPhone: waPhone.trim(),
          documentType:
            waTemplate === "bill_receipt_v1"
              ? "invoice"
              : waTemplate === "prescription_ready_v1"
              ? "prescription"
              : "appointment",
          documentId: waTemplate === "bill_receipt_v1" ? waModalInv.id : null,
          branchId: activeBranchId || waModalInv.branchId || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to queue WhatsApp message");
      }
      setWaFeedback({
        type: "ok",
        text: `Queued ${waTemplate === "bill_receipt_v1" ? "Invoice/Receipt" : waTemplate === "prescription_ready_v1" ? "Prescription" : "Medical Summary"} for ${waModalInv.patientName} on WhatsApp.`,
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

  const branchFilteredInvoices = React.useMemo(() => {
    if (!activeBranchId) return invoicesList;
    return invoicesList.filter((inv) => !inv.branchId || inv.branchId === activeBranchId);
  }, [invoicesList, activeBranchId]);

  const filteredInvoices = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return branchFilteredInvoices.filter((inv) => {
      if (statusFilter !== "all" && inv.paymentStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.patientName.toLowerCase().includes(q) ||
        (inv.patientPhone || "").toLowerCase().includes(q) ||
        inv.paymentMode.toLowerCase().includes(q)
      );
    });
  }, [branchFilteredInvoices, search, statusFilter]);

  const ledgerInvoices = React.useMemo(() => {
    if (!ledgerDateFilter) return branchFilteredInvoices;
    return branchFilteredInvoices.filter(
      (inv) => inv.createdAt.slice(0, 10) === ledgerDateFilter
    );
  }, [branchFilteredInvoices, ledgerDateFilter]);

  return (
    <div className="space-y-4">
      {/* Single-Row Concise Billing Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-3">
        {/* Left: Title + Prominent Billing Entity Dropdown */}
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="h-8 w-8 rounded-lg bg-blue-50 border border-blue-200/80 text-[#2563EB] flex items-center justify-center shrink-0">
              <Receipt className="h-4 w-4" />
            </div>
            <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight leading-none whitespace-nowrap">
              Billing &amp; Invoicing
            </h1>
          </div>

          {!loadingEntities && billingEntities.length >= 2 && activeBillingEntity && (
            <>
              <span className="hidden sm:inline-block h-5 w-px bg-slate-200" aria-hidden="true" />
              <div ref={entityMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setEntityMenuOpen((o) => !o)}
                  aria-haspopup="listbox"
                  aria-expanded={entityMenuOpen}
                  aria-label="Select billing entity"
                  className="flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-bold text-slate-900 shadow-2xs transition-all hover:border-[#2563EB]/60 hover:bg-blue-50/30 focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer"
                >
                  {activeBillingEntity.logoUrl ? (
                    <img
                      src={activeBillingEntity.logoUrl}
                      alt=""
                      className="h-5 w-5 rounded object-contain shrink-0 bg-white"
                    />
                  ) : (
                    <span
                      className={`h-5 w-5 rounded text-[10px] font-bold flex items-center justify-center shrink-0 ${
                        activeBillingEntity.isGstEnabled
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-blue-100 text-blue-700"
                      }`}
                    >
                      {activeBillingEntity.code.slice(0, 2)}
                    </span>
                  )}
                  <span className="whitespace-nowrap">{activeBillingEntity.name}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold leading-none border ${
                      activeBillingEntity.isGstEnabled
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : "bg-slate-100 text-slate-600 border-slate-200"
                    }`}
                  >
                    {activeBillingEntity.isGstEnabled ? "GST" : "Non-GST"}
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-slate-500 transition-transform duration-150 ${
                      entityMenuOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {entityMenuOpen && (
                  <div
                    role="listbox"
                    aria-label="Billing entities"
                    className="absolute left-0 top-10 z-50 w-60 overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
                  >
                    <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                      Switch Billing Entity
                    </div>
                    {billingEntities.map((entity) => {
                      const isSelected = activeBillingEntity.id === entity.id;
                      return (
                        <button
                          key={entity.id}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onClick={() => {
                            handleSelectEntity(entity.code);
                            setEntityMenuOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                            isSelected
                              ? "bg-blue-50 text-slate-900"
                              : "text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {entity.logoUrl ? (
                              <img
                                src={entity.logoUrl}
                                alt=""
                                className="h-5 w-5 rounded object-contain shrink-0 bg-white"
                              />
                            ) : (
                              <span
                                className={`h-5 w-5 rounded text-[10px] font-bold flex items-center justify-center shrink-0 ${
                                  entity.isGstEnabled
                                    ? "bg-emerald-100 text-emerald-700"
                                    : "bg-blue-100 text-blue-700"
                                }`}
                              >
                                {entity.code.slice(0, 2)}
                              </span>
                            )}
                            <div className="min-w-0">
                              <div className="truncate font-semibold leading-tight">
                                {entity.name}
                              </div>
                              <div className="text-[10px] font-medium text-slate-500">
                                {entity.isGstEnabled
                                  ? `GST · ${entity.invoicePrefix}-YYYY`
                                  : `Non-GST · ${entity.invoicePrefix}-YYYY`}
                              </div>
                            </div>
                          </div>
                          {isSelected && (
                            <Check className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Right: 3 Crisp Color-Coded Rectangular Section Buttons */}
        <div
          role="tablist"
          aria-label="Billing sections"
          className="flex flex-wrap items-center gap-2 shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "create"}
            onClick={() => setActiveTab("create")}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3.5 text-xs font-semibold transition-all duration-150 whitespace-nowrap cursor-pointer ${
              activeTab === "create"
                ? "border-[#2563EB] bg-[#2563EB] text-white shadow-sm"
                : "border-blue-200 bg-blue-50/70 text-blue-700 hover:bg-blue-100/80"
            }`}
          >
            <FilePlus2 className="h-3.5 w-3.5 shrink-0" />
            <span>New Invoice</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "history"}
            onClick={() => setActiveTab("history")}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3.5 text-xs font-semibold transition-all duration-150 whitespace-nowrap cursor-pointer ${
              activeTab === "history"
                ? "border-indigo-600 bg-indigo-600 text-white shadow-sm"
                : "border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100/80"
            }`}
          >
            <FileText className="h-3.5 w-3.5 shrink-0" />
            <span>Invoice Register</span>
            <span
              className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums ${
                activeTab === "history"
                  ? "bg-white/20 text-white"
                  : "bg-indigo-200/70 text-indigo-800"
              }`}
            >
              {branchFilteredInvoices.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "drawer"}
            onClick={() => setActiveTab("drawer")}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3.5 text-xs font-semibold transition-all duration-150 whitespace-nowrap cursor-pointer ${
              activeTab === "drawer"
                ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                : "border-emerald-200 bg-emerald-50/70 text-emerald-700 hover:bg-emerald-100/80"
            }`}
          >
            <Landmark className="h-3.5 w-3.5 shrink-0" />
            <span>Collections Ledger</span>
          </button>
        </div>
      </div>

      {/* TAB 1: NEW INVOICE */}
      {activeTab === "create" ? (
        <InvoiceBuilder
          patientId={prefillPatient?.patientId}
          patientName={prefillPatient?.patientName}
          patientPhone={prefillPatient?.patientPhone}
          uhid={prefillPatient?.uhid}
          patientAge={prefillPatient?.patientAge}
          patientGender={prefillPatient?.patientGender}
          patientAddress={prefillPatient?.patientAddress}
          appointmentId={prefillPatient?.appointmentId}
          doctorName={prefillPatient?.doctorName}
          initialConsultationFee={prefillPatient?.initialConsultationFee}
          selectedEntity={activeBillingEntity}
          onInvoiceCreated={() => {
            void loadDbInvoices();
          }}
        />
      ) : activeTab === "history" ? (
        /* TAB 2: INVOICE REGISTER */
        <div className="space-y-4">
          {(() => {
            const totalBilled = branchFilteredInvoices.reduce((s, i) => s + i.grandTotal, 0);
            const totalPaid = branchFilteredInvoices.reduce((s, i) => s + i.amountPaid, 0);
            const totalDue = branchFilteredInvoices.reduce((s, i) => s + i.balanceDue, 0);
            const pendingCount = branchFilteredInvoices.filter((i) => i.balanceDue > 0).length;
            return (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-2xs">
                  <p className="text-[11px] font-medium text-slate-500">Invoices</p>
                  <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                    {branchFilteredInvoices.length}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {pendingCount} with balance due
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-2xs">
                  <p className="text-[11px] font-medium text-slate-500">Total Billed</p>
                  <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                    {formatCurrencyINR(totalBilled)}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {showAllEntities
                      ? "All billing entities"
                      : activeBillingEntity?.name || "Active branch total"}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-2xs">
                  <p className="text-[11px] font-medium text-slate-500">Collected</p>
                  <p className="mt-1 text-xl font-bold text-emerald-700 tabular-nums">
                    {formatCurrencyINR(totalPaid)}
                  </p>
                  <p className="text-[11px] text-slate-400">All payment modes</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-2xs">
                  <p className="text-[11px] font-medium text-slate-500">Outstanding</p>
                  <p className="mt-1 text-xl font-bold text-amber-700 tabular-nums">
                    {formatCurrencyINR(totalDue)}
                  </p>
                  <p className="text-[11px] text-slate-400">Pending &amp; partial dues</p>
                </div>
              </div>
            );
          })()}

          <Card className="border-slate-200 shadow-2xs rounded-xl overflow-hidden">
            <CardHeader className="py-3 px-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 bg-slate-50/70">
              <div>
                <CardTitle className="text-sm font-semibold text-slate-900">
                  Invoice Register
                </CardTitle>
                <p className="text-xs text-slate-500">
                  View &amp; print tax invoices, record balance payments, or share on WhatsApp
                </p>
              </div>

              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                {billingEntities.length >= 2 && (
                  <button
                    type="button"
                    onClick={() => setShowAllEntities((prev) => !prev)}
                    aria-pressed={showAllEntities}
                    className={`rounded-lg border px-2.5 h-8 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      showAllEntities
                        ? "bg-slate-900 text-white border-slate-900"
                        : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    {showAllEntities ? "All Entities" : `${activeBillingEntity?.name || "Entity"} Only`}
                  </button>
                )}

                <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] font-semibold">
                  {(
                    [
                      { id: "all", label: "All" },
                      { id: "paid", label: "Paid" },
                      { id: "partially_paid", label: "Partial" },
                      { id: "pending", label: "Unpaid" },
                    ] as const
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setStatusFilter(s.id)}
                      className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
                        statusFilter === s.id
                          ? "bg-[#2563EB] text-white"
                          : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>

                <div className="relative w-56">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search invoice #, patient, phone..."
                    className="pl-8 h-8 rounded-lg text-xs bg-white"
                  />
                </div>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={loadDbInvoices}
                  disabled={loadingInvoices}
                  aria-label="Refresh invoice register"
                  className="h-8 w-8 p-0 rounded-lg bg-white"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingInvoices ? "animate-spin" : ""}`} />
                </Button>
              </div>
            </CardHeader>

            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-slate-50">
                    <TableHead>Invoice #</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Patient</TableHead>
                    <TableHead>Mode</TableHead>
                    <TableHead className="text-right">Total (₹)</TableHead>
                    <TableHead className="text-right">Paid (₹)</TableHead>
                    <TableHead className="text-right">Balance (₹)</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredInvoices.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={9} className="text-center py-10 text-slate-400 text-xs">
                        No invoices found matching your current filter.
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredInvoices.map((inv) => (
                      <TableRow key={inv.id} className="hover:bg-slate-50/70">
                        <TableCell className="font-mono font-semibold text-[#2563EB] text-xs">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => router.push(`/billing/invoices/${inv.id}`)}
                              className="hover:underline cursor-pointer"
                            >
                              {inv.invoiceNumber}
                            </button>
                            {showAllEntities && inv.billingEntityCode && (
                              <span
                                title={inv.billingEntityName || inv.billingEntityCode}
                                className={`inline-flex items-center rounded px-1 py-0.5 text-[9px] font-sans font-bold leading-none border ${
                                  inv.billingEntityCode === "RV"
                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                    : "bg-blue-50 text-blue-700 border-blue-200"
                                }`}
                              >
                                {inv.billingEntityCode}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
                          {formatClinicalDate(inv.createdAt)}
                        </TableCell>
                        <TableCell>
                          <button
                            type="button"
                            onClick={() => router.push(`/patients/${inv.patientId}`)}
                            className="text-left group cursor-pointer"
                          >
                            <div className="font-semibold text-slate-900 text-xs group-hover:text-blue-700 group-hover:underline">
                              {inv.patientName}
                            </div>
                            {inv.patientPhone && (
                              <div className="text-[11px] text-slate-500 tabular-nums">{inv.patientPhone}</div>
                            )}
                          </button>
                        </TableCell>
                        <TableCell className="text-[11px] font-medium text-slate-600 uppercase">
                          {inv.paymentMode}
                        </TableCell>
                        <TableCell className="text-right font-semibold text-slate-900 text-xs tabular-nums">
                          {formatCurrencyINR(inv.grandTotal)}
                        </TableCell>
                        <TableCell className="text-right text-emerald-700 font-semibold text-xs tabular-nums">
                          {formatCurrencyINR(inv.amountPaid)}
                        </TableCell>
                        <TableCell className="text-right text-amber-700 font-semibold text-xs tabular-nums">
                          {formatCurrencyINR(inv.balanceDue)}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              inv.paymentStatus === "paid"
                                ? "success"
                                : inv.paymentStatus === "partially_paid"
                                ? "warning"
                                : "outline"
                            }
                          >
                            {inv.paymentStatus === "partially_paid"
                              ? "Partially Paid"
                              : inv.paymentStatus === "paid"
                              ? "Paid"
                              : "Unpaid"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {inv.paymentStatus !== "paid" && inv.balanceDue > 0 && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openPaymentModal(inv)}
                                aria-label={`Record payment for ${inv.invoiceNumber}`}
                                className="h-7 rounded-lg px-2 text-[11px] gap-1 border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                                title="Record Payment"
                              >
                                <Wallet className="h-3 w-3" />
                                Pay
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => router.push(`/billing/invoices/${inv.id}`)}
                              aria-label={`View and print ${inv.invoiceNumber}`}
                              className="h-7 rounded-lg px-2 text-[11px] gap-1 border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
                              title="View & Print Invoice"
                            >
                              <Eye className="h-3 w-3" />
                              <Printer className="h-3 w-3" />
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openWaModal(inv)}
                              aria-label={`Send ${inv.invoiceNumber} via WhatsApp`}
                              className="h-7 w-7 rounded-lg p-0 border-emerald-200 text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                              title="Send via WhatsApp"
                            >
                              <MessageSquare className="h-3 w-3" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      ) : (
        /* TAB 3: LIVE COLLECTIONS LEDGER (100% REAL DB DATA) */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-2xs">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-700">
              <Calendar className="h-4 w-4 text-blue-600" />
              <span>Filter Collections by Date:</span>
              <input
                type="date"
                value={ledgerDateFilter}
                onChange={(e) => setLedgerDateFilter(e.target.value)}
                className="rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-800"
              />
              {ledgerDateFilter && (
                <button
                  type="button"
                  onClick={() => setLedgerDateFilter("")}
                  className="text-[11px] font-semibold text-blue-600 hover:underline"
                >
                  Show All Dates
                </button>
              )}
              {billingEntities.length >= 2 && (
                <button
                  type="button"
                  onClick={() => setShowAllEntities((prev) => !prev)}
                  aria-pressed={showAllEntities}
                  className={`ml-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    showAllEntities
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  {showAllEntities ? "All Entities" : `${activeBillingEntity?.name || "Entity"} Only`}
                </button>
              )}
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={loadDbInvoices}
              className="h-7 text-xs gap-1"
            >
              <RefreshCw className={`h-3 w-3 ${loadingInvoices ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>

          {(() => {
            const totalBilled = ledgerInvoices.reduce((sum, i) => sum + i.grandTotal, 0);
            const totalCollected = ledgerInvoices.reduce((sum, i) => sum + i.amountPaid, 0);
            const totalDue = ledgerInvoices.reduce((sum, i) => sum + i.balanceDue, 0);
            const cashCollected = ledgerInvoices
              .filter((i) => i.paymentMode === "cash")
              .reduce((sum, i) => sum + i.amountPaid, 0);
            const digitalCollected = ledgerInvoices
              .filter((i) => i.paymentMode !== "cash")
              .reduce((sum, i) => sum + i.amountPaid, 0);
            return (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card className="border-slate-200 shadow-2xs">
                  <CardContent className="p-4">
                    <span className="text-xs font-semibold text-slate-500">Total Billed</span>
                    <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                      {formatCurrencyINR(totalBilled)}
                    </div>
                    <span className="text-[10px] text-slate-400">{ledgerInvoices.length} invoices</span>
                  </CardContent>
                </Card>

                <Card className="border-slate-200 shadow-2xs">
                  <CardContent className="p-4">
                    <span className="text-xs font-semibold text-slate-500">Cash Collected</span>
                    <div className="text-2xl font-bold text-emerald-600 mt-1 tabular-nums">
                      {formatCurrencyINR(cashCollected)}
                    </div>
                    <span className="text-[11px] text-slate-400">Cash payments recorded</span>
                  </CardContent>
                </Card>

                <Card className="border-slate-200 shadow-2xs">
                  <CardContent className="p-4">
                    <span className="text-xs font-semibold text-slate-500">Digital (UPI / Card)</span>
                    <div className="text-2xl font-bold text-blue-600 mt-1 tabular-nums">
                      {formatCurrencyINR(digitalCollected)}
                    </div>
                    <span className="text-[10px] text-slate-400">Total Collected: {formatCurrencyINR(totalCollected)}</span>
                  </CardContent>
                </Card>

                <Card className="border-slate-200 shadow-2xs">
                  <CardContent className="p-4">
                    <span className="text-xs font-semibold text-slate-500">Outstanding Due</span>
                    <div className="text-2xl font-bold text-amber-600 mt-1 tabular-nums">
                      {formatCurrencyINR(totalDue)}
                    </div>
                    <span className="text-[10px] text-slate-400">Pending &amp; partial bills</span>
                  </CardContent>
                </Card>
              </div>
            );
          })()}

          {/* Patient Collections Table */}
          <Card className="border-slate-200 shadow-2xs">
            <CardHeader className="py-3 px-4 border-b border-slate-100">
              <CardTitle className="text-sm font-bold text-slate-900">
                Patient Payment &amp; Collections Ledger
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-slate-50/70">
                    <TableHead>Patient</TableHead>
                    <TableHead>Invoice #</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Mode</TableHead>
                    <TableHead className="text-right">Billed (₹)</TableHead>
                    <TableHead className="text-right">Collected (₹)</TableHead>
                    <TableHead className="text-right">Due (₹)</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ledgerInvoices.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={9} className="text-center py-8 text-xs text-slate-400">
                        No collections recorded for the selected filter.
                      </TableCell>
                    </TableRow>
                  ) : (
                    ledgerInvoices.map((inv) => (
                      <TableRow key={inv.id} className="hover:bg-slate-50/60">
                        <TableCell>
                          <div className="font-semibold text-slate-900 text-xs">{inv.patientName}</div>
                          {inv.patientPhone && (
                            <div className="text-[10px] text-slate-500 tabular-nums">{inv.patientPhone}</div>
                          )}
                        </TableCell>
                        <TableCell className="font-mono font-bold text-[#2563EB] text-xs">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => router.push(`/billing/invoices/${inv.id}`)}
                              className="hover:underline cursor-pointer"
                            >
                              {inv.invoiceNumber}
                            </button>
                            {showAllEntities && inv.billingEntityCode && (
                              <span
                                title={inv.billingEntityName || inv.billingEntityCode}
                                className={`inline-flex items-center rounded px-1 py-0.5 text-[9px] font-sans font-bold leading-none border ${
                                  inv.billingEntityCode === "RV"
                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                    : "bg-blue-50 text-blue-700 border-blue-200"
                                }`}
                              >
                                {inv.billingEntityCode}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-slate-500 tabular-nums">
                          {formatClinicalDate(inv.createdAt)}
                        </TableCell>
                        <TableCell className="text-xs uppercase font-medium text-slate-600">
                          {inv.paymentMode}
                        </TableCell>
                        <TableCell className="text-right text-xs font-semibold text-slate-900 tabular-nums">
                          {formatCurrencyINR(inv.grandTotal)}
                        </TableCell>
                        <TableCell className="text-right text-xs font-bold text-emerald-600 tabular-nums">
                          {formatCurrencyINR(inv.amountPaid)}
                        </TableCell>
                        <TableCell className="text-right text-xs font-semibold text-amber-700 tabular-nums">
                          {formatCurrencyINR(inv.balanceDue)}
                        </TableCell>
                        <TableCell>
                          <Badge variant={inv.paymentStatus === "paid" ? "success" : "warning"}>
                            {inv.paymentStatus === "partially_paid"
                              ? "Partially Paid"
                              : inv.paymentStatus === "paid"
                              ? "Paid"
                              : "Unpaid"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {inv.paymentStatus !== "paid" && inv.balanceDue > 0 && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openPaymentModal(inv)}
                                className="h-7 px-2 text-[11px] gap-1 border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                              >
                                <Wallet className="h-3 w-3" />
                                Pay
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => router.push(`/billing/invoices/${inv.id}`)}
                              className="h-7 px-2 text-[11px] gap-1 border-blue-200 text-blue-700 hover:bg-blue-50 cursor-pointer"
                              title="View & Print Invoice"
                            >
                              <Eye className="h-3 w-3" />
                              <Printer className="h-3 w-3" />
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openWaModal(inv)}
                              className="h-7 px-2 text-[11px] border-emerald-200 text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                              title="Send via WhatsApp"
                            >
                              <MessageSquare className="h-3 w-3" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Payment Update Popup (with Amount + Calendar Date Picker) */}
      <Dialog open={Boolean(paymentModalInv)} onOpenChange={(o) => !o && setPaymentModalInv(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Wallet className="h-4 w-4 text-emerald-600" />
              Update Payment — {paymentModalInv?.invoiceNumber}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Patient: <strong>{paymentModalInv?.patientName}</strong> · Balance Due:{" "}
              <strong className="text-amber-700">
                {formatCurrencyINR(paymentModalInv?.balanceDue || 0)}
              </strong>
            </DialogDescription>
          </DialogHeader>

          {paymentModalInv && (
            <div className="space-y-3 py-1 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-semibold text-slate-700">Amount Added (₹)</label>
                    <button
                      type="button"
                      onClick={() =>
                        setPayAmount(String(Math.max(0, paymentModalInv.balanceDue || 0)))
                      }
                      className="text-[10px] font-semibold text-blue-600 hover:underline"
                    >
                      Full Balance
                    </button>
                  </div>
                  <Input
                    type="number"
                    min={1}
                    max={paymentModalInv.balanceDue}
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="h-8 text-xs font-bold tabular-nums"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Payment Date
                  </label>
                  <Input
                    type="date"
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="h-8 text-xs tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Payment Mode</label>
                  <select
                    value={payMode}
                    onChange={(e) => setPayMode(e.target.value as typeof payMode)}
                    className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs"
                  >
                    <option value="upi">UPI</option>
                    <option value="cash">Cash</option>
                    <option value="card">Card</option>
                    <option value="netbanking">NetBanking</option>
                    <option value="insurance">Insurance</option>
                  </select>
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Reference / UTR
                  </label>
                  <Input
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="Optional ref #"
                    className="h-8 text-xs"
                  />
                </div>
              </div>

              {payError && (
                <div className="flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 p-2 text-rose-700 font-medium">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{payError}</span>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setPaymentModalInv(null)}
                  className="h-8 text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={savingPayment}
                  onClick={handleSavePayment}
                  className="h-8 bg-emerald-600 hover:bg-emerald-700 text-xs font-bold gap-1.5"
                >
                  {savingPayment ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  Save Payment
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Send via WhatsApp Modal */}
      <Dialog open={Boolean(waModalInv)} onOpenChange={(o) => !o && setWaModalInv(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <MessageSquare className="h-4 w-4 text-emerald-600" />
              Send via WhatsApp
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Send invoice, prescription, or medical summary to{" "}
              <strong>{waModalInv?.patientName}</strong>
            </DialogDescription>
          </DialogHeader>

          {waModalInv && (
            <div className="space-y-3 py-1 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Patient WhatsApp Number
                </label>
                <Input
                  value={waPhone}
                  onChange={(e) => setWaPhone(e.target.value)}
                  placeholder="10-digit mobile number"
                  className="h-8 text-xs tabular-nums"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1.5">
                  Select Document / Message to Send
                </label>
                <div className="space-y-1.5">
                  {(
                    [
                      {
                        id: "bill_receipt_v1",
                        title: `Invoice / Bill Receipt (${waModalInv.invoiceNumber})`,
                        desc: `Total ${formatCurrencyINR(waModalInv.grandTotal)} · Paid ${formatCurrencyINR(waModalInv.amountPaid)}`,
                      },
                      {
                        id: "prescription_ready_v1",
                        title: "Prescription & Clinical Instructions",
                        desc: "Send patient's digital Rx summary on WhatsApp",
                      },
                      {
                        id: "appointment_confirmation_v1",
                        title: "Visit & Medical Summary",
                        desc: "Send appointment & clinic care summary",
                      },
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
              </div>

              {waFeedback && (
                <div
                  className={`rounded-lg border p-2.5 font-medium ${
                    waFeedback.type === "ok"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-rose-200 bg-rose-50 text-rose-700"
                  }`}
                >
                  {waFeedback.text}
                </div>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => router.push(`/patients/${waModalInv.patientId}`)}
                  className="h-8 text-xs gap-1 text-blue-600"
                >
                  <User className="h-3.5 w-3.5" />
                  Patient Record
                </Button>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setWaModalInv(null)}
                    className="h-8 text-xs"
                  >
                    Close
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={waSending}
                    onClick={handleSendWhatsApp}
                    className="h-8 bg-emerald-600 hover:bg-emerald-700 text-xs font-bold gap-1.5"
                  >
                    {waSending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    Send on WhatsApp
                  </Button>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function BillingPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="space-y-2">
              <div className="crm-shimmer h-6 w-48 rounded-lg" />
              <div className="crm-shimmer h-3.5 w-72 rounded-md" />
            </div>
            <div className="crm-shimmer h-9 w-64 rounded-xl" />
          </div>
          <div className="crm-shimmer h-80 w-full rounded-xl" />
        </div>
      }
    >
      <BillingPageContent />
    </Suspense>
  );
}
