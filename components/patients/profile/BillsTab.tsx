"use client";

import * as React from "react";
import Link from "next/link";
import { Eye, FilePen, IndianRupee, Lock, Printer, Receipt, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PatientInvoiceRecord } from "@/components/patients/PatientDocumentModal";
import {
  EmptyState,
  FilterChips,
  InvoiceStatusBadge,
  MoreMenu,
  Panel,
  money,
  plural,
  shortDate,
  type RecordHandlers,
} from "@/components/patients/profile/shared";
import type { PatientCareSummary } from "@/lib/patients/care-summary";
import { visitBillHref, visitUnbilled, type PatientVisit } from "@/lib/patients/visits";
import { cn } from "@/lib/utils";

type Filter = "all" | "due" | "paid" | "draft";

const isIssued = (inv: PatientInvoiceRecord) => inv.status === "ISSUED" || inv.status === "PAID";
const dueOf = (inv: PatientInvoiceRecord) => (isIssued(inv) ? Number(inv.balanceDue ?? 0) : 0);

function itemNames(inv: PatientInvoiceRecord): string {
  const names = (inv.items || inv.itemsJson || []).map(
    (item) => item.description || item.tariffName || item.name || "Service"
  );
  return names.length > 2 ? `${names.slice(0, 2).join(", ")} +${names.length - 2} more` : names.join(", ");
}

export function BillsTab({
  patientId,
  invoices,
  visits,
  care,
  canBill,
  handlers,
}: {
  patientId: string;
  invoices: PatientInvoiceRecord[];
  visits: PatientVisit[];
  care: PatientCareSummary;
  canBill: boolean;
  handlers: RecordHandlers;
}) {
  const [filter, setFilter] = React.useState<Filter>("all");
  if (!care.money) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white">
        <EmptyState
          icon={Lock}
          title="Bills are hidden for your role"
          text="Ask the clinic owner if you need to see this patient's bills."
        />
      </div>
    );
  }

  const matches: Record<Filter, (inv: PatientInvoiceRecord) => boolean> = {
    all: () => true,
    due: (inv) => dueOf(inv) > 0,
    paid: (inv) => isIssued(inv) && dueOf(inv) <= 0,
    draft: (inv) => inv.status === "DRAFT",
  };
  const shown = invoices.filter(matches[filter]);
  const waiting = visits
    .map((visit) => ({ visit, open: visitUnbilled(visit, care) }))
    .filter(({ open }) => open.medicines.length + open.tests.length + open.therapies.length > 0);
  const totals = [
    { label: "Total billed", value: care.money.billed, tone: "text-slate-900" },
    { label: "Paid", value: care.money.paid, tone: "text-emerald-700" },
    {
      label: "Balance due",
      value: care.money.balanceDue,
      tone: care.money.balanceDue > 0 ? "text-rose-700" : "text-slate-900",
    },
  ];

  return (
    <div className="space-y-3.5">
      <dl className="grid grid-cols-1 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        {totals.map((total) => (
          <div key={total.label} className="flex items-baseline justify-between gap-2 px-4 py-3 sm:block">
            <dt className="text-xs font-medium text-slate-600">{total.label}</dt>
            <dd className={cn("text-lg font-bold tabular-nums", total.tone)}>{money(total.value)}</dd>
          </div>
        ))}
      </dl>

      {waiting.length > 0 && (
        <Panel title="Not billed yet" hint="Prescribed or ordered by the doctor, but not on any bill">
          <ul className="divide-y divide-slate-100">
            {waiting.map(({ visit, open }) => (
              <li key={visit.key} className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-slate-900">
                    {[...open.medicines, ...open.tests, ...open.therapies].map((item) => item.name).join(", ")}
                  </p>
                  <p className="text-xs text-slate-500">
                    {[
                      `Visit of ${shortDate(visit.date)}`,
                      open.medicines.length > 0 && plural(open.medicines.length, "medicine"),
                      open.tests.length > 0 && plural(open.tests.length, "test"),
                      open.therapies.length > 0 && plural(open.therapies.length, "therapy", "therapies"),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                {canBill && (
                  <Button size="sm" asChild className="max-md:h-11">
                    <Link href={visitBillHref(patientId, visit, care)}>
                      <Receipt />
                      Create bill
                    </Link>
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel
        title="Bills"
        action={
          invoices.length > 0 && (
            <FilterChips
              label="Show bills"
              value={filter}
              onChange={setFilter}
              options={[
                { id: "all", label: "All", count: invoices.length },
                { id: "due", label: "Due", count: invoices.filter(matches.due).length },
                { id: "paid", label: "Paid", count: invoices.filter(matches.paid).length },
                { id: "draft", label: "Drafts", count: invoices.filter(matches.draft).length },
              ]}
            />
          )
        }
      >
        {shown.length === 0 ? (
          <EmptyState
            icon={Receipt}
            title={invoices.length === 0 ? "No bills yet" : "No bills here"}
            text={
              invoices.length === 0
                ? "Bills of this patient appear here with what is paid and what is due."
                : "Choose All to see every bill of this patient."
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th scope="col" className="px-4 py-2">Bill</th>
                  <th scope="col" className="px-4 py-2">Items</th>
                  <th scope="col" className="px-4 py-2">Status</th>
                  <th scope="col" className="px-4 py-2 text-right">Total</th>
                  <th scope="col" className="px-4 py-2 text-right">Due</th>
                  <th scope="col" className="px-4 py-2"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {shown.map((inv) => {
                  const doc = { type: "invoice" as const, data: inv };
                  const due = dueOf(inv);
                  const isDraft = inv.status === "DRAFT";
                  return (
                    <tr key={inv.id}>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <button
                          type="button"
                          onClick={() => handlers.open(doc)}
                          className="cursor-pointer rounded font-mono text-[13px] font-semibold text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                        >
                          {inv.invoiceNumber}
                        </button>
                        <p className="tabular-nums text-slate-500">{shortDate(inv.createdAt)}</p>
                      </td>
                      <td className="max-w-64 px-4 py-2.5 text-slate-700">{itemNames(inv) || "—"}</td>
                      <td className="px-4 py-2.5"><InvoiceStatusBadge invoice={inv} /></td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                        {money(inv.grandTotal ?? inv.totalAmount)}
                      </td>
                      <td className={cn("px-4 py-2.5 text-right tabular-nums", due > 0 ? "font-bold text-rose-700" : "text-slate-500")}>
                        {isIssued(inv) ? money(due) : "—"}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center justify-end gap-1.5">
                          {canBill && due > 0 && (
                            <Button size="sm" variant="outline" asChild className="max-md:h-11">
                              <Link href={`/billing/invoices/${inv.id}`}>
                                <IndianRupee />
                                Collect payment
                              </Link>
                            </Button>
                          )}
                          {canBill && isDraft && (
                            <Button size="sm" variant="outline" asChild className="max-md:h-11">
                              <Link href={`/billing?draft=${inv.id}`}>
                                <FilePen />
                                Continue draft
                              </Link>
                            </Button>
                          )}
                          <MoreMenu
                            label={`More actions for bill ${inv.invoiceNumber}`}
                            actions={[
                              { label: "View", icon: Eye, onSelect: () => handlers.open(doc) },
                              { label: "Print", icon: Printer, onSelect: () => handlers.print(doc), isHidden: isDraft },
                              { label: "Send on WhatsApp", icon: Send, onSelect: () => handlers.send(doc), isHidden: isDraft },
                            ]}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
