"use client";

import * as React from "react";
import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Receipt,
  Plus,
  Search,
  Filter,
  Wallet,
  ArrowDownCircle,
  Lock,
  Printer,
  CheckCircle2,
  AlertTriangle,
  BookOpen,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { InvoiceBuilder } from "@/components/billing/InvoiceBuilder";
import { ThermalReceiptModal } from "@/components/billing/ThermalReceiptModal";
import { useClinicalStore, clinicalStore } from "@/services/clinical-store";
import { formatCurrencyINR, formatClinicalDate } from "@/utils/formatting";
import type { Invoice } from "@/types/hms";

function BillingPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const patientIdParam = searchParams.get("patientId") || "";
  const appointmentIdParam = searchParams.get("appointmentId") || "";
  const doctorIdParam = searchParams.get("doctorId") || "";
  const tabParam = searchParams.get("tab") || "";

  const store = useClinicalStore();
  const [activeTab, setActiveTab] = React.useState(
    tabParam === "history" || tabParam === "drawer" ? tabParam : "create"
  );
  const [search, setSearch] = React.useState("");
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
      setPrefillPatient(null);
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

  const [selectedInvoiceForThermal, setSelectedInvoiceForThermal] = React.useState<Invoice | null>(null);
  const [thermalOpen, setThermalOpen] = React.useState(false);

  // Cashier Drawer Drop Dialog state
  const [dropAmount, setDropAmount] = React.useState<number>(5000);
  const [dropReason, setDropReason] = React.useState("Routine vault drop");
  const [countedCash, setCountedCash] = React.useState<number>(8640);

  const drawer = store.cashierShift;
  const [invoicesList, setInvoicesList] = React.useState<Invoice[]>([]);

  const loadDbInvoices = React.useCallback(async () => {
    try {
      const res = await fetch("/api/crm/invoices?limit=100");
      const data = await res.json();
      if (res.ok && data?.success && Array.isArray(data.invoices)) {
        setInvoicesList(
          data.invoices.map((inv: Record<string, unknown>) => ({
            id: String(inv.id),
            invoiceNumber: String(inv.invoiceNumber || ""),
            organizationId: String(inv.organizationId || ""),
            branchId: String(inv.branchId || ""),
            patientId: String(inv.patientId || ""),
            patientName: String(inv.patientName || "Patient"),
            patientPhone: String(inv.patientPhone || ""),
            invoiceType: "opd",
            items: Array.isArray(inv.itemsJson) ? (inv.itemsJson as Invoice["items"]) : [],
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
            paymentMode: (String(inv.paymentMode || "cash") as Invoice["paymentMode"]),
            createdAt: String(inv.createdAt || new Date().toISOString()),
          }))
        );
      }
    } catch {
      // ignore
    }
  }, []);

  React.useEffect(() => {
    void loadDbInvoices();
  }, [loadDbInvoices]);

  const [markingPaidId, setMarkingPaidId] = React.useState<string | null>(null);

  const handleMarkFullyPaid = async (inv: Invoice) => {
    const due = Number(inv.balanceDue || inv.grandTotal - inv.amountPaid);
    if (due <= 0) return;
    setMarkingPaidId(inv.id);
    try {
      // Ensure issued before recording payment
      await fetch(`/api/crm/invoices/${inv.id}/issue`, { method: "POST" }).catch(() => null);
      const res = await fetch(`/api/crm/invoices/${inv.id}/payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: due,
          paymentMode: inv.paymentMode || "cash",
          isAdvance: false,
        }),
      });
      if (res.ok) {
        await loadDbInvoices();
      }
    } finally {
      setMarkingPaidId(null);
    }
  };

  const handleOpenThermal = (inv: Invoice) => {
    setSelectedInvoiceForThermal(inv);
    setThermalOpen(true);
  };

  const handleRecordDrop = () => {
    if (dropAmount <= 0) return;
    clinicalStore.recordCashDrop(dropAmount, dropReason);
    alert(`Safe cash drop of ₹${dropAmount} recorded in shift log!`);
  };

  const handleCloseShift = () => {
    const confirmClose = confirm(
      `Close shift drawer for ${drawer.cashierName}? Counted: ₹${countedCash}, Expected: ₹${drawer.expectedCashTotal}`
    );
    if (confirmClose) {
      clinicalStore.closeCashierShift(countedCash);
      alert("Shift drawer reconciled and closed successfully.");
    }
  };

  const filteredInvoices = invoicesList.filter(
    (inv) =>
      inv.invoiceNumber.toLowerCase().includes(search.toLowerCase()) ||
      inv.patientName.toLowerCase().includes(search.toLowerCase()) ||
      inv.paymentMode.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Billing & Invoicing</h1>
          <p className="text-xs text-slate-500">
            OPD & IPD invoices, thermal POS receipts, GST breakdowns, and cashier shift drawer
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList>
              <TabsTrigger value="create">New Invoice</TabsTrigger>
              <TabsTrigger value="history">Invoice Register ({invoicesList.length})</TabsTrigger>
              <TabsTrigger value="drawer">Cashier Shift Drawer</TabsTrigger>
            </TabsList>
          </Tabs>

          <Button
            variant="outline"
            size="sm"
            onClick={() => router.push("/settings/catalog")}
            className="text-xs gap-1.5 h-8 font-medium text-slate-700 hover:text-blue-600"
            title="Browse and manage service tariffs & medicine prices"
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Tariff Catalog</span>
          </Button>
        </div>
      </div>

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
          onInvoiceCreated={() => void loadDbInvoices()}
        />
      ) : activeTab === "history" ? (
        <Card className="border-slate-200">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-base font-bold text-slate-900">Hospital Invoices Register</CardTitle>
              <p className="text-xs text-slate-500">All billed outpatient and inpatient tax invoices</p>
            </div>

            <div className="relative max-w-xs">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search invoice #, patient..."
                className="pl-9 h-8 text-xs"
              />
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Invoice #</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Patient</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Payment Mode</TableHead>
                  <TableHead className="text-right">Total (₹)</TableHead>
                  <TableHead className="text-right">Paid (₹)</TableHead>
                  <TableHead className="text-right">Due (₹)</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredInvoices.map((inv) => (
                  <TableRow key={inv.id}>
                    <TableCell className="font-mono font-bold text-[#2563EB] text-xs">
                      <button
                        type="button"
                        onClick={() => router.push(`/billing/invoices/${inv.id}`)}
                        className="hover:underline cursor-pointer"
                      >
                        {inv.invoiceNumber}
                      </button>
                    </TableCell>
                    <TableCell className="text-xs text-slate-500">{formatClinicalDate(inv.createdAt)}</TableCell>
                    <TableCell className="font-semibold text-slate-900 text-xs">{inv.patientName}</TableCell>
                    <TableCell className="uppercase text-xs font-mono">{inv.invoiceType}</TableCell>
                    <TableCell className="text-xs font-medium text-slate-600 uppercase">{inv.paymentMode}</TableCell>
                    <TableCell className="text-right font-bold text-slate-900 text-xs tabular-nums">
                      {formatCurrencyINR(inv.grandTotal)}
                    </TableCell>
                    <TableCell className="text-right text-emerald-600 font-bold text-xs tabular-nums">
                      {formatCurrencyINR(inv.amountPaid)}
                    </TableCell>
                    <TableCell className="text-right text-amber-700 font-semibold text-xs tabular-nums">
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
                            disabled={markingPaidId === inv.id}
                            onClick={() => handleMarkFullyPaid(inv)}
                            className="h-7 text-[11px] gap-1 border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            {markingPaidId === inv.id ? "Saving..." : "Mark Paid"}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => router.push(`/billing/invoices/${inv.id}`)}
                          className="h-7 text-xs gap-1 border-blue-200 text-blue-700 hover:bg-blue-50 cursor-pointer"
                        >
                          View
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleOpenThermal(inv)}
                          className="h-7 text-xs gap-1 border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
                          title="Print A4 Tax Invoice or 80mm Thermal Receipt"
                        >
                          <Printer className="h-3 w-3 text-blue-600" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : (
        /* Tab 3: Live Collections Summary from PostgreSQL */
        <div className="space-y-4">
          {(() => {
            const totalBilled = invoicesList.reduce((sum, i) => sum + i.grandTotal, 0);
            const totalCollected = invoicesList.reduce((sum, i) => sum + i.amountPaid, 0);
            const totalDue = invoicesList.reduce((sum, i) => sum + i.balanceDue, 0);
            const cashCollected = invoicesList
              .filter((i) => i.paymentMode === "cash")
              .reduce((sum, i) => sum + i.amountPaid, 0);
            const digitalCollected = invoicesList
              .filter((i) => i.paymentMode !== "cash")
              .reduce((sum, i) => sum + i.amountPaid, 0);
            return (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card className="border-slate-200">
                  <CardContent className="p-4">
                    <span className="text-xs font-semibold text-slate-500">Total Billed</span>
                    <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                      {formatCurrencyINR(totalBilled)}
                    </div>
                    <span className="text-[10px] text-slate-400">{invoicesList.length} invoices</span>
                  </CardContent>
                </Card>

                <Card className="border-slate-200">
                  <CardContent className="p-4">
                    <span className="text-xs font-semibold text-slate-500">Cash Collected</span>
                    <div className="text-2xl font-bold text-emerald-600 mt-1 tabular-nums">
                      {formatCurrencyINR(cashCollected)}
                    </div>
                    <span className="text-[10px] text-slate-400">PostgreSQL verified</span>
                  </CardContent>
                </Card>

                <Card className="border-slate-200">
                  <CardContent className="p-4">
                    <span className="text-xs font-semibold text-slate-500">Digital (UPI / Card)</span>
                    <div className="text-2xl font-bold text-blue-600 mt-1 tabular-nums">
                      {formatCurrencyINR(digitalCollected)}
                    </div>
                    <span className="text-[10px] text-slate-400">Total Collected: {formatCurrencyINR(totalCollected)}</span>
                  </CardContent>
                </Card>

                <Card className="border-slate-200">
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

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Record Mid-Shift Safe Drop */}
            <Card className="border-slate-200">
              <CardHeader>
                <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <ArrowDownCircle className="h-4 w-4 text-amber-500" />
                  Mid-Shift Safe Cash Drop
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div>
                  <label className="text-xs font-medium text-slate-700 block mb-1">Drop Amount (₹)</label>
                  <Input
                    type="number"
                    value={dropAmount}
                    onChange={(e) => setDropAmount(parseFloat(e.target.value) || 0)}
                    className="font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-700 block mb-1">Reason / Destination</label>
                  <Input
                    value={dropReason}
                    onChange={(e) => setDropReason(e.target.value)}
                  />
                </div>
                <Button
                  onClick={handleRecordDrop}
                  className="bg-amber-600 hover:bg-amber-700 text-xs w-full font-bold"
                >
                  Record Cash Drop
                </Button>
              </CardContent>
            </Card>

            {/* Shift Closing & Count Reconciliation */}
            <Card className="border-slate-200">
              <CardHeader>
                <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Lock className="h-4 w-4 text-purple-600" />
                  Shift Handover & Reconciliation
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div>
                  <label className="text-xs font-medium text-slate-700 block mb-1">Physical Cash Counted (₹)</label>
                  <Input
                    type="number"
                    value={countedCash}
                    onChange={(e) => setCountedCash(parseFloat(e.target.value) || 0)}
                    className="font-mono font-bold text-base"
                  />
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-500">System Expected Cash:</span>
                    <span className="font-bold">{formatCurrencyINR(drawer.expectedCashTotal)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Variance (Over/Short):</span>
                    <span className={`font-bold ${countedCash - drawer.expectedCashTotal === 0 ? "text-emerald-600" : "text-rose-600"}`}>
                      {formatCurrencyINR(countedCash - drawer.expectedCashTotal)}
                    </span>
                  </div>
                </div>

                <Button
                  onClick={handleCloseShift}
                  disabled={drawer.status === "closed"}
                  className="bg-slate-900 hover:bg-slate-800 text-white text-xs w-full font-bold"
                >
                  {drawer.status === "closed" ? "Shift Drawer Closed" : "Reconcile & Close Cashier Shift"}
                </Button>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* 80mm ESC/POS Thermal Receipt Modal */}
      <ThermalReceiptModal
        open={thermalOpen}
        onOpenChange={setThermalOpen}
        invoice={selectedInvoiceForThermal}
      />
    </div>
  );
}

export default function BillingPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-xs text-slate-500">
          Loading Billing &amp; Invoicing...
        </div>
      }
    >
      <BillingPageContent />
    </Suspense>
  );
}
