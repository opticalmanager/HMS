"use client";

import * as React from "react";
import { Plus, Trash2, Printer, CheckCircle, QrCode, CreditCard, Banknote, ShieldAlert, Sparkles, Search, UserCheck, Loader2, CornerDownLeft } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCurrencyINR } from "@/utils/formatting";
import { BillingService } from "@/services/billing.service";
import { clinicalStore, useClinicalStore } from "@/services/clinical-store";
import { ThermalReceiptModal } from "@/components/billing/ThermalReceiptModal";
import { UniversalPrintModal } from "@/components/print/UniversalPrintModal";
import type { InvoiceItem, Invoice, PaymentMode } from "@/types/hms";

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
  const store = useClinicalStore();

  const [currentPatientId, setCurrentPatientId] = React.useState(patientId);
  const [currentPatientName, setCurrentPatientName] = React.useState(patientName);
  const [currentPatientPhone, setCurrentPatientPhone] = React.useState(patientPhone);
  const [currentUhid, setCurrentUhid] = React.useState(uhid);
  const [currentAge, setCurrentAge] = React.useState<number | string>(patientAge);
  const [currentGender, setCurrentGender] = React.useState(patientGender);
  const [currentAddress, setCurrentAddress] = React.useState(patientAddress);
  const [patientSearch, setPatientSearch] = React.useState("");
  const [showPatientSearch, setShowPatientSearch] = React.useState(!patientName);
  const [dbPatientResults, setDbPatientResults] = React.useState<typeof store.patients>([]);
  const [searchingPatients, setSearchingPatients] = React.useState(false);
  const [highlightedIdx, setHighlightedIdx] = React.useState(0);
  const [searchFocused, setSearchFocused] = React.useState(false);
  const [templatePrintOpen, setTemplatePrintOpen] = React.useState(false);

  // Fetch matching registered patients from PostgreSQL as cashier/receptionist types (or on focus)
  React.useEffect(() => {
    if (!showPatientSearch) return;
    const q = patientSearch.trim();
    if (!q && !searchFocused) return;

    let active = true;
    const timer = window.setTimeout(() => {
      setSearchingPatients(true);
      const url = q
        ? `/api/crm/patients?query=${encodeURIComponent(q)}`
        : "/api/crm/patients";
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
    const combined: typeof store.patients = [];
    const seenIds = new Set<string>();
    const seenKeys = new Set<string>();

    const pushIfNew = (p: typeof store.patients[number]) => {
      const dedupeKey = `${(p.uhid || "").toLowerCase()}|${(p.phone || "").replace(/\D/g, "").slice(-10)}`;
      if (seenIds.has(p.id) || (dedupeKey !== "|" && seenKeys.has(dedupeKey))) return;
      seenIds.add(p.id);
      if (dedupeKey !== "|") seenKeys.add(dedupeKey);
      combined.push(p);
    };

    for (const p of dbPatientResults) pushIfNew(p);
    for (const p of store.patients) pushIfNew(p);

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
  }, [patientSearch, dbPatientResults, store.patients, searchFocused]);

  const activeHighlightIdx =
    patientSuggestions.length > 0
      ? Math.min(highlightedIdx, patientSuggestions.length - 1)
      : 0;

  const selectPatient = (p: typeof store.patients[0]) => {
    setCurrentPatientId(p.id);
    setCurrentPatientName(p.fullName);
    setCurrentPatientPhone(p.phone || "");
    setCurrentUhid(p.uhid || "");
    setCurrentAge(p.age ?? "");
    setCurrentGender(p.gender || "");
    setCurrentAddress(p.address || "");
    setPatientSearch("");
    setHighlightedIdx(0);
    setSearchFocused(false);
    setShowPatientSearch(false);
  };

  const assignWalkInPatient = (rawName: string) => {
    const clean = rawName.trim();
    if (!clean) return;
    setCurrentPatientId(`pat-walkin-${Date.now().toString(36)}`);
    setCurrentPatientName(clean);
    setCurrentPatientPhone("");
    setCurrentUhid("WALK-IN");
    setCurrentAge("");
    setCurrentGender("");
    setCurrentAddress("");
    setPatientSearch("");
    setHighlightedIdx(0);
    setSearchFocused(false);
    setShowPatientSearch(false);
  };

  const [items, setItems] = React.useState<InvoiceItem[]>([]);

  React.useEffect(() => {
    if (!patientId && !patientName) return;
    setCurrentPatientId(patientId);
    setCurrentPatientName(patientName);
    setCurrentPatientPhone(patientPhone);
    setCurrentUhid(uhid);
    setCurrentAge(patientAge);
    setCurrentGender(patientGender);
    setCurrentAddress(patientAddress);
    setShowPatientSearch(!patientName);
  }, [
    patientId,
    patientName,
    patientPhone,
    uhid,
    patientAge,
    patientGender,
    patientAddress,
  ]);

  React.useEffect(() => {
    if (!patientId || !initialConsultationFee) return;
    setItems((prev) => {
      if (prev.length > 0) return prev;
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
          amount: initialConsultationFee,
        },
      ];
    });
  }, [patientId, doctorName, initialConsultationFee]);

  const [newItem, setNewItem] = React.useState<InvoiceItem>({
    description: "",
    category: "consultation",
    quantity: 1,
    unitPrice: 0,
    gstRate: 0,
    amount: 0,
  });

  const handleSelectServiceFromCatalog = (serviceId: string) => {
    const srv = store.settings.serviceCatalog.find((s) => s.id === serviceId);
    if (srv) {
      const cat = (srv.category === "bed" ? "room_rent" : srv.category) as any;
      setNewItem({
        description: srv.name,
        category: cat,
        quantity: 1,
        unitPrice: srv.standardRate,
        gstRate: srv.gstRate,
        amount: srv.standardRate * (1 + srv.gstRate / 100),
      });
    }
  };

  // State code for GST (Hospital is 27 Maharashtra)
  const [patientStateCode, setPatientStateCode] = React.useState<string>("27");

  // Discount handler
  const [discountType, setDiscountType] = React.useState<"none" | "percent" | "flat">("none");
  const [discountValue, setDiscountValue] = React.useState<number>(0);
  const [discountReason, setDiscountReason] = React.useState<string>("Senior citizen concession");

  // Payment collection
  const [paymentMode, setPaymentMode] = React.useState<PaymentMode>("upi");
  const [transactionRef, setTransactionRef] = React.useState<string>("UPI-ICICI-9920148");

  // Thermal receipt modal
  const [thermalModalOpen, setThermalModalOpen] = React.useState(false);
  const [createdInvoice, setCreatedInvoice] = React.useState<Invoice | null>(null);
  const [successToast, setSuccessToast] = React.useState("");

  // Calculate totals using BillingService
  const totals = React.useMemo(() => {
    let subtotal = 0;
    let taxTotal = 0;

    items.forEach((item) => {
      const lineBase = item.quantity * item.unitPrice;
      const gst = (lineBase * item.gstRate) / 100;
      subtotal += lineBase;
      taxTotal += gst;
    });

    let discountTotal = 0;
    if (discountType === "percent") {
      discountTotal = (subtotal * discountValue) / 100;
    } else if (discountType === "flat") {
      discountTotal = Math.min(discountValue, subtotal);
    }

    const grandTotal = Math.max(0, subtotal - discountTotal + taxTotal);

    return {
      subtotal,
      discountTotal,
      taxTotal,
      grandTotal,
      isInterState: patientStateCode !== store.settings.stateCode,
    };
  }, [items, discountType, discountValue, patientStateCode, store.settings.stateCode]);

  const amountPaid = totals.grandTotal;

  const addItem = () => {
    if (!newItem.description.trim() || newItem.unitPrice <= 0) return;
    const lineBase = newItem.quantity * newItem.unitPrice;
    const gst = (lineBase * newItem.gstRate) / 100;
    const amount = lineBase + gst;

    setItems([...items, { ...newItem, amount }]);
    setNewItem({
      description: "",
      category: "consultation",
      quantity: 1,
      unitPrice: 0,
      gstRate: 0,
      amount: 0,
    });
  };

  const removeItem = (idx: number) => {
    setItems(items.filter((_, i) => i !== idx));
  };

  const handleCreateAndCollect = async () => {
    const invNumber = `INV-2026-000${Math.floor(100 + Math.random() * 900)}`;
    const invoice: Invoice = {
      id: `inv-${Date.now()}`,
      invoiceNumber: invNumber,
      organizationId: "org-apex-001",
      branchId: "br-main-001",
      patientId: currentPatientId || "pat-walkin",
      patientName: currentPatientName || "Walk-in Patient",
      patientPhone: currentPatientPhone || "",
      invoiceType: "opd",
      items,
      subtotal: totals.subtotal,
      taxTotal: totals.taxTotal,
      discountTotal: totals.discountTotal,
      grandTotal: totals.grandTotal,
      amountPaid,
      balanceDue: Math.max(0, totals.grandTotal - amountPaid),
      paymentStatus: amountPaid >= totals.grandTotal ? "paid" : amountPaid > 0 ? "partially_paid" : "pending",
      paymentMode,
      transactionRef,
      createdAt: new Date().toISOString(),
    };

    const isUuid =
      currentPatientId &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        currentPatientId
      );

    if (isUuid && items.length > 0) {
      try {
        const res = await fetch("/api/crm/invoices", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            patientId: currentPatientId,
            appointmentId: appointmentId || null,
            items: items.map((it) => ({
              description: it.description,
              category:
                it.category === "medicine"
                  ? "PHARMACY"
                  : it.category === "lab_test"
                  ? "LAB"
                  : it.category === "procedure"
                  ? "PROCEDURE"
                  : it.category === "consultation"
                  ? "CONSULTATION"
                  : "OTHER",
              quantity: it.quantity,
              unitPrice: it.unitPrice,
            })),
            notes: `Payment Mode: ${paymentMode.toUpperCase()}`,
          }),
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data?.invoice?.invoiceNumber) {
          invoice.invoiceNumber = data.invoice.invoiceNumber;
          invoice.id = data.invoice.id;
        }
      } catch {
        // fallback to local clinicalStore
      }
    }

    clinicalStore.addInvoice(invoice);
    setCreatedInvoice(invoice);
    setSuccessToast(`Invoice ${invoice.invoiceNumber} created and collected successfully!`);
    if (onInvoiceCreated) onInvoiceCreated(invoice);
  };

  // Dynamic UPI string
  const upiQrString = `upi://pay?pa=visualeyez@icici&pn=VisualEyez&am=${totals.grandTotal}&cu=INR&tn=InvoicePayment`;

  return (
    <div className="space-y-6">
      {/* Patient Header with Autocomplete Switcher */}
      <div className="p-4 rounded-xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-4 shadow-xs">
        <div className="flex-1 min-w-[280px]">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
              Billed Patient Details
            </span>
            {currentPatientName ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setShowPatientSearch((v) => !v);
                  setHighlightedIdx(0);
                }}
                className="h-6 text-[11px] text-blue-600 hover:text-blue-800 p-0 cursor-pointer"
              >
                {showPatientSearch ? "Cancel Change" : "Change Patient"}
              </Button>
            ) : (
              !showPatientSearch && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowPatientSearch(true)}
                  className="h-6 text-[11px] text-blue-600 hover:text-blue-800 p-0 cursor-pointer"
                >
                  Search Patient
                </Button>
              )
            )}
          </div>

          {showPatientSearch || !currentPatientName ? (
            <div className="relative mt-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
                <Input
                  value={patientSearch}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => {
                    window.setTimeout(() => setSearchFocused(false), 180);
                  }}
                  onChange={(e) => {
                    setPatientSearch(e.target.value);
                    setHighlightedIdx(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown") {
                      if (patientSuggestions.length > 0) {
                        e.preventDefault();
                        setHighlightedIdx((prev) =>
                          Math.min(prev + 1, patientSuggestions.length - 1)
                        );
                      }
                    } else if (e.key === "ArrowUp") {
                      if (patientSuggestions.length > 0) {
                        e.preventDefault();
                        setHighlightedIdx((prev) => Math.max(prev - 1, 0));
                      }
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      if (patientSuggestions.length > 0) {
                        selectPatient(
                          patientSuggestions[activeHighlightIdx] || patientSuggestions[0]
                        );
                      } else if (patientSearch.trim().length > 0) {
                        assignWalkInPatient(patientSearch);
                      }
                    } else if (e.key === "Escape" && currentPatientName) {
                      setShowPatientSearch(false);
                    }
                  }}
                  placeholder="Type patient name, phone, or UHID — press Enter to select top match..."
                  className="pl-8 pr-8 h-9 text-xs bg-slate-50 focus:bg-white"
                  autoFocus={showPatientSearch}
                />
                {searchingPatients && (
                  <Loader2 className="absolute right-2.5 top-2.5 h-3.5 w-3.5 text-slate-400 animate-spin" />
                )}
              </div>

              {patientSuggestions.length > 0 ? (
                <div className="absolute top-full left-0 right-0 z-30 mt-1 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl p-1 divide-y divide-slate-100">
                  {patientSuggestions.map((p, idx) => {
                    const isHighlighted = idx === activeHighlightIdx;
                    return (
                      <button
                        key={p.id || `${p.uhid}-${idx}`}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          selectPatient(p);
                        }}
                        onMouseEnter={() => setHighlightedIdx(idx)}
                        className={`w-full p-2 text-left rounded-lg flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                          isHighlighted
                            ? "bg-blue-50 text-blue-950 ring-1 ring-blue-200"
                            : "hover:bg-slate-50"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-slate-900 truncate">
                              {p.fullName}
                            </span>
                            {p.uhid && (
                              <span className="text-slate-500 font-mono text-[11px]">
                                ({p.uhid})
                              </span>
                            )}
                            {(p.age || p.gender) && (
                              <span className="text-[10px] text-slate-500 capitalize">
                                {[p.gender, p.age ? `${p.age}Y` : ""].filter(Boolean).join(" · ")}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono text-slate-600 text-[11px]">{p.phone}</span>
                          {isHighlighted && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-blue-700 bg-white border border-blue-200 px-1.5 py-0.5 rounded">
                              <CornerDownLeft className="h-2.5 w-2.5" />
                              Enter
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : patientSearch.trim().length > 0 && !searchingPatients ? (
                <div className="absolute top-full left-0 right-0 z-30 mt-1 rounded-xl border border-slate-200 bg-white shadow-xl p-2">
                  <div className="text-[11px] text-slate-500 mb-1">
                    No registered patient matched.
                  </div>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      assignWalkInPatient(patientSearch);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-medium text-xs flex items-center justify-between transition-colors cursor-pointer"
                  >
                    <span>Use &quot;{patientSearch.trim()}&quot; as Walk-in Patient</span>
                    <span className="text-[10px] uppercase font-bold text-blue-600">
                      Press Enter
                    </span>
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="mt-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-base font-bold text-slate-900">{currentPatientName}</span>
                {(currentGender || currentAge) && (
                  <Badge variant="outline" className="text-[10px] capitalize bg-slate-50">
                    {[currentGender, currentAge ? `${currentAge}Y` : ""].filter(Boolean).join(" · ")}
                  </Badge>
                )}
              </div>
              <div className="text-xs text-slate-500 font-mono mt-0.5">
                UHID: {currentUhid || "—"} | Mobile: {currentPatientPhone || "—"}
                {currentAddress ? ` | ${currentAddress}` : ""}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center gap-3">
          <div>
            <label className="text-[11px] font-medium text-slate-600 block mb-0.5">Place of Supply (GST)</label>
            <select
              value={patientStateCode}
              onChange={(e) => setPatientStateCode(e.target.value)}
              className="h-8 px-2 rounded border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800"
            >
              <option value="27">27 - Maharashtra (Intra-state CGST+SGST)</option>
              <option value="07">07 - Delhi (Inter-state IGST)</option>
              <option value="29">29 - Karnataka (Inter-state IGST)</option>
              <option value="24">24 - Gujarat (Inter-state IGST)</option>
            </select>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              if (createdInvoice) {
                setThermalModalOpen(true);
              } else {
                handleCreateAndCollect();
                setThermalModalOpen(true);
              }
            }}
            className="h-8 text-xs gap-1.5 border-slate-300"
          >
            <Printer className="h-3.5 w-3.5 text-slate-600" /> 80mm Thermal POS Slip
          </Button>
        </div>
      </div>

      {/* Service Catalog Quick Selector Bar */}
      <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-[#2563EB]" />
          <span>Hospital Service Catalog Quick Fill:</span>
        </div>
        <select
          onChange={(e) => {
            if (e.target.value) {
              handleSelectServiceFromCatalog(e.target.value);
              e.target.value = "";
            }
          }}
          defaultValue=""
          className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-800 font-medium"
        >
          <option value="" disabled>
            + Pick service from catalog...
          </option>
          {store.settings.serviceCatalog.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} ({s.category}) — {formatCurrencyINR(s.standardRate)} (GST: {s.gstRate}%)
            </option>
          ))}
        </select>
      </div>

      {/* Add Line Item Row */}
      <div className="grid grid-cols-1 md:grid-cols-6 gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50">
        <div className="md:col-span-2">
          <label className="text-[11px] font-medium text-slate-600 block mb-1">Service / Item Description *</label>
          <Input
            value={newItem.description}
            onChange={(e) => setNewItem({ ...newItem, description: e.target.value })}
            placeholder="e.g. Bed Charge, Nursing, X-Ray, Dressing"
            className="text-xs h-8 bg-white"
          />
        </div>

        <div>
          <label className="text-[11px] font-medium text-slate-600 block mb-1">Category</label>
          <select
            value={newItem.category}
            onChange={(e) => setNewItem({ ...newItem, category: e.target.value as any })}
            className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800"
          >
            <option value="consultation">Consultation</option>
            <option value="procedure">Procedure</option>
            <option value="lab_test">Lab Test</option>
            <option value="room_rent">Room / Bed</option>
            <option value="medicine">Pharmacy</option>
          </select>
        </div>

        <div>
          <label className="text-[11px] font-medium text-slate-600 block mb-1">Unit Rate (₹)</label>
          <Input
            type="number"
            value={newItem.unitPrice || ""}
            onChange={(e) => setNewItem({ ...newItem, unitPrice: parseFloat(e.target.value) || 0 })}
            placeholder="0.00"
            className="text-xs h-8 bg-white"
          />
        </div>

        <div>
          <label className="text-[11px] font-medium text-slate-600 block mb-1">GST Tax Slab</label>
          <select
            value={newItem.gstRate}
            onChange={(e) => setNewItem({ ...newItem, gstRate: parseInt(e.target.value, 10) || 0 })}
            className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800"
          >
            <option value={0}>0% (Exempt)</option>
            <option value={5}>5%</option>
            <option value={12}>12%</option>
            <option value={18}>18%</option>
          </select>
        </div>

        <div className="flex items-end">
          <Button
            type="button"
            onClick={addItem}
            size="sm"
            className="w-full h-8 text-xs bg-[#2563EB] hover:bg-blue-700"
          >
            <Plus className="h-3.5 w-3.5 mr-1" /> Add Charge
          </Button>
        </div>
      </div>

      {/* Line Items Table */}
      <div className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-xs">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Description</TableHead>
              <TableHead>Category</TableHead>
              <TableHead className="text-right">Qty</TableHead>
              <TableHead className="text-right">Unit Rate</TableHead>
              <TableHead className="text-right">GST %</TableHead>
              <TableHead className="text-right">Amount (₹)</TableHead>
              <TableHead className="w-12 text-center">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center py-6 text-slate-400 text-xs">
                  No billable items added yet. Pick from catalog or add a service charge above.
                </TableCell>
              </TableRow>
            ) : (
              items.map((item, idx) => (
                <TableRow key={idx}>
                  <TableCell className="font-semibold text-slate-900 text-xs">{item.description}</TableCell>
                  <TableCell className="capitalize text-slate-500 text-xs">{item.category}</TableCell>
                  <TableCell className="text-right text-xs font-mono">{item.quantity}</TableCell>
                  <TableCell className="text-right text-xs font-mono">{formatCurrencyINR(item.unitPrice)}</TableCell>
                  <TableCell className="text-right text-xs font-mono">{item.gstRate}%</TableCell>
                  <TableCell className="text-right font-bold text-slate-900 text-xs">
                    {formatCurrencyINR(item.amount)}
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
              ))
            )}
          </TableBody>
        </Table>

        {/* Invoice Summary & Tax Engine Split */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Discount & GST Controls */}
          <div className="space-y-3">
            <div className="p-3 rounded-lg border border-slate-200 bg-white space-y-2">
              <span className="text-[11px] font-bold uppercase text-slate-500 tracking-wider">
                Discount / Concession
              </span>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value as any)}
                  className="h-8 rounded border border-slate-200 bg-white px-2 text-xs"
                >
                  <option value="none">No Discount</option>
                  <option value="percent">Percentage (%)</option>
                  <option value="flat">Flat INR (₹)</option>
                </select>
                {discountType !== "none" && (
                  <Input
                    type="number"
                    value={discountValue || ""}
                    onChange={(e) => setDiscountValue(parseFloat(e.target.value) || 0)}
                    placeholder={discountType === "percent" ? "e.g. 10%" : "e.g. 200"}
                    className="h-8 text-xs"
                  />
                )}
              </div>
            </div>

            {/* Payment Mode Selector */}
            <div className="p-3 rounded-lg border border-slate-200 bg-white space-y-2">
              <span className="text-[11px] font-bold uppercase text-slate-500 tracking-wider">
                Payment Collection Mode
              </span>
              <div className="grid grid-cols-4 gap-2">
                {(["upi", "cash", "card", "insurance"] as PaymentMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setPaymentMode(mode)}
                    className={`py-1.5 px-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-all border ${
                      paymentMode === mode
                        ? "bg-[#2563EB] text-white border-blue-600 shadow-xs"
                        : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>

              {paymentMode === "upi" && (
                <div className="p-2 rounded bg-blue-50 border border-blue-200 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <QrCode className="h-4 w-4 text-[#2563EB]" />
                    <span className="font-mono text-[11px] text-blue-900 font-semibold truncate max-w-[200px]">
                      {upiQrString}
                    </span>
                  </div>
                  <Badge variant="outline" className="text-[10px] bg-white text-blue-700 font-mono">
                    visualeyez@icici
                  </Badge>
                </div>
              )}
            </div>
          </div>

          {/* Grand Totals Tally */}
          <div className="flex flex-col justify-between space-y-2 text-xs">
            <div className="space-y-1.5">
              <div className="flex justify-between text-slate-500">
                <span>Gross Subtotal:</span>
                <span className="font-semibold text-slate-900">{formatCurrencyINR(totals.subtotal)}</span>
              </div>

              {totals.discountTotal > 0 && (
                <div className="flex justify-between text-emerald-600 font-medium">
                  <span>Authorized Discount:</span>
                  <span>- {formatCurrencyINR(totals.discountTotal)}</span>
                </div>
              )}

              {/* GST Engine Breakdown */}
              {totals.isInterState ? (
                <div className="flex justify-between text-slate-600">
                  <span>Inter-state IGST:</span>
                  <span className="font-semibold text-slate-900">{formatCurrencyINR(totals.taxTotal)}</span>
                </div>
              ) : (
                <>
                  <div className="flex justify-between text-slate-600">
                    <span>Central GST (CGST):</span>
                    <span className="font-semibold text-slate-900">{formatCurrencyINR(totals.taxTotal / 2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>State GST (SGST):</span>
                    <span className="font-semibold text-slate-900">{formatCurrencyINR(totals.taxTotal / 2)}</span>
                  </div>
                </>
              )}

              <div className="flex justify-between text-sm font-extrabold text-slate-900 pt-2 border-t border-slate-200">
                <span>Net Payable:</span>
                <span className="text-lg text-[#2563EB]">{formatCurrencyINR(totals.grandTotal)}</span>
              </div>
            </div>

            <div className="pt-3 space-y-2">
              {successToast ? (
                <div className="space-y-2">
                  <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold text-xs flex items-center gap-1.5">
                    <CheckCircle className="h-4 w-4 text-emerald-600" /> {successToast}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setTemplatePrintOpen(true)}
                    className="w-full h-9 text-xs font-bold gap-1.5 border-blue-200 text-blue-700 hover:bg-blue-50"
                  >
                    <Printer className="h-4 w-4" /> Print Bill (Clinic Template)
                  </Button>
                </div>
              ) : (
                <div className="space-y-2">
                  <Button
                    type="button"
                    onClick={handleCreateAndCollect}
                    disabled={items.length === 0}
                    className="w-full bg-[#2563EB] hover:bg-blue-700 h-9 font-bold text-xs gap-1.5"
                  >
                    <CheckCircle className="h-4 w-4" /> Collect &amp; Generate Tax Invoice
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setTemplatePrintOpen(true)}
                    disabled={items.length === 0}
                    className="w-full h-8 text-xs font-semibold gap-1.5 border-slate-200 text-slate-700 hover:bg-slate-50"
                  >
                    <Printer className="h-3.5 w-3.5 text-blue-600" /> Preview &amp; Print Template Bill
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 80mm ESC/POS Thermal Receipt Modal */}
      <ThermalReceiptModal
        open={thermalModalOpen}
        onOpenChange={setThermalModalOpen}
        invoice={createdInvoice}
      />

      {/* Template-Based Clinic Bill Print Modal */}
      <UniversalPrintModal
        open={templatePrintOpen}
        onOpenChange={setTemplatePrintOpen}
        templateType="opd_billing"
        title="Print Patient Bill (Clinic Template)"
        availableTemplates={[
          { id: "opd_billing", label: "OPD Bill (A4)" },
          { id: "thermal_print", label: "80mm Thermal Bill" },
        ]}
        data={{
          patientName: currentPatientName || "Walk-in Patient",
          uhid: currentUhid || "",
          phone: currentPatientPhone || "",
          age: currentAge || "",
          gender: currentGender || "",
          address: currentAddress || "",
          doctorName: doctorName || "",
          billNo: createdInvoice?.invoiceNumber || "DRAFT-BILL",
          invoiceNo: createdInvoice?.invoiceNumber || "DRAFT-BILL",
          date: new Date().toLocaleDateString("en-IN"),
          billingItems: items.map((it, idx) => ({
            srNo: idx + 1,
            description: it.description,
            hsn: "999311",
            qty: it.quantity,
            rate: it.unitPrice,
            discount: 0,
            tax: it.gstRate,
            amount: it.amount,
          })),
        }}
      />
    </div>
  );
}
