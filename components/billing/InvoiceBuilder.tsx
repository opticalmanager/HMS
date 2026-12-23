"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Plus,
  Trash2,
  Printer,
  CheckCircle,
  QrCode,
  Search,
  UserCheck,
  Loader2,
  CornerDownLeft,
  MapPin,
  Wallet,
  AlertCircle,
  ChevronDown,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { formatCurrencyINR } from "@/utils/formatting";
import { clinicalStore, useClinicalStore } from "@/services/clinical-store";
import { useActiveBranch } from "@/hooks/useActiveBranch";
import {
  INDIAN_STATES,
  computeLineItemGst,
  extractStateCode,
  round2,
  type GstMode,
} from "@/lib/indian-states";
import { UniversalPrintModal } from "@/components/print/UniversalPrintModal";
import type { InvoiceItem, Invoice, PaymentMode, Patient } from "@/types/hms";
import { StaffMentionInput, type StaffMentionOption } from "@/components/notifications/StaffMentionInput";
import { dispatchStaffMentions } from "@/lib/notifications/dispatch-client";
import { toast } from "sonner";

interface BillingPreferences {
  placeOfSupply: string;
  gstMode: GstMode;
  paymentOption: "full" | "partial" | "unpaid";
  paymentMode: PaymentMode;
}

const PREFS_STORAGE_KEY = "hms_billing_preferences_v1";

function loadBillingPreferences(defaultStateCode?: string): BillingPreferences {
  const defaultState =
    INDIAN_STATES.find((s) => s.code === (defaultStateCode || "09")) || INDIAN_STATES[0];
  const fallback: BillingPreferences = {
    placeOfSupply: `${defaultState.code} - ${defaultState.name}`,
    gstMode: "exclude",
    paymentOption: "full",
    paymentMode: "upi",
  };
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<BillingPreferences>;
    return {
      placeOfSupply: parsed.placeOfSupply || fallback.placeOfSupply,
      gstMode:
        parsed.gstMode === "include" || parsed.gstMode === "exempt" || parsed.gstMode === "exclude"
          ? parsed.gstMode
          : fallback.gstMode,
      paymentOption:
        parsed.paymentOption === "partial" ||
        parsed.paymentOption === "unpaid" ||
        parsed.paymentOption === "full"
          ? parsed.paymentOption
          : fallback.paymentOption,
      paymentMode: parsed.paymentMode || fallback.paymentMode,
    };
  } catch {
    return fallback;
  }
}

interface BuilderLineItem extends InvoiceItem {
  discount: number;
}

export interface InvoiceBillingEntity {
  id: string;
  name: string;
  legalName?: string | null;
  code: string;
  invoicePrefix: string;
  logoUrl?: string | null;
  isGstEnabled: boolean;
  defaultGstMode: "exempt" | "exclude" | "include";
  gstin?: string | null;
  stateCode: string;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  pincode?: string | null;
  phone?: string | null;
  email?: string | null;
  bannerTitle?: string | null;
  isDefault?: boolean;
}

interface InvoiceBuilderProps {
  patientId?: string;
  patientName?: string;
  patientPhone?: string;
  uhid?: string;
  patientAge?: number | string;
  patientGender?: string;
  patientAddress?: string;
  appointmentId?: string;
  doctorName?: string;
  initialConsultationFee?: number;
  selectedEntity?: InvoiceBillingEntity | null;
  onInvoiceCreated?: (invoice: Invoice) => void;
}

export function InvoiceBuilder({
  patientId = "",
  patientName = "",
  patientPhone = "",
  uhid = "",
  patientAge = "",
  patientGender = "",
  patientAddress = "",
  appointmentId = "",
  doctorName = "",
  initialConsultationFee,
  selectedEntity = null,
  onInvoiceCreated,
}: InvoiceBuilderProps) {
  const router = useRouter();
  const store = useClinicalStore();
  const { activeBranchId } = useActiveBranch();

  const [currentPatientId, setCurrentPatientId] = React.useState(patientId);
  const [currentPatientName, setCurrentPatientName] = React.useState(patientName);
  const [currentPatientPhone, setCurrentPatientPhone] = React.useState(patientPhone);
  const [currentUhid, setCurrentUhid] = React.useState(uhid);
  const [currentAge, setCurrentAge] = React.useState<number | string>(patientAge);
  const [currentGender, setCurrentGender] = React.useState(patientGender);
  const [currentAddress, setCurrentAddress] = React.useState(patientAddress);
  const [patientSearch, setPatientSearch] = React.useState("");
  const [showPatientSearch, setShowPatientSearch] = React.useState(!patientName);
  const [dbPatientResults, setDbPatientResults] = React.useState<Patient[]>([]);
  const [searchingPatients, setSearchingPatients] = React.useState(false);
  const [highlightedIdx, setHighlightedIdx] = React.useState(0);
  const [searchFocused, setSearchFocused] = React.useState(false);
  const [templatePrintOpen, setTemplatePrintOpen] = React.useState(false);

  // Remembered Preferences (Place of Supply, GST Mode, Payment Option & Mode)
  const [prefsLoaded, setPrefsLoaded] = React.useState(false);
  const [placeOfSupply, setPlaceOfSupply] = React.useState("09 - Uttar Pradesh");
  const [stateDropdownOpen, setStateDropdownOpen] = React.useState(false);
  const [gstMode, setGstMode] = React.useState<GstMode>("exclude");
  const [gstOverrideUnlocked, setGstOverrideUnlocked] = React.useState(false);
  const [paymentOption, setPaymentOption] = React.useState<"full" | "partial" | "unpaid">("full");
  const [partialPaidInput, setPartialPaidInput] = React.useState<string>("");
  const [paymentMode, setPaymentMode] = React.useState<PaymentMode>("upi");
  const [transactionRef, setTransactionRef] = React.useState<string>("");
  const [mentionedStaff, setMentionedStaff] = React.useState<StaffMentionOption[]>([]);

  React.useEffect(() => {
    const prefs = loadBillingPreferences(store.settings.stateCode);
    if (!selectedEntity) {
      setPlaceOfSupply(prefs.placeOfSupply);
      setGstMode(prefs.gstMode);
    }
    setPaymentOption(prefs.paymentOption);
    setPaymentMode(prefs.paymentMode);
    setPrefsLoaded(true);
  }, [store.settings.stateCode, selectedEntity]);

  // Sync GST defaults & state whenever the selected billing entity changes
  React.useEffect(() => {
    if (!selectedEntity) return;
    setGstOverrideUnlocked(false);
    setGstMode(selectedEntity.isGstEnabled ? selectedEntity.defaultGstMode : "exempt");
    const st = INDIAN_STATES.find((s) => s.code === selectedEntity.stateCode);
    if (st) {
      setPlaceOfSupply(`${st.code} - ${st.name}`);
    }
  }, [selectedEntity]);

  const isGstLockedExempt = Boolean(
    selectedEntity && !selectedEntity.isGstEnabled && !gstOverrideUnlocked
  );

  const savePreferences = React.useCallback(
    (next: Partial<BillingPreferences>) => {
      if (typeof window === "undefined") return;
      const existing = loadBillingPreferences(store.settings.stateCode);
      const merged: BillingPreferences = {
        placeOfSupply: selectedEntity ? existing.placeOfSupply : (next.placeOfSupply ?? placeOfSupply),
        gstMode: selectedEntity ? existing.gstMode : (next.gstMode ?? gstMode),
        paymentOption: next.paymentOption ?? paymentOption,
        paymentMode: next.paymentMode ?? paymentMode,
      };
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(merged));
    },
    [selectedEntity, store.settings.stateCode, placeOfSupply, gstMode, paymentOption, paymentMode]
  );

  // Filtered Indian states for searchable Place of Supply dropdown
  const filteredStates = React.useMemo(() => {
    const q = placeOfSupply.trim().toLowerCase();
    if (!q) return INDIAN_STATES;
    return INDIAN_STATES.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.code.includes(q) ||
        `${s.code} - ${s.name}`.toLowerCase().includes(q)
    );
  }, [placeOfSupply]);

  // Fetch matching registered patients from PostgreSQL
  React.useEffect(() => {
    if (!showPatientSearch) return;
    const q = patientSearch.trim();
    if (!q && !searchFocused) return;

    let active = true;
    const timer = window.setTimeout(() => {
      setSearchingPatients(true);
      const url = q ? `/api/crm/patients?query=${encodeURIComponent(q)}` : "/api/crm/patients";
      fetch(url)
        .then((res) => res.json())
        .then((data) => {
          if (!active) return;
          if (data.success && Array.isArray(data.patients)) {
            setDbPatientResults(data.patients);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (active) setSearchingPatients(false);
        });
    }, q ? 150 : 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [patientSearch, showPatientSearch, searchFocused]);

  const patientSuggestions = React.useMemo(() => {
    const q = patientSearch.trim().toLowerCase();
    const combined: Patient[] = [];
    const seenIds = new Set<string>();
    const seenKeys = new Set<string>();

    const pushIfNew = (p: Patient) => {
      const dedupeKey = `${(p.uhid || "").toLowerCase()}|${(p.phone || "").replace(/\D/g, "").slice(-10)}`;
      if (seenIds.has(p.id) || (dedupeKey !== "|" && seenKeys.has(dedupeKey))) return;
      seenIds.add(p.id);
      if (dedupeKey !== "|") seenKeys.add(dedupeKey);
      combined.push(p);
    };

    for (const p of dbPatientResults) pushIfNew(p);

    if (!q) {
      return searchFocused ? combined.slice(0, 8) : [];
    }

    return combined
      .filter(
        (p) =>
          p.fullName?.toLowerCase().includes(q) ||
          p.phone?.toLowerCase().includes(q) ||
          p.uhid?.toLowerCase().includes(q)
      )
      .slice(0, 10);
  }, [patientSearch, dbPatientResults, searchFocused]);

  React.useEffect(() => {
    setHighlightedIdx(0);
  }, [patientSuggestions.length, patientSearch]);

  const handleSelectPatient = (p: Patient) => {
    setCurrentPatientId(p.id);
    setCurrentPatientName(p.fullName);
    setCurrentPatientPhone(p.phone || "");
    setCurrentUhid(p.uhid || "");
    setCurrentAge(p.age ?? "");
    setCurrentGender(p.gender || "");
    setCurrentAddress(p.address || "");
    setPatientSearch("");
    setShowPatientSearch(false);
    setSearchFocused(false);
  };

  React.useEffect(() => {
    if (patientId) {
      setCurrentPatientId(patientId);
      setCurrentPatientName(patientName);
      setCurrentPatientPhone(patientPhone);
      setCurrentUhid(uhid);
      setCurrentAge(patientAge);
      setCurrentGender(patientGender);
      setCurrentAddress(patientAddress);
      setShowPatientSearch(false);
    }
  }, [patientId, patientName, patientPhone, uhid, patientAge, patientGender, patientAddress]);

  const [items, setItems] = React.useState<BuilderLineItem[]>([
    {
      id: "init-1",
      description: doctorName ? `OPD Consultation — ${doctorName}` : "OPD Consultation Fee",
      category: "consultation",
      quantity: 1,
      unitPrice: initialConsultationFee || 500,
      gstRate: 0,
      discount: 0,
      amount: initialConsultationFee || 500,
    },
  ]);

  React.useEffect(() => {
    if (!patientId || !initialConsultationFee) return;
    setItems((prev) => {
      if (prev.length === 1 && prev[0].id === "init-1") {
        return [
          {
            id: `consult-${patientId}`,
            description: doctorName
              ? `OPD Consultation — ${doctorName}`
              : "OPD Consultation Fee",
            category: "consultation",
            quantity: 1,
            unitPrice: initialConsultationFee,
            gstRate: 0,
            discount: 0,
            amount: initialConsultationFee,
          },
        ];
      }
      return prev;
    });
  }, [patientId, doctorName, initialConsultationFee]);

  const [newItem, setNewItem] = React.useState<{
    description: string;
    category: InvoiceItem["category"];
    quantity: number;
    unitPrice: number;
    gstRate: number;
    discount: number;
  }>({
    description: "",
    category: "consultation",
    quantity: 1,
    unitPrice: 0,
    gstRate: 0,
    discount: 0,
  });
  const [newQtyInput, setNewQtyInput] = React.useState<string | null>(null);
  const [rowQtyInputs, setRowQtyInputs] = React.useState<Record<string, string>>({});
  const [lineEntryError, setLineEntryError] = React.useState<string | null>(null);

  const entryDescRef = React.useRef<HTMLInputElement>(null);
  const entryQtyRef = React.useRef<HTMLInputElement>(null);
  const entryRateRef = React.useRef<HTMLInputElement>(null);
  const entryDiscRef = React.useRef<HTMLInputElement>(null);
  const entryGstRef = React.useRef<HTMLInputElement>(null);

  const handleSelectServiceFromCatalog = (serviceId: string) => {
    const srv = store.settings.serviceCatalog.find((s) => s.id === serviceId);
    if (srv) {
      const cat = (srv.category === "bed" ? "room_rent" : srv.category) as InvoiceItem["category"];
      setNewItem({
        description: srv.name,
        category: cat,
        quantity: 1,
        unitPrice: srv.standardRate,
        gstRate: srv.gstRate,
        discount: 0,
      });
      setLineEntryError(null);
      window.setTimeout(() => entryQtyRef.current?.focus(), 0);
    }
  };

  // Real-time GST & Totals Engine
  const computedLines = React.useMemo(() => {
    return items.map((item) => {
      const calc = computeLineItemGst({
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        discount: item.discount,
        gstRate: item.gstRate,
        gstMode,
      });
      return {
        ...item,
        calc,
      };
    });
  }, [items, gstMode]);

  const totals = React.useMemo(() => {
    let grossSubtotal = 0;
    let discountTotal = 0;
    let taxableTotal = 0;
    let taxTotal = 0;
    let grandTotal = 0;

    for (const row of computedLines) {
      grossSubtotal += row.calc.grossAmount;
      discountTotal += row.calc.discount;
      taxableTotal += row.calc.taxableValue;
      taxTotal += row.calc.gstAmount;
      grandTotal += row.calc.lineTotal;
    }

    const posCode = extractStateCode(placeOfSupply);
    const clinicCode = selectedEntity?.stateCode || store.settings.stateCode || "09";
    const isInterState = Boolean(posCode && clinicCode && posCode !== clinicCode);

    return {
      grossSubtotal: round2(grossSubtotal),
      discountTotal: round2(discountTotal),
      taxableTotal: round2(taxableTotal),
      taxTotal: round2(taxTotal),
      grandTotal: round2(grandTotal),
      isInterState,
    };
  }, [computedLines, placeOfSupply, selectedEntity?.stateCode, store.settings.stateCode]);

  const paidNowAmount = React.useMemo(() => {
    if (paymentOption === "full") return totals.grandTotal;
    if (paymentOption === "unpaid") return 0;
    const parsed = parseFloat(partialPaidInput);
    if (isNaN(parsed) || parsed < 0) return 0;
    return Math.min(totals.grandTotal, round2(parsed));
  }, [paymentOption, partialPaidInput, totals.grandTotal]);

  const balanceDueAmount = Math.max(0, round2(totals.grandTotal - paidNowAmount));

  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [successToast, setSuccessToast] = React.useState("");
  const [createdInvoice, setCreatedInvoice] = React.useState<Invoice | null>(null);

  const addItem = () => {
    if (!newItem.description.trim()) {
      setLineEntryError("Enter an item or service description before adding.");
      entryDescRef.current?.focus();
      return;
    }
    if (newItem.unitPrice <= 0) {
      setLineEntryError("Enter a unit rate greater than ₹0.");
      entryRateRef.current?.focus();
      return;
    }
    setLineEntryError(null);
    const calc = computeLineItemGst({
      quantity: newItem.quantity,
      unitPrice: newItem.unitPrice,
      discount: newItem.discount,
      gstRate: gstMode === "exempt" ? 0 : newItem.gstRate,
      gstMode,
    });
    setItems((prev) => [
      ...prev,
      {
        id: `item-${Date.now()}-${prev.length}`,
        description: newItem.description.trim(),
        category: newItem.category,
        quantity: newItem.quantity,
        unitPrice: newItem.unitPrice,
        gstRate: gstMode === "exempt" ? 0 : newItem.gstRate,
        discount: newItem.discount,
        amount: calc.lineTotal,
      },
    ]);
    setNewItem({
      description: "",
      category: "procedure",
      quantity: 1,
      unitPrice: 0,
      gstRate: 0,
      discount: 0,
    });
    setNewQtyInput(null);
    window.setTimeout(() => entryDescRef.current?.focus(), 0);
  };

  const updateLineItem = (
    idx: number,
    patch: Partial<
      Pick<
        BuilderLineItem,
        "description" | "category" | "quantity" | "unitPrice" | "discount" | "gstRate"
      >
    >
  ) => {
    setItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const merged = { ...item, ...patch };
        const calc = computeLineItemGst({
          quantity: merged.quantity,
          unitPrice: merged.unitPrice,
          discount: merged.discount,
          gstRate: merged.gstRate,
          gstMode,
        });
        return { ...merged, amount: calc.lineTotal };
      })
    );
  };

  const removeItem = (idx: number) => {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleCreateInvoice = async () => {
    if (items.length === 0) return;
    setSubmitError(null);

    const isUuid =
      currentPatientId &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(currentPatientId);

    if (!isUuid) {
      setSubmitError("Please select a registered patient before generating an invoice.");
      setShowPatientSearch(true);
      return;
    }

    if (paymentOption === "partial" && paidNowAmount <= 0) {
      setSubmitError("Enter a partial payment amount greater than ₹0, or select Unpaid / Full Payment.");
      return;
    }

    savePreferences({});
    setIsSubmitting(true);

    try {
      // Single atomic fast-path request: Create + Issue + Record Payment
      const res = await fetch("/api/crm/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientId: currentPatientId,
          appointmentId: appointmentId || null,
          branchId: activeBranchId || null,
          billingEntityId: selectedEntity?.id || null,
          allowGstOverride: gstOverrideUnlocked,
          invoiceType: "opd",
          gstMode,
          placeOfSupply,
          items: computedLines.map((row) => ({
            description: row.description,
            category: row.category,
            quantity: row.quantity,
            unitPrice: row.unitPrice,
            gstRate: gstMode === "exempt" ? 0 : row.gstRate,
            discount: row.discount,
          })),
          notes: `Payment Option: ${paymentOption.toUpperCase()} · Mode: ${paymentMode.toUpperCase()}`,
          issueImmediately: true,
          payment:
            paidNowAmount > 0
              ? {
                  amount: paidNowAmount,
                  paymentMode,
                  transactionReference: transactionRef.trim() || null,
                  isAdvance: paymentOption === "partial",
                }
              : null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.invoice?.id) {
        throw new Error(data?.error || "Failed to generate invoice.");
      }

      const invoiceId: string = data.invoice.id;

      const localInvoice: Invoice = {
        id: invoiceId,
        invoiceNumber: data.invoice.invoiceNumber,
        organizationId: data.invoice.organizationId || "org-1",
        branchId: data.invoice.branchId || activeBranchId || "br-1",
        patientId: currentPatientId,
        patientName: currentPatientName || "Patient",
        patientPhone: currentPatientPhone || "",
        invoiceType: "opd",
        items: computedLines.map((row) => ({
          id: row.id,
          description: row.description,
          category: row.category,
          quantity: row.quantity,
          unitPrice: row.unitPrice,
          gstRate: row.calc.gstRate,
          amount: row.calc.lineTotal,
        })),
        subtotal: totals.taxableTotal,
        taxTotal: totals.taxTotal,
        discountTotal: totals.discountTotal,
        grandTotal: totals.grandTotal,
        amountPaid: paidNowAmount,
        balanceDue: balanceDueAmount,
        paymentStatus:
          paidNowAmount >= totals.grandTotal
            ? "paid"
            : paidNowAmount > 0
            ? "partially_paid"
            : "pending",
        paymentMode,
        transactionRef,
        createdAt: new Date().toISOString(),
      };

      clinicalStore.addInvoice(localInvoice);
      setCreatedInvoice(localInvoice);
      setSuccessToast(`Invoice ${localInvoice.invoiceNumber} generated successfully!`);
      onInvoiceCreated?.(localInvoice);

      if (mentionedStaff.length > 0) {
        const isUuidStr = (v?: string | null) =>
          Boolean(v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v));
        try {
          const { sentCount } = await dispatchStaffMentions({
            recipientUserIds: mentionedStaff.map((s) => s.userId),
            message:
              transactionRef.trim() ||
              `Invoice ${localInvoice.invoiceNumber} generated for ${currentPatientName || "Patient"}`,
            sourcePage: "Billing & Invoicing",
            sourcePath: isUuidStr(currentPatientId)
              ? `/billing?patientId=${currentPatientId}`
              : "/billing",
            patientId: isUuidStr(currentPatientId) ? currentPatientId : null,
            patientName: currentPatientName || null,
            patientUhid: currentUhid || null,
            patientPhone: currentPatientPhone || null,
            appointmentId: isUuidStr(appointmentId) ? appointmentId : null,
            branchId: activeBranchId || null,
            metadataJson: {
              doctorName: doctorName || null,
              department: "Billing",
              extraNote: `Invoice ${localInvoice.invoiceNumber}`,
            },
          });
          if (sentCount > 0) {
            toast.success(`Notified ${sentCount} staff member${sentCount > 1 ? "s" : ""}`);
            setMentionedStaff([]);
          }
        } catch {
          // Non-fatal
        }
      }

      // Navigate directly to the dedicated Invoice View & Clinic Printout page
      router.push(`/billing/invoices/${invoiceId}`);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to generate invoice.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const todayFormatted = React.useMemo(
    () =>
      new Date().toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }),
    []
  );

  const cellInputBase =
    "h-8 w-full rounded-md border border-transparent bg-transparent px-1.5 text-xs text-slate-900 transition-colors duration-150 hover:border-slate-200 hover:bg-white focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 disabled:cursor-not-allowed disabled:text-slate-400";

  const entryInputBase =
    "h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-900 placeholder:text-slate-400 transition-colors duration-150 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15 disabled:bg-slate-100 disabled:text-slate-400";

  return (
    <div className="space-y-4">
      {/* Row 1: Bill To (Patient) & Invoice / Tax Settings */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-2xs">
        <div className="grid grid-cols-1 divide-y divide-slate-200 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          {/* Bill To (Patient) */}
          <div className="p-4 lg:col-span-6 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-700">
                Bill To (Patient)
              </label>
              {currentPatientName && (
                <button
                  type="button"
                  onClick={() => setShowPatientSearch((v) => !v)}
                  className="text-xs font-medium text-blue-600 hover:text-blue-700 hover:underline cursor-pointer"
                >
                  {showPatientSearch ? "Cancel" : "Change patient"}
                </button>
              )}
            </div>

            {currentPatientName && !showPatientSearch ? (
              <div className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900 truncate">
                      {currentPatientName}
                    </span>
                    {currentUhid && (
                      <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-2 py-0.5 font-mono text-[10px] font-medium text-slate-600">
                        {currentUhid}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-500 tabular-nums">
                    {currentPatientPhone || "No phone recorded"}
                    {currentGender ? ` · ${currentGender.toUpperCase()}` : ""}
                    {currentAge ? ` · ${currentAge}Y` : ""}
                  </p>
                  {currentAddress && (
                    <p className="mt-0.5 truncate text-[11px] text-slate-400">
                      {currentAddress}
                    </p>
                  )}
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                  <UserCheck className="h-3 w-3" /> Selected
                </span>
              </div>
            ) : (
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <Input
                  value={patientSearch}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => window.setTimeout(() => setSearchFocused(false), 180)}
                  onChange={(e) => setPatientSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (patientSuggestions.length === 0) return;
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setHighlightedIdx((prev) => (prev + 1) % patientSuggestions.length);
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setHighlightedIdx((prev) =>
                        prev === 0 ? patientSuggestions.length - 1 : prev - 1
                      );
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      const picked = patientSuggestions[highlightedIdx];
                      if (picked) handleSelectPatient(picked);
                    }
                  }}
                  placeholder="Search patient by name, UHID, or mobile number..."
                  className="h-9 rounded-lg border-slate-200 pl-9 text-xs"
                />
                {searchingPatients && (
                  <Loader2 className="absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-blue-600" />
                )}

                {(searchFocused || patientSearch.trim().length > 0) &&
                  patientSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 top-10 z-40 max-h-60 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white shadow-lg">
                      {patientSuggestions.map((p, idx) => (
                        <button
                          key={p.id}
                          type="button"
                          onMouseDown={() => handleSelectPatient(p)}
                          className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs transition-colors hover:bg-blue-50 cursor-pointer ${
                            idx === highlightedIdx ? "bg-blue-50/70" : ""
                          }`}
                        >
                          <div>
                            <div className="font-semibold text-slate-900">{p.fullName}</div>
                            <div className="font-mono text-[10px] text-slate-500">
                              {p.uhid || "No UHID"} · {p.phone}
                            </div>
                          </div>
                          <CornerDownLeft className="h-3 w-3 text-slate-400" />
                        </button>
                      ))}
                    </div>
                  )}
              </div>
            )}
          </div>

          {/* Invoice & Tax Settings */}
          <div className="p-4 lg:col-span-6 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-slate-400" />
                Invoice &amp; Tax Configuration
              </span>
              <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                {gstMode === "exempt"
                  ? "Exempt (0%)"
                  : totals.isInterState
                  ? "IGST (Inter-state)"
                  : "CGST + SGST (Intra-state)"}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Invoice Date
                </label>
                <div className="flex h-9 items-center rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 tabular-nums">
                  {todayFormatted}
                </div>
              </div>

              {/* Typable State Dropdown */}
              <div className="relative">
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Place of Supply
                </label>
                <div className="relative">
                  <Input
                    value={placeOfSupply}
                    onFocus={() => setStateDropdownOpen(true)}
                    onBlur={() => window.setTimeout(() => setStateDropdownOpen(false), 180)}
                    onChange={(e) => {
                      setPlaceOfSupply(e.target.value);
                      setStateDropdownOpen(true);
                    }}
                    placeholder="Select state..."
                    className="h-9 rounded-lg border-slate-200 pr-7 text-xs"
                  />
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                </div>

                {stateDropdownOpen && (
                  <div className="absolute left-0 right-0 top-[62px] z-40 max-h-56 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white shadow-lg">
                    {filteredStates.length === 0 ? (
                      <div className="px-3 py-2 text-[11px] text-slate-500">
                        Custom state: <strong>{placeOfSupply}</strong>
                      </div>
                    ) : (
                      filteredStates.map((st) => {
                        const label = `${st.code} - ${st.name}`;
                        return (
                          <button
                            key={st.code}
                            type="button"
                            onMouseDown={() => {
                              setPlaceOfSupply(label);
                              setStateDropdownOpen(false);
                              savePreferences({ placeOfSupply: label });
                            }}
                            className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs hover:bg-blue-50 cursor-pointer"
                          >
                            <span className="font-medium text-slate-800">{st.name}</span>
                            <span className="font-mono text-[10px] text-slate-400">{st.code}</span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              {/* GST Include / Exclude / Exempt Dropdown */}
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="block text-xs font-medium text-slate-600">
                    GST Pricing Mode
                  </label>
                  {selectedEntity && !selectedEntity.isGstEnabled && (
                    <button
                      type="button"
                      onClick={() => {
                        if (isGstLockedExempt) {
                          setGstOverrideUnlocked(true);
                          setGstMode("exclude");
                        } else {
                          setGstOverrideUnlocked(false);
                          setGstMode("exempt");
                        }
                      }}
                      className="text-[10px] font-medium text-blue-600 hover:underline cursor-pointer"
                    >
                      {isGstLockedExempt ? "Override" : "Lock Exempt"}
                    </button>
                  )}
                </div>
                <select
                  value={isGstLockedExempt ? "exempt" : gstMode}
                  disabled={isGstLockedExempt}
                  onChange={(e) => {
                    const nextMode = e.target.value as GstMode;
                    setGstMode(nextMode);
                    savePreferences({ gstMode: nextMode });
                  }}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15 disabled:bg-slate-100 disabled:text-slate-500"
                >
                  <option value="exempt">Exempt (0% Non-GST)</option>
                  <option value="exclude">GST Exclusive</option>
                  <option value="include">GST Inclusive</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Row 2: Crisp Spreadsheet Line-Item Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <h2 className="text-xs font-semibold text-slate-800">
              Services &amp; Line Items
            </h2>
            <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 tabular-nums">
              {computedLines.length} {computedLines.length === 1 ? "item" : "items"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              onChange={(e) => {
                if (e.target.value) {
                  handleSelectServiceFromCatalog(e.target.value);
                  e.target.value = "";
                }
              }}
              defaultValue=""
              aria-label="Quick add from tariff catalog"
              className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
            >
              <option value="" disabled>
                + Pick from Tariff Catalog...
              </option>
              {store.settings.serviceCatalog.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} — {formatCurrencyINR(s.standardRate)}
                </option>
              ))}
            </select>
            <span className="hidden text-[11px] text-slate-400 sm:inline">
              Press <kbd className="rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[10px] text-slate-500">Enter</kbd> to step &amp; add
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                <th className="w-10 px-3 py-2.5 text-center">#</th>
                <th className="min-w-[230px] px-3 py-2.5 text-left">Item / Service</th>
                <th className="w-36 px-2.5 py-2.5 text-left">Category</th>
                <th className="w-20 px-2.5 py-2.5 text-right">Qty</th>
                <th className="w-28 px-2.5 py-2.5 text-right">Rate (₹)</th>
                <th className="w-24 px-2.5 py-2.5 text-right">Disc (₹)</th>
                <th className="w-20 px-2.5 py-2.5 text-right">GST %</th>
                <th className="w-24 px-3 py-2.5 text-right">Taxable</th>
                <th className="w-20 px-3 py-2.5 text-right">Tax (₹)</th>
                <th className="w-28 px-3 py-2.5 text-right">Line Total</th>
                <th className="w-12 px-2 py-2.5 text-center">
                  <span className="sr-only">Action</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {computedLines.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-8 text-center text-xs text-slate-400">
                    No line items yet. Use the row below or pick a service from the Tariff Catalog above.
                  </td>
                </tr>
              ) : (
                computedLines.map((row, idx) => {
                  const rowKey = row.id ?? String(idx);
                  return (
                    <tr
                      key={rowKey}
                      className="group transition-colors duration-150 hover:bg-slate-50/70"
                    >
                      <td className="px-3 py-1.5 text-center font-mono text-[11px] text-slate-400 tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          value={row.description}
                          onChange={(e) =>
                            updateLineItem(idx, { description: e.target.value })
                          }
                          aria-label={`Item ${idx + 1} description`}
                          className={`${cellInputBase} font-medium text-slate-900`}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <select
                          value={row.category}
                          onChange={(e) =>
                            updateLineItem(idx, {
                              category: e.target.value as InvoiceItem["category"],
                            })
                          }
                          aria-label={`Item ${idx + 1} category`}
                          className={`${cellInputBase} text-slate-600`}
                        >
                          <option value="consultation">Consultation</option>
                          <option value="procedure">Procedure</option>
                          <option value="lab_test">Diagnostics / Lab</option>
                          <option value="medicine">Optical / Pharmacy</option>
                          <option value="room_rent">Room / Bed</option>
                        </select>
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={
                            rowQtyInputs[rowKey] !== undefined
                              ? rowQtyInputs[rowKey]
                              : String(row.quantity)
                          }
                          onChange={(e) => {
                            const raw = e.target.value.replace(/[^\d]/g, "");
                            setRowQtyInputs((prev) => ({ ...prev, [rowKey]: raw }));
                            const parsed = parseInt(raw, 10);
                            if (Number.isFinite(parsed) && parsed >= 1) {
                              updateLineItem(idx, { quantity: parsed });
                            }
                          }}
                          onBlur={() => {
                            const raw = rowQtyInputs[rowKey];
                            const parsed = parseInt(raw ?? "", 10);
                            if (raw !== undefined && (!Number.isFinite(parsed) || parsed < 1)) {
                              updateLineItem(idx, { quantity: 1 });
                            }
                            setRowQtyInputs((prev) => {
                              const next = { ...prev };
                              delete next[rowKey];
                              return next;
                            });
                          }}
                          aria-label={`Item ${idx + 1} quantity`}
                          className={`${cellInputBase} text-right tabular-nums`}
                        />
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        <input
                          type="number"
                          min={0}
                          value={row.unitPrice}
                          onChange={(e) =>
                            updateLineItem(idx, {
                              unitPrice: Math.max(0, parseFloat(e.target.value) || 0),
                            })
                          }
                          aria-label={`Item ${idx + 1} unit rate`}
                          className={`${cellInputBase} text-right tabular-nums`}
                        />
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        <input
                          type="number"
                          min={0}
                          value={row.discount}
                          onChange={(e) =>
                            updateLineItem(idx, {
                              discount: Math.max(0, parseFloat(e.target.value) || 0),
                            })
                          }
                          aria-label={`Item ${idx + 1} discount`}
                          className={`${cellInputBase} text-right tabular-nums`}
                        />
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="0.5"
                          disabled={gstMode === "exempt"}
                          value={gstMode === "exempt" ? 0 : row.gstRate}
                          onChange={(e) =>
                            updateLineItem(idx, {
                              gstRate: Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)),
                            })
                          }
                          aria-label={`Item ${idx + 1} GST percent`}
                          className={`${cellInputBase} text-right tabular-nums`}
                        />
                      </td>
                      <td className="px-3 py-1.5 text-right text-slate-600 tabular-nums">
                        {formatCurrencyINR(row.calc.taxableValue)}
                      </td>
                      <td className="px-3 py-1.5 text-right text-slate-600 tabular-nums">
                        {formatCurrencyINR(row.calc.gstAmount)}
                      </td>
                      <td className="px-3 py-1.5 text-right font-semibold text-slate-900 tabular-nums">
                        {formatCurrencyINR(row.calc.lineTotal)}
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        <button
                          type="button"
                          onClick={() => removeItem(idx)}
                          aria-label={`Remove item ${idx + 1}`}
                          title="Remove row"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>

            {/* Integrated Spreadsheet Entry Row (aligned 1:1 with table columns) */}
            <tfoot>
              <tr className="border-t border-slate-200 bg-slate-50/80">
                <td className="px-3 py-2 text-center">
                  <Plus className="mx-auto h-3.5 w-3.5 text-blue-600" />
                </td>
                <td className="px-2 py-2">
                  <input
                    ref={entryDescRef}
                    type="text"
                    value={newItem.description}
                    onChange={(e) => {
                      setNewItem({ ...newItem, description: e.target.value });
                      if (lineEntryError) setLineEntryError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        entryQtyRef.current?.focus();
                      }
                    }}
                    placeholder="Add service, frame, lens, or test..."
                    aria-label="New item description"
                    className={entryInputBase}
                  />
                </td>
                <td className="px-2 py-2">
                  <select
                    value={newItem.category}
                    onChange={(e) =>
                      setNewItem({ ...newItem, category: e.target.value as InvoiceItem["category"] })
                    }
                    aria-label="New item category"
                    className={entryInputBase}
                  >
                    <option value="consultation">Consultation</option>
                    <option value="procedure">Procedure</option>
                    <option value="lab_test">Diagnostics / Lab</option>
                    <option value="medicine">Optical / Pharmacy</option>
                    <option value="room_rent">Room / Bed</option>
                  </select>
                </td>
                <td className="px-2 py-2">
                  <input
                    ref={entryQtyRef}
                    type="text"
                    inputMode="numeric"
                    value={newQtyInput !== null ? newQtyInput : String(newItem.quantity)}
                    onChange={(e) => {
                      const raw = e.target.value.replace(/[^\d]/g, "");
                      setNewQtyInput(raw);
                      const parsed = parseInt(raw, 10);
                      if (Number.isFinite(parsed) && parsed >= 1) {
                        setNewItem({ ...newItem, quantity: parsed });
                      }
                    }}
                    onBlur={() => {
                      const parsed = parseInt(newQtyInput ?? "", 10);
                      if (!Number.isFinite(parsed) || parsed < 1) {
                        setNewItem({ ...newItem, quantity: 1 });
                      }
                      setNewQtyInput(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        entryRateRef.current?.focus();
                      }
                    }}
                    aria-label="New item quantity"
                    className={`${entryInputBase} text-right tabular-nums`}
                  />
                </td>
                <td className="px-2 py-2">
                  <input
                    ref={entryRateRef}
                    type="number"
                    min={0}
                    value={newItem.unitPrice || ""}
                    onChange={(e) => {
                      setNewItem({ ...newItem, unitPrice: Math.max(0, parseFloat(e.target.value) || 0) });
                      if (lineEntryError) setLineEntryError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        entryDiscRef.current?.focus();
                      }
                    }}
                    placeholder="0.00"
                    aria-label="New item unit rate"
                    className={`${entryInputBase} text-right tabular-nums`}
                  />
                </td>
                <td className="px-2 py-2">
                  <input
                    ref={entryDiscRef}
                    type="number"
                    min={0}
                    value={newItem.discount || ""}
                    onChange={(e) =>
                      setNewItem({ ...newItem, discount: Math.max(0, parseFloat(e.target.value) || 0) })
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (gstMode === "exempt") {
                          addItem();
                        } else {
                          entryGstRef.current?.focus();
                        }
                      }
                    }}
                    placeholder="0"
                    aria-label="New item discount"
                    className={`${entryInputBase} text-right tabular-nums`}
                  />
                </td>
                <td className="px-2 py-2">
                  <input
                    ref={entryGstRef}
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    disabled={gstMode === "exempt"}
                    value={gstMode === "exempt" ? 0 : newItem.gstRate || ""}
                    onChange={(e) =>
                      setNewItem({
                        ...newItem,
                        gstRate: Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)),
                      })
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addItem();
                      }
                    }}
                    placeholder="0"
                    aria-label="New item GST percent"
                    className={`${entryInputBase} text-right tabular-nums`}
                  />
                </td>
                <td colSpan={3} className="px-3 py-2 text-right text-[11px] text-slate-500">
                  {lineEntryError ? (
                    <span className="font-medium text-rose-600">{lineEntryError}</span>
                  ) : (
                    <span>Add row to calculate tax</span>
                  )}
                </td>
                <td className="px-2 py-2 text-center">
                  <Button
                    type="button"
                    onClick={addItem}
                    size="sm"
                    className="h-8 rounded-lg bg-[#2563EB] px-2.5 text-xs font-semibold hover:bg-blue-700"
                  >
                    Add
                  </Button>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Row 3: Settlement & Accounting Summary */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Payment & Settlement */}
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs lg:col-span-7">
          <div className="space-y-2">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Wallet className="h-3.5 w-3.5 text-slate-400" />
              Payment Settlement
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: "full", label: "Full Payment" },
                  { id: "partial", label: "Partial Payment" },
                  { id: "unpaid", label: "Unpaid / Credit" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setPaymentOption(opt.id);
                    savePreferences({ paymentOption: opt.id });
                  }}
                  className={`h-9 rounded-lg border px-3 text-xs font-semibold transition-colors cursor-pointer ${
                    paymentOption === opt.id
                      ? "border-[#2563EB] bg-[#2563EB] text-white"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {paymentOption === "partial" && (
              <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2">
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-600">
                      Amount Paid Now (₹)
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setPartialPaidInput(String(round2(totals.grandTotal / 2)))
                      }
                      className="text-[11px] font-medium text-blue-600 hover:underline cursor-pointer"
                    >
                      50%
                    </button>
                  </div>
                  <Input
                    type="number"
                    min={0}
                    max={totals.grandTotal}
                    value={partialPaidInput}
                    onChange={(e) => setPartialPaidInput(e.target.value)}
                    placeholder={`Max ${formatCurrencyINR(totals.grandTotal)}`}
                    className="h-9 rounded-lg border-slate-200 text-xs font-semibold tabular-nums"
                  />
                </div>
                <div className="flex flex-col justify-center rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2">
                  <span className="text-[11px] font-medium text-amber-800">Balance Due</span>
                  <span className="text-sm font-bold text-amber-900 tabular-nums">
                    {formatCurrencyINR(balanceDueAmount)}
                  </span>
                </div>
              </div>
            )}
          </div>

          {paymentOption !== "unpaid" && (
            <div className="space-y-2 border-t border-slate-100 pt-3">
              <label className="block text-xs font-semibold text-slate-700">
                Payment Mode
              </label>
              <div className="flex flex-wrap gap-1.5">
                {(["upi", "cash", "card", "netbanking", "insurance"] as PaymentMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      setPaymentMode(mode);
                      savePreferences({ paymentMode: mode });
                    }}
                    className={`h-8 rounded-lg border px-3 text-[11px] font-semibold uppercase tracking-wide transition-colors cursor-pointer ${
                      paymentMode === mode
                        ? "border-[#2563EB] bg-blue-50 text-[#2563EB]"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {mode === "netbanking" ? "NetBanking" : mode}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1.5 border-t border-slate-100 pt-3">
            <label className="block text-xs font-medium text-slate-600">
              Payment Reference / Staff Note (optional)
            </label>
            <StaffMentionInput
              value={transactionRef}
              onChange={(val, mentions) => {
                setTransactionRef(val);
                setMentionedStaff(mentions);
              }}
              placeholder="UTR / Card Ref / @tag staff remarks..."
              onQuickNotify={async (mentions) => {
                const isUuidStr = (v?: string | null) =>
                  Boolean(
                    v &&
                      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
                  );
                const { sentCount } = await dispatchStaffMentions({
                  recipientUserIds: mentions.map((s) => s.userId),
                  message:
                    transactionRef.trim() ||
                    `Billing remark for ${currentPatientName || "Patient"}`,
                  sourcePage: "Billing & Invoicing",
                  sourcePath: isUuidStr(currentPatientId)
                    ? `/billing?patientId=${currentPatientId}`
                    : "/billing",
                  patientId: isUuidStr(currentPatientId) ? currentPatientId : null,
                  patientName: currentPatientName || null,
                  patientUhid: currentUhid || null,
                  patientPhone: currentPatientPhone || null,
                  appointmentId: isUuidStr(appointmentId) ? appointmentId : null,
                  branchId: activeBranchId || null,
                  metadataJson: {
                    doctorName: doctorName || null,
                    department: "Billing",
                  },
                });
                if (sentCount > 0) {
                  toast.success(`Notified ${sentCount} staff member${sentCount > 1 ? "s" : ""}`);
                  setMentionedStaff([]);
                }
              }}
              quickNotifyLabel="Notify"
            />
          </div>
        </div>

        {/* Right: Accounting Summary & Actions */}
        <div className="flex flex-col justify-between space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs lg:col-span-5">
          <div className="space-y-2 text-xs">
            <h2 className="text-xs font-semibold text-slate-800 pb-1 border-b border-slate-100">
              Invoice Summary
            </h2>

            <div className="flex justify-between text-slate-600">
              <span>Gross Subtotal</span>
              <span className="font-medium text-slate-900 tabular-nums">
                {formatCurrencyINR(totals.grossSubtotal)}
              </span>
            </div>

            {totals.discountTotal > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Item Discounts</span>
                <span className="font-medium tabular-nums">
                  - {formatCurrencyINR(totals.discountTotal)}
                </span>
              </div>
            )}

            <div className="flex justify-between text-slate-600">
              <span>
                Taxable Value ({gstMode === "include" ? "Inclusive" : gstMode === "exempt" ? "Exempt" : "Exclusive"})
              </span>
              <span className="font-medium text-slate-900 tabular-nums">
                {formatCurrencyINR(totals.taxableTotal)}
              </span>
            </div>

            {gstMode !== "exempt" &&
              (totals.isInterState ? (
                <div className="flex justify-between text-slate-600">
                  <span>IGST ({placeOfSupply})</span>
                  <span className="font-medium text-slate-900 tabular-nums">
                    {formatCurrencyINR(totals.taxTotal)}
                  </span>
                </div>
              ) : (
                <>
                  <div className="flex justify-between text-slate-600">
                    <span>CGST</span>
                    <span className="font-medium text-slate-900 tabular-nums">
                      {formatCurrencyINR(totals.taxTotal / 2)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>SGST</span>
                    <span className="font-medium text-slate-900 tabular-nums">
                      {formatCurrencyINR(totals.taxTotal / 2)}
                    </span>
                  </div>
                </>
              ))}

            <div className="flex items-baseline justify-between border-t border-slate-200 pt-2.5">
              <span className="text-sm font-semibold text-slate-900">Net Payable</span>
              <span className="text-xl font-bold text-slate-900 tabular-nums">
                {formatCurrencyINR(totals.grandTotal)}
              </span>
            </div>

            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs">
              <div>
                <span className="text-slate-500">Paid Now: </span>
                <span className="font-semibold text-emerald-700 tabular-nums">
                  {formatCurrencyINR(paidNowAmount)}
                </span>
              </div>
              <div>
                <span className="text-slate-500">Balance: </span>
                <span
                  className={`font-semibold tabular-nums ${
                    balanceDueAmount > 0 ? "text-amber-700" : "text-slate-700"
                  }`}
                >
                  {formatCurrencyINR(balanceDueAmount)}
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-2 pt-1">
            {submitError && (
              <div className="flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs font-medium text-rose-700">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            {successToast && (
              <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs font-semibold text-emerald-800">
                <CheckCircle className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>{successToast}</span>
              </div>
            )}

            <Button
              type="button"
              onClick={handleCreateInvoice}
              disabled={items.length === 0 || isSubmitting}
              className="h-10 w-full gap-2 rounded-lg bg-[#2563EB] text-xs font-semibold shadow-xs hover:bg-blue-700"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Generating Invoice...
                </>
              ) : (
                <>
                  <CheckCircle className="h-4 w-4" />
                  {paidNowAmount > 0 ? "Issue Invoice & Record Payment" : "Issue Invoice"}
                </>
              )}
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={() => setTemplatePrintOpen(true)}
              className="h-9 w-full gap-1.5 rounded-lg border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5" /> Preview Print Template
            </Button>
          </div>
        </div>
      </div>

      {/* Clinic Print Settings Preview Modal */}
      <UniversalPrintModal
        open={templatePrintOpen}
        onOpenChange={setTemplatePrintOpen}
        templateType="opd_billing"
        title={`Invoice Preview — ${currentPatientName || "Patient"}`}
        data={{
          patientName: currentPatientName || "Patient",
          uhid: currentUhid || "N/A",
          age: currentAge,
          gender: currentGender,
          phone: currentPatientPhone,
          address: currentAddress,
          doctorName: doctorName || "",
          billNo: createdInvoice?.invoiceNumber || "",
          invoiceNo: createdInvoice?.invoiceNumber || "",
          date: new Date().toLocaleDateString("en-IN"),
          billingEntity: selectedEntity
            ? {
                name: selectedEntity.name,
                legalName: selectedEntity.legalName,
                logoUrl: selectedEntity.logoUrl,
                gstin: selectedEntity.gstin,
                stateCode: selectedEntity.stateCode,
                address: [
                  selectedEntity.addressLine1,
                  selectedEntity.addressLine2,
                  selectedEntity.city,
                  selectedEntity.pincode,
                ]
                  .filter(Boolean)
                  .join(", "),
                phone: selectedEntity.phone,
                email: selectedEntity.email,
                bannerTitle: selectedEntity.bannerTitle,
                isGstEnabled:
                  (selectedEntity.isGstEnabled || gstOverrideUnlocked) && gstMode !== "exempt",
              }
            : undefined,
          billingItems: computedLines.map((row, idx) => ({
            srNo: idx + 1,
            description: row.description,
            hsn: "",
            qty: row.quantity,
            rate: row.unitPrice,
            discount: row.calc.discount,
            gstRate: row.calc.gstRate,
            taxable: row.calc.taxableValue,
            tax: row.calc.gstAmount,
            amount: row.calc.lineTotal,
          })),
        }}
        availableTemplates={[
          { id: "opd_billing", label: "OPD Bill (A4)" },
          { id: "opd_receipt", label: "OPD Receipt" },
          { id: "thermal_print", label: "80mm Thermal Bill" },
        ]}
      />
    </div>
  );
}
