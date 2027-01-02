"use client";

import * as React from "react";
import Link from "next/link";
import { CheckCircle2, ExternalLink, IndianRupee, Loader2, Receipt } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useStaffAccess } from "@/hooks/useStaffAccess";

export interface PlanBillingInfo {
  billingStatus: string;
  packagePrice: string;
  invoiceId: string | null;
  invoiceBalanceDue?: string | null;
}

export interface PlanInvoice {
  id: string;
  invoiceNumber: string;
  status: string;
  grandTotal: string;
  amountPaid: string;
  balanceDue: string;
}

const PAYMENT_MODES = [
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "card", label: "Card" },
  { value: "netbanking", label: "Net banking" },
  { value: "insurance", label: "Insurance" },
] as const;

export function formatRupees(value: string | number | null | undefined): string {
  return `₹${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

/** One label and colour per billing state, shared by the plan cards and the plan popup. */
export function billingBadge(
  plan: PlanBillingInfo,
  balanceDue: string | null | undefined = plan.invoiceBalanceDue
): { label: string; className: string } {
  switch (plan.billingStatus) {
    case "PAID":
      return { label: "Paid in full", className: "bg-emerald-50 text-emerald-700 border-emerald-200" };
    case "PARTIALLY_PAID":
      return {
        label: `Part paid · ${formatRupees(balanceDue)} due`,
        className: "bg-amber-50 text-amber-800 border-amber-200",
      };
    case "INVOICED":
      return {
        label: `Unpaid · ${formatRupees(balanceDue)} due`,
        className: "bg-rose-50 text-rose-700 border-rose-200",
      };
    case "VOID":
      return { label: "Bill cancelled", className: "bg-slate-100 text-slate-600 border-slate-200" };
    default:
      return plan.invoiceId
        ? { label: "Draft bill", className: "bg-slate-100 text-slate-700 border-slate-300" }
        : { label: "Not billed", className: "bg-slate-100 text-slate-700 border-slate-300" };
  }
}

interface TherapyPlanBillingProps {
  carePlanId: string;
  plan: PlanBillingInfo;
  invoice: PlanInvoice | null;
  onChanged: (updatedInvoice?: PlanInvoice | null) => void;
}

export function TherapyPlanBilling({ carePlanId, plan, invoice, onChanged }: TherapyPlanBillingProps) {
  const { access } = useStaffAccess();
  // The server enforces this again; here it only hides actions that would be refused.
  const canBill = !access || access.role === "owner" || access.controls.canIssueInvoices === true;

  const [price, setPrice] = React.useState("");
  const [collecting, setCollecting] = React.useState(false);
  const [amount, setAmount] = React.useState("");
  const [mode, setMode] = React.useState<(typeof PAYMENT_MODES)[number]["value"]>("cash");
  const [reference, setReference] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  const planPrice = Number(plan.packagePrice || 0);
  const total = invoice ? Number(invoice.grandTotal || 0) : planPrice;
  const paid = invoice ? Number(invoice.amountPaid || 0) : 0;
  const balance = invoice ? Number(invoice.balanceDue || 0) : planPrice;
  const badge = billingBadge(plan, invoice?.balanceDue);
  const isOpen = invoice && (plan.billingStatus === "INVOICED" || plan.billingStatus === "PARTIALLY_PAID");
  const paidPct = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;

  const openCollect = (due: number) => {
    setAmount(due.toFixed(2));
    setReference("");
    setCollecting(true);
  };

  const createBill = async () => {
    const value = planPrice > 0 ? planPrice : Number(price);
    if (!Number.isFinite(value) || value <= 0) {
      toast.error("Enter the price of this therapy first.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/crm/care-plans/${encodeURIComponent(carePlanId)}/invoice`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ packagePrice: value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || "Failed to create the bill");
      toast.success(`Bill ${data.invoice.invoiceNumber} created.`);
      openCollect(Number(data.invoice.balanceDue || 0));
      onChanged(data.invoice as PlanInvoice);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create the bill");
    } finally {
      setSaving(false);
    }
  };

  const collectPayment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!invoice) return;
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0 || value > balance + 0.01) {
      toast.error(`Enter an amount between ₹1 and ${formatRupees(balance)}.`);
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/crm/invoices/${encodeURIComponent(invoice.id)}/payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: value,
          paymentMode: mode,
          transactionReference: reference.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || "Failed to record the payment");
      toast.success(`${formatRupees(value)} received. Receipt ${data.payment.receiptNumber}.`);
      setCollecting(false);
      onChanged(data.invoice as PlanInvoice);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to record the payment");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
          <IndianRupee className="h-3.5 w-3.5 text-[#2563EB]" />
          Payment
        </h3>
        <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.className}`}>
          {badge.label}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {[
          { label: invoice ? "Bill total" : "Therapy price", value: total, tone: "text-slate-900" },
          { label: "Paid", value: paid, tone: paid > 0 ? "text-emerald-700" : "text-slate-900" },
          {
            label: "Balance",
            value: balance,
            tone: balance > 0 && isOpen ? "text-rose-700" : "text-slate-900",
          },
        ].map((item) => (
          <div key={item.label}>
            <div className="text-[10px] font-semibold uppercase text-slate-500">{item.label}</div>
            <div className={`text-base font-bold tabular-nums ${item.tone}`}>
              {formatRupees(item.value)}
            </div>
          </div>
        ))}
      </div>

      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${paidPct}%` }} />
      </div>

      {invoice && planPrice > 0 && Math.abs(total - planPrice) > 0.01 && (
        <p className="text-[11px] text-slate-500">
          This bill differs from the therapy price of {formatRupees(planPrice)}, for example because
          it also has other items.
        </p>
      )}

      {collecting && isOpen && canBill ? (
        <form onSubmit={collectPayment} className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <label className="text-[11px] font-semibold text-slate-700">
              Amount (₹)
              <Input
                type="number"
                min={0.01}
                max={balance}
                step="0.01"
                autoFocus
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="mt-1 h-9 bg-white text-[13px]"
              />
            </label>
            <label className="text-[11px] font-semibold text-slate-700">
              Paid by
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as typeof mode)}
                className="mt-1 h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-[13px]"
              >
                {PAYMENT_MODES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-[11px] font-semibold text-slate-700">
              Reference (optional)
              <Input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                maxLength={120}
                placeholder="UPI / card ref."
                className="mt-1 h-9 bg-white text-[13px]"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setCollecting(false)} disabled={saving} className="h-8 text-xs">
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={saving} className="h-8 gap-1 text-xs bg-emerald-600 hover:bg-emerald-700 text-white">
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save Payment
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {invoice ? (
            <Link
              href={`/billing/invoices/${encodeURIComponent(invoice.id)}`}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline"
            >
              {invoice.status === "DRAFT" ? "Finish draft bill" : "View bill"} {invoice.invoiceNumber}
              <ExternalLink className="h-3 w-3" />
            </Link>
          ) : (
            <span className="text-[11px] text-slate-500">
              {canBill ? "No bill has been made for this therapy yet." : "Ask billing staff to make the bill."}
            </span>
          )}

          {canBill && isOpen && (
            <Button type="button" size="sm" onClick={() => openCollect(balance)} className="h-8 gap-1 text-xs bg-emerald-600 hover:bg-emerald-700 text-white">
              <IndianRupee className="h-3.5 w-3.5" />
              Collect Payment
            </Button>
          )}

          {canBill && !invoice && !plan.invoiceId && (
            <div className="flex items-center gap-2">
              {planPrice <= 0 && (
                <Input
                  type="number"
                  min={1}
                  step="0.01"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  aria-label="Therapy price in rupees"
                  placeholder="Price ₹"
                  className="h-8 w-28 text-xs"
                />
              )}
              <Button type="button" size="sm" onClick={() => void createBill()} disabled={saving} className="h-8 gap-1 text-xs bg-[#2563EB] hover:bg-blue-700 text-white">
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Receipt className="h-3.5 w-3.5" />}
                Create Bill
              </Button>
            </div>
          )}

          {plan.billingStatus === "PAID" && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              Nothing left to pay
            </span>
          )}
        </div>
      )}
    </section>
  );
}
