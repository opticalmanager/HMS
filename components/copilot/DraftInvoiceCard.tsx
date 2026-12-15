"use client";

import * as React from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Receipt, Plus, Trash2, Stethoscope, Search, Wallet, MapPin } from "lucide-react";
import { INDIAN_STATES, round2, type GstMode } from "@/lib/indian-states";
import { fetchWithSwr } from "@/lib/client-swr";
import type { GroundedInvoiceItem } from "@/services/domain/billing-service";
import type { PaymentMode } from "@/types/hms";

export interface CopilotBillingMeta {
  placeOfSupply: string;
  gstMode: GstMode;
  discountTotal: number;
  paymentOption: "full" | "partial" | "unpaid";
  paymentMode: PaymentMode;
  partialPaidAmount: string;
  transactionRef: string;
}

export const DEFAULT_COPILOT_BILLING_META: CopilotBillingMeta = {
  placeOfSupply: "09 - Uttar Pradesh",
  gstMode: "exclude",
  discountTotal: 0,
  paymentOption: "unpaid",
  paymentMode: "upi",
  partialPaidAmount: "",
  transactionRef: "",
};

interface TariffOption {
  id: string;
  name: string;
  category?: string;
  unitPrice?: string | number;
  gstRate?: string | number;
}

interface DraftInvoiceCardProps {
  invoiceId?: string;
  invoiceNumber?: string;
  items: GroundedInvoiceItem[];
  onChangeItems: (items: GroundedInvoiceItem[]) => void;
  notes?: string | null;
  onChangeNotes?: (notes: string) => void;
  billingMeta?: CopilotBillingMeta;
  onChangeBillingMeta?: (meta: CopilotBillingMeta) => void;
  readOnly?: boolean;
}

export function DraftInvoiceCard({
  invoiceNumber,
  items,
  onChangeItems,
  notes,
  onChangeNotes,
  billingMeta = DEFAULT_COPILOT_BILLING_META,
  onChangeBillingMeta,
  readOnly = false,
}: DraftInvoiceCardProps) {
  const [tariffs, setTariffs] = React.useState<TariffOption[]>([]);
  const [catalogQuery, setCatalogQuery] = React.useState("");
  const [showCatalogDropdown, setShowCatalogDropdown] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    fetchWithSwr<{ tariffs?: TariffOption[] }>(
      "billing:tariffs:catalog",
      async () => {
        const res = await fetch("/api/crm/catalog/tariffs");
        return res.json();
      },
      { maxAgeMs: 60 * 1000 }
    )
      .then((data) => {
        if (active && Array.isArray(data?.tariffs)) {
          setTariffs(data.tariffs);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const updateMeta = <K extends keyof CopilotBillingMeta>(
    key: K,
    value: CopilotBillingMeta[K]
  ) => {
    onChangeBillingMeta?.({ ...billingMeta, [key]: value });
  };

  const recalcItem = (
    item: GroundedInvoiceItem,
    gstMode: GstMode
  ): GroundedInvoiceItem => {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const price = Math.max(0, Number(item.unitPrice) || 0);
    const effectiveRate = gstMode === "exempt" ? 0 : Math.max(0, Number(item.taxRate) || 0);
    const gross = round2(qty * price);

    let amount = gross;
    let taxAmount = 0;
    let total = gross;

    if (effectiveRate > 0) {
      if (gstMode === "include") {
        amount = round2(gross / (1 + effectiveRate / 100));
        taxAmount = round2(gross - amount);
        total = gross;
      } else {
        taxAmount = round2(gross * (effectiveRate / 100));
        total = round2(gross + taxAmount);
      }
    }

    return {
      ...item,
      quantity: qty,
      unitPrice: price,
      amount,
      taxAmount,
      total,
    };
  };

  const handleItemChange = (
    index: number,
    field: keyof GroundedInvoiceItem,
    value: string | number
  ) => {
    const updated = [...items];
    const next = { ...updated[index], [field]: value };
    updated[index] = recalcItem(next, billingMeta.gstMode);
    onChangeItems(updated);
  };

  const handleGstModeChange = (mode: GstMode) => {
    updateMeta("gstMode", mode);
    if (items.length > 0) {
      onChangeItems(items.map((it) => recalcItem(it, mode)));
    }
  };

  const handleRemoveItem = (index: number) => {
    onChangeItems(items.filter((_, idx) => idx !== index));
  };

  const handleAddItem = () => {
    const newItem: GroundedInvoiceItem = recalcItem(
      {
        id: crypto.randomUUID(),
        name: "Custom Clinical Service",
        quantity: 1,
        unitPrice: 200,
        amount: 200,
        taxRate: 0,
        taxAmount: 0,
        total: 200,
        priceSource: "DOCTOR_OVERRIDE",
        confidence: 1.0,
        matchScore: 1.0,
        needsReview: false,
      },
      billingMeta.gstMode
    );
    onChangeItems([...items, newItem]);
  };

  const handleAddTariff = (t: TariffOption) => {
    const unitPrice = Number(t.unitPrice) || 0;
    const taxRate = Number(t.gstRate) || 0;
    const item = recalcItem(
      {
        id: crypto.randomUUID(),
        name: t.name,
        quantity: 1,
        unitPrice,
        amount: unitPrice,
        taxRate,
        taxAmount: 0,
        total: unitPrice,
        tariffId: t.id,
        priceSource: "OFFICIAL_TARIFF",
        confidence: 1.0,
        matchScore: 1.0,
        needsReview: false,
      },
      billingMeta.gstMode
    );
    onChangeItems([...items, item]);
    setCatalogQuery("");
    setShowCatalogDropdown(false);
  };

  const handleAddConsultationChip = () => {
    if (items.some((i) => /consult|opd/i.test(i.name))) return;
    const consultationTariff = tariffs.find((t) => /consult|opd/i.test(t.name));
    if (consultationTariff) {
      handleAddTariff(consultationTariff);
      return;
    }
    const consultationItem: GroundedInvoiceItem = recalcItem(
      {
        id: crypto.randomUUID(),
        name: "General OPD Consultation",
        quantity: 1,
        unitPrice: 500,
        amount: 500,
        taxRate: 0,
        taxAmount: 0,
        total: 500,
        priceSource: "OFFICIAL_TARIFF",
        confidence: 1.0,
        matchScore: 1.0,
        needsReview: false,
      },
      billingMeta.gstMode
    );
    onChangeItems([consultationItem, ...items]);
  };

  const filteredTariffs = React.useMemo(() => {
    const q = catalogQuery.trim().toLowerCase();
    if (!q) return tariffs.slice(0, 8);
    return tariffs
      .filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          (t.category || "").toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [tariffs, catalogQuery]);

  const subtotal = round2(items.reduce((acc, it) => acc + (Number(it.amount) || 0), 0));
  const taxTotal = round2(items.reduce((acc, it) => acc + (Number(it.taxAmount) || 0), 0));
  const discount = Math.max(0, Number(billingMeta.discountTotal) || 0);
  const grandTotal = Math.max(0, round2(subtotal + taxTotal - discount));
  const hasConsultation = items.some((i) => /consult|opd/i.test(i.name));

  return (
    <Card className="border border-slate-200 shadow-2xs bg-white mb-4">
      <CardHeader className="py-2.5 px-4 border-b border-slate-100 bg-slate-50/60 flex flex-row flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Receipt className="h-4 w-4 text-[#2563EB]" />
          <CardTitle className="text-xs font-bold text-slate-800 tracking-wide uppercase">
            2. Billing &amp; OPD Invoice Draft
          </CardTitle>
          {invoiceNumber && (
            <Badge
              variant="outline"
              className="text-[10px] font-mono py-0 h-4 bg-slate-100 text-slate-600 border-slate-200"
            >
              {invoiceNumber}
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-2">
          {!hasConsultation && !readOnly && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleAddConsultationChip}
              className="h-7 text-[11px] gap-1 border-blue-200 bg-blue-50/50 text-[#2563EB] hover:bg-blue-100 cursor-pointer"
            >
              <Stethoscope className="h-3 w-3" />
              + Add OPD Consultation
            </Button>
          )}
          {!readOnly && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleAddItem}
              className="h-7 text-xs gap-1 border-slate-200 hover:border-[#2563EB] hover:text-[#2563EB] cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              Add Custom Item
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent className="p-4 space-y-4">
        {/* Top Row: Place of Supply, GST Mode, & Service Catalog Quick-Pick */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 bg-slate-50/70 border border-slate-200/80 rounded-xl p-3">
          <div className="md:col-span-4 space-y-1">
            <label className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
              <MapPin className="h-3 w-3 text-slate-400" />
              Place of Supply (GST)
            </label>
            <select
              value={billingMeta.placeOfSupply}
              onChange={(e) => updateMeta("placeOfSupply", e.target.value)}
              disabled={readOnly}
              className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800"
            >
              {INDIAN_STATES.map((s) => {
                const label = `${s.code} - ${s.name}`;
                return (
                  <option key={s.code} value={label}>
                    {label}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="md:col-span-3 space-y-1">
            <label className="text-[11px] font-semibold text-slate-600 block">
              GST Mode
            </label>
            <select
              value={billingMeta.gstMode}
              onChange={(e) => handleGstModeChange(e.target.value as GstMode)}
              disabled={readOnly}
              className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800"
            >
              <option value="exclude">Exclude GST (+Tax)</option>
              <option value="include">Include GST (MRP)</option>
              <option value="exempt">Exempt (0% GST)</option>
            </select>
          </div>

          <div className="md:col-span-5 space-y-1 relative">
            <label className="text-[11px] font-semibold text-slate-600 block">
              Service Catalog Quick-Pick
            </label>
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2 pointer-events-none" />
              <Input
                value={catalogQuery}
                onFocus={() => setShowCatalogDropdown(true)}
                onBlur={() => setTimeout(() => setShowCatalogDropdown(false), 180)}
                onChange={(e) => {
                  setCatalogQuery(e.target.value);
                  setShowCatalogDropdown(true);
                }}
                placeholder="Search hospital service tariff to add..."
                disabled={readOnly}
                className="h-8 text-xs pl-8 bg-white"
              />
            </div>
            {showCatalogDropdown && filteredTariffs.length > 0 && !readOnly && (
              <div className="absolute left-0 right-0 top-full mt-1 z-30 rounded-lg border border-slate-200 bg-white shadow-xl p-1 max-h-48 overflow-y-auto divide-y divide-slate-100">
                {filteredTariffs.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleAddTariff(t);
                    }}
                    className="w-full text-left px-2.5 py-1.5 hover:bg-blue-50 rounded text-xs flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">{t.name}</div>
                      {t.category && (
                        <div className="text-[10px] text-slate-500 uppercase">{t.category}</div>
                      )}
                    </div>
                    <span className="font-mono font-bold text-blue-700 shrink-0">
                      ₹{Number(t.unitPrice || 0).toFixed(0)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Line Items Table */}
        <div className="border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-600 text-[10px] uppercase font-bold border-b border-slate-200">
                <th className="py-2 px-3 w-8">#</th>
                <th className="py-2 px-3 min-w-[180px]">Service / Investigation / Procedure</th>
                <th className="py-2 px-2 w-16 text-center">Qty</th>
                <th className="py-2 px-2 w-24 text-right">Rate (₹)</th>
                <th className="py-2 px-2 w-16 text-right">GST %</th>
                <th className="py-2 px-2 w-24 text-center">Source</th>
                <th className="py-2 px-3 w-24 text-right">Total (₹)</th>
                {!readOnly && <th className="py-2 px-2 w-9 text-center"></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-slate-400 italic">
                    No billable items added yet. Use Service Catalog above or click &quot;+ Add Custom Item&quot;.
                  </td>
                </tr>
              ) : (
                items.map((it, idx) => (
                  <tr key={it.id || idx} className="hover:bg-slate-50/50">
                    <td className="py-2 px-3 text-slate-400 font-semibold">{idx + 1}</td>
                    <td className="py-2 px-3">
                      <Input
                        value={it.name}
                        onChange={(e) => handleItemChange(idx, "name", e.target.value)}
                        className="h-7 text-xs font-semibold text-slate-900 border-transparent hover:border-slate-300 focus:border-[#2563EB] bg-transparent p-1"
                        disabled={readOnly}
                      />
                    </td>
                    <td className="py-2 px-2 text-center">
                      <Input
                        type="number"
                        min={1}
                        value={it.quantity}
                        onChange={(e) =>
                          handleItemChange(idx, "quantity", parseInt(e.target.value, 10) || 1)
                        }
                        className="h-7 text-xs text-center border-slate-200 bg-white w-14 mx-auto"
                        disabled={readOnly}
                      />
                    </td>
                    <td className="py-2 px-2 text-right">
                      <Input
                        type="number"
                        step="0.01"
                        value={it.unitPrice}
                        onChange={(e) =>
                          handleItemChange(idx, "unitPrice", parseFloat(e.target.value) || 0)
                        }
                        className="h-7 text-xs text-right border-slate-200 bg-white w-24 ml-auto tabular-nums"
                        disabled={readOnly}
                      />
                    </td>
                    <td className="py-2 px-2 text-right">
                      <Input
                        type="number"
                        min={0}
                        max={28}
                        value={billingMeta.gstMode === "exempt" ? 0 : it.taxRate}
                        onChange={(e) =>
                          handleItemChange(idx, "taxRate", parseFloat(e.target.value) || 0)
                        }
                        className="h-7 text-xs text-right border-slate-200 bg-white w-14 ml-auto tabular-nums"
                        disabled={readOnly || billingMeta.gstMode === "exempt"}
                      />
                    </td>
                    <td className="py-2 px-2 text-center">
                      {it.priceSource === "OFFICIAL_TARIFF" ? (
                        <Badge
                          variant="outline"
                          className="text-[9px] font-semibold bg-blue-50 text-[#2563EB] border-blue-200 py-0 h-5"
                        >
                          Tariff
                        </Badge>
                      ) : (
                        <Badge
                          variant="outline"
                          className="text-[9px] font-semibold bg-amber-50 text-amber-800 border-amber-200 py-0 h-5"
                        >
                          Custom
                        </Badge>
                      )}
                    </td>
                    <td className="py-2 px-3 text-right font-bold text-slate-900 tabular-nums">
                      ₹{it.total.toFixed(2)}
                    </td>
                    {!readOnly && (
                      <td className="py-2 px-2 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(idx)}
                          className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Remove item"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Payment Options, Notes & Totals Summary */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 pt-1">
          <div className="md:col-span-7 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-slate-50/70 border border-slate-200/80 rounded-xl p-3">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
                  <Wallet className="h-3 w-3 text-slate-400" />
                  Payment Status
                </label>
                <select
                  value={billingMeta.paymentOption}
                  onChange={(e) =>
                    updateMeta(
                      "paymentOption",
                      e.target.value as CopilotBillingMeta["paymentOption"]
                    )
                  }
                  disabled={readOnly}
                  className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800"
                >
                  <option value="unpaid">Desk / Pending</option>
                  <option value="full">Full Payment</option>
                  <option value="partial">Partial Advance</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-600 block">
                  Payment Mode
                </label>
                <select
                  value={billingMeta.paymentMode}
                  onChange={(e) =>
                    updateMeta("paymentMode", e.target.value as PaymentMode)
                  }
                  disabled={readOnly || billingMeta.paymentOption === "unpaid"}
                  className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800"
                >
                  <option value="upi">UPI / QR</option>
                  <option value="cash">Cash</option>
                  <option value="card">Card</option>
                  <option value="netbanking">NetBanking</option>
                  <option value="insurance">Insurance / TPA</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-600 block">
                  Discount (₹)
                </label>
                <Input
                  type="number"
                  min={0}
                  value={billingMeta.discountTotal || ""}
                  onChange={(e) =>
                    updateMeta("discountTotal", parseFloat(e.target.value) || 0)
                  }
                  placeholder="0"
                  disabled={readOnly}
                  className="h-8 text-xs bg-white"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider block">
                Billing Desk Notes / Reference
              </label>
              <Input
                value={notes || ""}
                onChange={(e) => onChangeNotes?.(e.target.value)}
                placeholder="e.g. UTR ref, discount reason, or billing desk instructions"
                className="h-8 text-xs bg-slate-50/50"
                disabled={readOnly}
              />
            </div>
          </div>

          <div className="md:col-span-5 bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-xs space-y-1.5 self-end">
            <div className="flex justify-between text-slate-600">
              <span>Taxable Subtotal:</span>
              <span className="tabular-nums font-medium">₹{subtotal.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Tax (GST):</span>
              <span className="tabular-nums font-medium">₹{taxTotal.toFixed(2)}</span>
            </div>
            {discount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Discount:</span>
                <span className="tabular-nums font-medium">-₹{discount.toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between text-slate-900 font-bold border-t border-slate-200 pt-1.5 text-sm">
              <span>Grand Total:</span>
              <span className="tabular-nums text-[#2563EB]">₹{grandTotal.toFixed(2)}</span>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
