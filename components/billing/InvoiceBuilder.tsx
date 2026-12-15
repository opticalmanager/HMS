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
  Percent,
  Sparkles,
  Wallet,
  AlertCircle,
  ChevronDown,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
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
  const [paymentOption, setPaymentOption] = React.useState<"full" | "partial" | "unpaid">("full");
  const [partialPaidInput, setPartialPaidInput] = React.useState<string>("");
  const [paymentMode, setPaymentMode] = React.useState<PaymentMode>("upi");
  const [transactionRef, setTransactionRef] = React.useState<string>("");
  const [mentionedStaff, setMentionedStaff] = React.useState<StaffMentionOption[]>([]);

  React.useEffect(() => {
    const prefs = loadBillingPreferences(store.settings.stateCode);
    setPlaceOfSupply(prefs.placeOfSupply);
    setGstMode(prefs.gstMode);
    setPaymentOption(prefs.paymentOption);
    setPaymentMode(prefs.paymentMode);
    setPrefsLoaded(true);
  }, [store.settings.stateCode]);

  const savePreferences = React.useCallback(
    (next: Partial<BillingPreferences>) => {
      if (typeof window === "undefined") return;
      const merged: BillingPreferences = {
        placeOfSupply: next.placeOfSupply ?? placeOfSupply,
        gstMode: next.gstMode ?? gstMode,
        paymentOption: next.paymentOption ?? paymentOption,
        paymentMode: next.paymentMode ?? paymentMode,
      };
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(merged));
    },
    [placeOfSupply, gstMode, paymentOption, paymentMode]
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
    const clinicCode = store.settings.stateCode || "09";
    const isInterState = Boolean(posCode && clinicCode && posCode !== clinicCode);

    return {
      grossSubtotal: round2(grossSubtotal),
      discountTotal: round2(discountTotal),
      taxableTotal: round2(taxableTotal),
      taxTotal: round2(taxTotal),
      grandTotal: round2(grandTotal),
      isInterState,
    };
  }, [computedLines, placeOfSupply, store.settings.stateCode]);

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
    if (!newItem.description.trim() || newItem.unitPrice <= 0) return;
    const calc = computeLineItemGst({
      quantity: newItem.quantity,
      unitPrice: newItem.unitPrice,
      discount: newItem.discount,
      gstRate: newItem.gstRate,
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
        gstRate: newItem.gstRate,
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
  };

  const updateLineItem = (
    idx: number,
    patch: Partial<Pick<BuilderLineItem, "quantity" | "unitPrice" | "discount" | "gstRate">>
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

  return (
    <div className="space-y-3">
      {/* Compact Row 1: Billed Patient + Place of Supply + GST Mode + Quick Tariff */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Patient Selector */}
        <div className="lg:col-span-5 p-3 rounded-lg border border-slate-200 bg-white shadow-2xs space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              Billed Patient Details
            </span>
            {currentPatientName && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 text-[11px] text-blue-600 hover:text-blue-700 px-2"
                onClick={() => setShowPatientSearch((v) => !v)}
              >
                {showPatientSearch ? "Cancel" : "Switch Patient"}
              </Button>
            )}
          </div>

          {currentPatientName && !showPatientSearch ? (
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <span>{currentPatientName}</span>
                  {currentUhid && (
                    <Badge variant="outline" className="text-[10px] font-mono">
                      {currentUhid}
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {currentPatientPhone || "No phone"}
                  {currentGender ? ` · ${currentGender.toUpperCase()}` : ""}
                  {currentAge ? ` · ${currentAge}Y` : ""}
                </p>
              </div>
              <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px]">
                <UserCheck className="h-3 w-3 mr-1" /> Selected
              </Badge>
            </div>
          ) : (
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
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
                placeholder="Search patient by name, UHID, or mobile..."
                className="pl-8 h-8 text-xs"
              />
              {searchingPatients && (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600 absolute right-3 top-1/2 -translate-y-1/2" />
              )}

              {(searchFocused || patientSearch.trim().length > 0) &&
                patientSuggestions.length > 0 && (
                  <div className="absolute left-0 right-0 top-9 z-40 rounded-lg border border-slate-200 bg-white shadow-xl max-h-60 overflow-y-auto divide-y divide-slate-100">
                    {patientSuggestions.map((p, idx) => (
                      <button
                        key={p.id}
                        type="button"
                        onMouseDown={() => handleSelectPatient(p)}
                        className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between hover:bg-blue-50 ${
                          idx === highlightedIdx ? "bg-blue-50/70" : ""
                        }`}
                      >
                        <div>
                          <div className="font-semibold text-slate-900">{p.fullName}</div>
                          <div className="text-[10px] text-slate-500 font-mono">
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

        {/* Place of Supply (Typable + All States Dropdown) & GST Mode */}
        <div className="lg:col-span-7 p-3 rounded-lg border border-slate-200 bg-white shadow-2xs space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1">
              <MapPin className="h-3 w-3 text-blue-600" />
              Tax, Place of Supply &amp; Quick Tariff
            </span>
            {prefsLoaded && (
              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-indigo-600">
                <Sparkles className="h-2.5 w-2.5" /> Remembered
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {/* Typable State Dropdown */}
            <div className="relative">
              <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                Place of Supply (State)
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
                  placeholder="Type or select state..."
                  className="h-8 text-xs pr-7"
                />
                <ChevronDown className="h-3.5 w-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              {stateDropdownOpen && (
                <div className="absolute left-0 right-0 top-[58px] z-40 rounded-lg border border-slate-200 bg-white shadow-xl max-h-56 overflow-y-auto divide-y divide-slate-100">
                  {filteredStates.length === 0 ? (
                    <div className="px-3 py-2 text-[11px] text-slate-500">
                      Using custom state: <strong>{placeOfSupply}</strong>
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
                          className="w-full text-left px-3 py-1.5 text-xs hover:bg-blue-50 flex items-center justify-between"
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
              <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                GST Tax Mode
              </label>
              <select
                value={gstMode}
                onChange={(e) => {
                  const nextMode = e.target.value as GstMode;
                  setGstMode(nextMode);
                  savePreferences({ gstMode: nextMode });
                }}
                className="w-full h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-blue-500 focus:outline-none"
              >
                <option value="exclude">Exclude GST (Added on Rate)</option>
                <option value="include">Include GST (MRP Inclusive)</option>
                <option value="exempt">Exempt (0% Non-GST)</option>
              </select>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                Quick Tariff
              </label>
              <select
                onChange={(e) => {
                  if (e.target.value) handleSelectServiceFromCatalog(e.target.value);
                }}
                defaultValue=""
                className="w-full h-8 rounded-md border border-slate-200 bg-slate-50 px-2 text-xs text-slate-800"
              >
                <option value="" disabled>
                  -- Pick tariff --
                </option>
                {store.settings.serviceCatalog.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} — {formatCurrencyINR(s.standardRate)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Add Line Item Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50/80">
        <div className="lg:col-span-4">
          <label className="text-[11px] font-semibold text-slate-600 block mb-1">
            Service / Optical Item *
          </label>
          <Input
            value={newItem.description}
            onChange={(e) => setNewItem({ ...newItem, description: e.target.value })}
            placeholder="e.g. Consultation, Spectacle Frame, Lens, OCT"
            className="text-xs h-8 bg-white"
          />
        </div>

        <div className="lg:col-span-2">
          <label className="text-[11px] font-semibold text-slate-600 block mb-1">Category</label>
          <select
            value={newItem.category}
            onChange={(e) =>
              setNewItem({ ...newItem, category: e.target.value as InvoiceItem["category"] })
            }
            className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800"
          >
            <option value="consultation">Consultation</option>
            <option value="procedure">Procedure</option>
            <option value="lab_test">Diagnostics / Lab</option>
            <option value="medicine">Optical / Pharmacy</option>
            <option value="room_rent">Room / Bed</option>
          </select>
        </div>

        <div className="lg:col-span-1">
          <label className="text-[11px] font-semibold text-slate-600 block mb-1">Qty</label>
          <Input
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
            className="text-xs h-8 bg-white tabular-nums"
          />
        </div>

        <div className="lg:col-span-2">
          <label className="text-[11px] font-semibold text-slate-600 block mb-1">Rate (₹)</label>
          <Input
            type="number"
            min={0}
            value={newItem.unitPrice || ""}
            onChange={(e) =>
              setNewItem({ ...newItem, unitPrice: Math.max(0, parseFloat(e.target.value) || 0) })
            }
            placeholder="0.00"
            className="text-xs h-8 bg-white tabular-nums"
          />
        </div>

        <div className="lg:col-span-1">
          <label className="text-[11px] font-semibold text-slate-600 block mb-1">Disc (₹)</label>
          <Input
            type="number"
            min={0}
            value={newItem.discount || ""}
            onChange={(e) =>
              setNewItem({ ...newItem, discount: Math.max(0, parseFloat(e.target.value) || 0) })
            }
            placeholder="0"
            className="text-xs h-8 bg-white tabular-nums"
          />
        </div>

        <div className="lg:col-span-1">
          <label className="text-[11px] font-semibold text-slate-600 block mb-1">GST %</label>
          <Input
            type="number"
            min={0}
            max={100}
            step="0.5"
            disabled={gstMode === "exempt"}
            value={gstMode === "exempt" ? 0 : newItem.gstRate}
            onChange={(e) =>
              setNewItem({
                ...newItem,
                gstRate: Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)),
              })
            }
            placeholder="0"
            className="text-xs h-8 bg-white tabular-nums"
          />
        </div>

        <div className="lg:col-span-1 flex items-end">
          <Button
            type="button"
            onClick={addItem}
            size="sm"
            className="w-full h-8 text-xs bg-[#2563EB] hover:bg-blue-700"
          >
            <Plus className="h-3.5 w-3.5 mr-1" /> Add
          </Button>
        </div>
      </div>

      {/* Editable Line Items Table */}
      <div className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-2xs">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-slate-50/70">
                <TableHead>Description</TableHead>
                <TableHead className="w-20 text-right">Qty</TableHead>
                <TableHead className="w-28 text-right">Unit Rate (₹)</TableHead>
                <TableHead className="w-24 text-right">Discount (₹)</TableHead>
                <TableHead className="w-24 text-right">GST %</TableHead>
                <TableHead className="text-right">Taxable</TableHead>
                <TableHead className="text-right">Tax (₹)</TableHead>
                <TableHead className="text-right">Total (₹)</TableHead>
                <TableHead className="w-12 text-center">Del</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {computedLines.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="text-center py-8 text-slate-400 text-xs">
                    No billable items added yet. Add a service or optical item above.
                  </TableCell>
                </TableRow>
              ) : (
                computedLines.map((row, idx) => {
                  const rowKey = row.id ?? String(idx);
                  return (
                  <TableRow key={rowKey}>
                    <TableCell>
                      <div className="font-semibold text-slate-900 text-xs">{row.description}</div>
                      <div className="text-[10px] capitalize text-slate-400">{row.category}</div>
                    </TableCell>
                    <TableCell className="text-right">
                      <Input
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
                        className="h-7 w-16 ml-auto text-right text-xs tabular-nums"
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      <Input
                        type="number"
                        min={0}
                        value={row.unitPrice}
                        onChange={(e) =>
                          updateLineItem(idx, {
                            unitPrice: Math.max(0, parseFloat(e.target.value) || 0),
                          })
                        }
                        className="h-7 w-24 ml-auto text-right text-xs tabular-nums"
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      <Input
                        type="number"
                        min={0}
                        value={row.discount}
                        onChange={(e) =>
                          updateLineItem(idx, {
                            discount: Math.max(0, parseFloat(e.target.value) || 0),
                          })
                        }
                        className="h-7 w-20 ml-auto text-right text-xs tabular-nums"
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      <Input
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
                        className="h-7 w-18 ml-auto text-right text-xs tabular-nums"
                      />
                    </TableCell>
                    <TableCell className="text-right text-xs font-mono text-slate-600 tabular-nums">
                      {formatCurrencyINR(row.calc.taxableValue)}
                    </TableCell>
                    <TableCell className="text-right text-xs font-mono text-slate-600 tabular-nums">
                      {formatCurrencyINR(row.calc.gstAmount)}
                    </TableCell>
                    <TableCell className="text-right font-bold text-slate-900 text-xs tabular-nums">
                      {formatCurrencyINR(row.calc.lineTotal)}
                    </TableCell>
                    <TableCell className="text-center">
                      <button
                        type="button"
                        onClick={() => removeItem(idx)}
                        className="text-slate-400 hover:text-red-600 transition-colors"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </TableCell>
                  </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        {/* Summary, Payment Options & Action */}
        <div className="p-3 bg-slate-50 border-t border-slate-200 grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Payment Option + Mode */}
          <div className="lg:col-span-7 space-y-2.5">
            {/* Full vs Partial vs Unpaid */}
            <div className="p-3 rounded-lg border border-slate-200 bg-white space-y-2">
              <span className="text-[11px] font-bold uppercase text-slate-500 tracking-wider flex items-center gap-1.5">
                <Wallet className="h-3.5 w-3.5 text-blue-600" />
                Payment Settlement Type
              </span>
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
                    className={`py-2 px-2.5 rounded-lg text-xs font-bold transition-all border ${
                      paymentOption === opt.id
                        ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                        : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {paymentOption === "partial" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                      Amount Paid Now (₹)
                    </label>
                    <Input
                      type="number"
                      min={0}
                      max={totals.grandTotal}
                      value={partialPaidInput}
                      onChange={(e) => setPartialPaidInput(e.target.value)}
                      placeholder={`Max ₹${totals.grandTotal}`}
                      className="h-8 text-xs font-bold tabular-nums"
                    />
                  </div>
                  <div className="flex flex-col justify-center rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5">
                    <span className="text-[10px] font-semibold text-amber-800 uppercase">
                      Balance Due
                    </span>
                    <span className="text-sm font-bold text-amber-900 tabular-nums">
                      {formatCurrencyINR(balanceDueAmount)}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Payment Collection Mode */}
            {paymentOption !== "unpaid" && (
              <div className="p-3 rounded-lg border border-slate-200 bg-white space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase text-slate-500 tracking-wider">
                    Payment Mode
                  </span>
                  <div className="flex gap-1.5">
                    {(["upi", "cash", "card", "insurance"] as PaymentMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => {
                          setPaymentMode(mode);
                          savePreferences({ paymentMode: mode });
                        }}
                        className={`py-1 px-2.5 rounded-md text-[11px] font-bold uppercase tracking-wider transition-all border ${
                          paymentMode === mode
                            ? "bg-[#2563EB] text-white border-blue-600 shadow-2xs"
                            : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>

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
            )}
          </div>

          {/* Right: Grand Totals & Create Invoice Button */}
          <div className="lg:col-span-5 flex flex-col justify-between space-y-2.5 text-xs">
            <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-1.5">
              <div className="flex justify-between text-slate-500">
                <span>Gross Amount:</span>
                <span className="font-semibold text-slate-900 tabular-nums">
                  {formatCurrencyINR(totals.grossSubtotal)}
                </span>
              </div>

              {totals.discountTotal > 0 && (
                <div className="flex justify-between text-emerald-700 font-medium">
                  <span>Item Discounts:</span>
                  <span className="tabular-nums">- {formatCurrencyINR(totals.discountTotal)}</span>
                </div>
              )}

              <div className="flex justify-between text-slate-600">
                <span>Taxable Value ({gstMode.toUpperCase()}):</span>
                <span className="font-semibold text-slate-900 tabular-nums">
                  {formatCurrencyINR(totals.taxableTotal)}
                </span>
              </div>

              {totals.isInterState ? (
                <div className="flex justify-between text-slate-600">
                  <span>IGST ({placeOfSupply}):</span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {formatCurrencyINR(totals.taxTotal)}
                  </span>
                </div>
              ) : (
                <>
                  <div className="flex justify-between text-slate-600">
                    <span>CGST:</span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {formatCurrencyINR(totals.taxTotal / 2)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>SGST:</span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {formatCurrencyINR(totals.taxTotal / 2)}
                    </span>
                  </div>
                </>
              )}

              <div className="flex justify-between text-sm font-extrabold text-slate-900 pt-2 border-t border-slate-200">
                <span>Net Invoice Total:</span>
                <span className="text-lg text-[#2563EB] tabular-nums">
                  {formatCurrencyINR(totals.grandTotal)}
                </span>
              </div>

              <div className="flex justify-between text-xs font-semibold pt-1">
                <span className="text-emerald-700">Paid Now:</span>
                <span className="text-emerald-700 tabular-nums">
                  {formatCurrencyINR(paidNowAmount)}
                </span>
              </div>
              {balanceDueAmount > 0 && (
                <div className="flex justify-between text-xs font-semibold">
                  <span className="text-amber-700">Balance Due:</span>
                  <span className="text-amber-700 tabular-nums">
                    {formatCurrencyINR(balanceDueAmount)}
                  </span>
                </div>
              )}
            </div>

            {submitError && (
              <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-1.5">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            {successToast && (
              <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-1.5">
                <CheckCircle className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>{successToast}</span>
              </div>
            )}

            <div className="space-y-2">
              <Button
                type="button"
                onClick={handleCreateInvoice}
                disabled={items.length === 0 || isSubmitting}
                className="w-full bg-[#2563EB] hover:bg-blue-700 h-10 font-bold text-xs gap-2 shadow-xs"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Generating Invoice...
                  </>
                ) : (
                  <>
                    <CheckCircle className="h-4 w-4" />
                    Create &amp; Generate Invoice
                  </>
                )}
              </Button>

              <Button
                type="button"
                variant="outline"
                onClick={() => setTemplatePrintOpen(true)}
                className="w-full h-9 text-xs font-semibold gap-1.5 border-slate-300 text-slate-700 hover:bg-slate-100"
              >
                <Printer className="h-3.5 w-3.5" /> Preview with Clinic Print Template
              </Button>
            </div>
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
          billingItems: computedLines.map((row, idx) => ({
            srNo: idx + 1,
            description: row.description,
            hsn: "",
            qty: row.quantity,
            rate: row.unitPrice,
            discount: row.calc.discount,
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
