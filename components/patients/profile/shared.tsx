"use client";

import * as React from "react";
import Link from "next/link";
import { MoreHorizontal, type LucideIcon } from "lucide-react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { PatientDocumentSelection } from "@/components/patients/PatientDocumentModal";
import type { CareBillingStatus } from "@/lib/patients/medicine-billing";
import { cn } from "@/lib/utils";
import { formatCurrencyINR } from "@/utils/formatting";

export type ProfileTab = "overview" | "visits" | "medicines" | "bills" | "documents" | "forms";

/** What the tabs can ask the page to do with a record. */
export interface RecordHandlers {
  open: (doc: PatientDocumentSelection, mode?: "view" | "edit") => void;
  print: (doc: PatientDocumentSelection) => void;
  send: (doc: PatientDocumentSelection) => void;
}

export const money = (value: string | number | null | undefined) =>
  formatCurrencyINR(Number(value ?? 0));

/** "02 Jan 2027", from a calendar day or a moment in time. */
export function shortDate(value: string | null | undefined): string {
  if (!value) return "—";
  const day = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = new Date(day ? `${value}T12:00:00+05:30` : value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

export const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

const BILL_STATUS: Record<
  CareBillingStatus,
  { label: string; variant: BadgeProps["variant"]; title: string }
> = {
  NOT_BILLED: { label: "Not billed", variant: "warning", title: "Not on any bill yet" },
  DRAFT_BILL: { label: "Draft bill", variant: "secondary", title: "On a draft bill that is not issued" },
  BILLED: { label: "Billed", variant: "info", title: "On an issued bill that is not fully paid" },
  PAID: { label: "Paid", variant: "success", title: "On a bill that is fully paid" },
  NOT_LINKED: {
    label: "Not linked",
    variant: "outline",
    title: "Prescribed before medicines were linked to bills, so check the bills by hand",
  },
};

export function BillStatusBadge({
  bill,
}: {
  bill: { status: CareBillingStatus; invoiceNumber: string | null } | null;
}) {
  if (!bill) return null;
  const { label, variant, title } = BILL_STATUS[bill.status];
  return (
    <span className="inline-flex flex-col items-start gap-0.5" title={title}>
      <Badge variant={variant} className="whitespace-nowrap">
        {label}
      </Badge>
      {bill.invoiceNumber && (
        <span className="font-mono text-[11px] text-slate-500">{bill.invoiceNumber}</span>
      )}
    </span>
  );
}

const RECORD_STATUS: Record<string, { label: string; variant: BadgeProps["variant"] }> = {
  FINALIZED: { label: "Finalized", variant: "success" },
  APPROVED: { label: "Approved", variant: "success" },
  PAID: { label: "Paid", variant: "success" },
  completed: { label: "Completed", variant: "success" },
  ISSUED: { label: "Issued", variant: "info" },
  scheduled: { label: "Scheduled", variant: "info" },
  arrived: { label: "Arrived", variant: "info" },
  in_consultation: { label: "In consultation", variant: "info" },
  DRAFT: { label: "Draft", variant: "warning" },
  pending_approval: { label: "Waiting for approval", variant: "warning" },
  VOID: { label: "Cancelled", variant: "destructive" },
  cancelled: { label: "Cancelled", variant: "destructive" },
  no_show: { label: "Did not come", variant: "destructive" },
};

export function RecordStatusBadge({ status }: { status: string }) {
  const known = RECORD_STATUS[status];
  return (
    <Badge variant={known?.variant ?? "secondary"} className="whitespace-nowrap">
      {known?.label ?? status.replaceAll("_", " ")}
    </Badge>
  );
}

/** The state of a bill in one word that a cashier would use. */
export function InvoiceStatusBadge({
  invoice,
}: {
  invoice: { status: string; paymentStatus?: string; balanceDue?: string | number };
}) {
  if (invoice.status === "DRAFT" || invoice.status === "VOID") {
    return <RecordStatusBadge status={invoice.status} />;
  }
  if (invoice.paymentStatus === "refunded") return <Badge variant="secondary">Refunded</Badge>;
  if (Number(invoice.balanceDue ?? 0) <= 0) return <Badge variant="success">Paid</Badge>;
  return invoice.paymentStatus === "partially_paid" ? (
    <Badge variant="warning">Part paid</Badge>
  ) : (
    <Badge variant="destructive">Unpaid</Badge>
  );
}

export function Panel({
  title,
  hint,
  action,
  children,
  className,
}: {
  title: React.ReactNode;
  hint?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("overflow-hidden rounded-xl border border-slate-200 bg-white", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5">
        <div className="min-w-0">
          <h2 className="text-[13px] font-semibold text-slate-900">{title}</h2>
          {hint && <p className="text-xs text-slate-500">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  text,
  action,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-1.5 px-4 py-10 text-center">
      <Icon className="h-6 w-6 text-slate-400" aria-hidden />
      <p className="text-[13px] font-semibold text-slate-800">{title}</p>
      <p className="max-w-sm text-xs text-slate-500">{text}</p>
      {action && <div className="pt-1.5">{action}</div>}
    </div>
  );
}

/** A row of choices where exactly one is on, for filtering a list. */
export function FilterChips<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Array<{ id: T; label: string; count?: number }>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
          className={cn(
            "inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 max-md:min-h-11",
            value === option.id
              ? "border-blue-600 bg-blue-50 text-blue-800"
              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
          )}
        >
          {option.label}
          {option.count !== undefined && <span className="tabular-nums opacity-75">{option.count}</span>}
        </button>
      ))}
    </div>
  );
}

export interface MenuAction {
  label: string;
  icon: LucideIcon;
  onSelect?: () => void;
  href?: string;
  isHidden?: boolean;
  isDanger?: boolean;
}

/** Everything that is not the main action of a record or page. */
export function MoreMenu({
  label,
  actions,
  text,
  size = "icon-sm",
}: {
  label: string;
  actions: MenuAction[];
  text?: string;
  size?: "icon-sm" | "sm";
}) {
  const shown = actions.filter((action) => !action.isHidden);
  if (shown.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size={size}
          aria-label={label}
          className={cn("max-md:h-11", size === "icon-sm" && "max-md:w-11")}
        >
          <MoreHorizontal />
          {text}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        {shown.map(({ label: name, icon: Icon, onSelect, href, isDanger }) => {
          const content = (
            <>
              <Icon className="h-3.5 w-3.5 shrink-0 text-slate-500" />
              {name}
            </>
          );
          const className = cn("max-md:min-h-11", isDanger && "text-rose-700 focus:bg-rose-50 focus:text-rose-800");
          return href ? (
            <DropdownMenuItem key={name} asChild className={className}>
              <Link href={href}>{content}</Link>
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem key={name} onSelect={onSelect} className={className}>
              {content}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
