"use client";

import * as React from "react";
import Link from "next/link";
import {
  Calendar,
  ChevronRight,
  Dumbbell,
  Eye,
  FileText,
  FlaskConical,
  Pencil,
  Pill,
  Printer,
  Receipt,
  Send,
  Stethoscope,
  Ticket,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  BillStatusBadge,
  EmptyState,
  InvoiceStatusBadge,
  MoreMenu,
  RecordStatusBadge,
  money,
  plural,
  shortDate,
  type RecordHandlers,
} from "@/components/patients/profile/shared";
import { VisitJourney } from "@/components/patients/profile/VisitJourney";
import type { PatientDocumentSelection } from "@/components/patients/PatientDocumentModal";
import type { PatientCareSummary } from "@/lib/patients/care-summary";
import { visitBillHref, visitJourney, visitUnbilled, type PatientVisit } from "@/lib/patients/visits";
import { OPD_WORKUP_META } from "@/lib/validations/opd-workup";

const FIRST_VISITS = 10;

/** One record of a visit: the whole line opens it, the rest is in the menu. */
function RecordRow({
  icon: Icon,
  title,
  detail,
  status,
  doc,
  canEdit,
  handlers,
}: {
  icon: LucideIcon;
  title: string;
  detail: string;
  status: React.ReactNode;
  doc: PatientDocumentSelection;
  canEdit: boolean;
  handlers: RecordHandlers;
}) {
  return (
    <li className="flex items-center gap-2 pr-3 hover:bg-slate-50">
      <button
        type="button"
        onClick={() => handlers.open(doc)}
        className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5 py-2 pl-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
      >
        <Icon className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-semibold text-slate-900">{title}</span>
          {detail && <span className="block truncate text-xs text-slate-500">{detail}</span>}
        </span>
        {status}
        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 max-sm:hidden" aria-hidden />
      </button>
      <MoreMenu
        label={`More actions for ${title}`}
        actions={[
          { label: "View", icon: Eye, onSelect: () => handlers.open(doc) },
          { label: "Edit", icon: Pencil, onSelect: () => handlers.open(doc, "edit"), isHidden: !canEdit },
          { label: "Print", icon: Printer, onSelect: () => handlers.print(doc) },
          { label: "Send on WhatsApp", icon: Send, onSelect: () => handlers.send(doc) },
        ]}
      />
    </li>
  );
}

export function VisitCard({
  patientId,
  visit,
  care,
  canBill,
  handlers,
}: {
  patientId: string;
  visit: PatientVisit;
  care: PatientCareSummary;
  canBill: boolean;
  handlers: RecordHandlers;
}) {
  const { appointment } = visit;
  const steps = visitJourney(visit, care, money);
  const open = visitUnbilled(visit, care);
  const openCount = open.medicines.length + open.tests.length + open.therapies.length;
  const reason =
    appointment?.chiefComplaints || visit.workups.flatMap((w) => w.chiefComplaints ?? []).join(", ");
  const apptDoc = appointment ? { type: "appointment" as const, data: appointment } : null;

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-start justify-between gap-2.5 px-4 py-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[13px] font-semibold tabular-nums text-slate-900">
              {shortDate(visit.date)}
              {appointment?.timeSlot && ` · ${appointment.timeSlot}`}
            </h3>
            {appointment ? (
              <RecordStatusBadge status={appointment.status} />
            ) : (
              <span className="text-xs text-slate-500">Saved without an appointment</span>
            )}
          </div>
          <p className="text-xs text-slate-500">
            {[
              appointment?.doctorName || visit.workups[0]?.doctorName || visit.prescriptions[0]?.doctorName,
              appointment?.branchName || appointment?.branchCode,
              appointment?.sessionNumber && appointment.totalSessions
                ? `Session ${appointment.sessionNumber} of ${appointment.totalSessions}`
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {reason && <p className="mt-1 text-xs text-slate-700">{reason}</p>}
        </div>
        <div className="flex items-center gap-1.5">
          {canBill && openCount > 0 && (
            <Button size="sm" asChild className="max-md:h-11">
              <Link href={visitBillHref(patientId, visit, care)}>
                <Receipt />
                Bill {plural(openCount, "item")}
              </Link>
            </Button>
          )}
          {apptDoc && appointment && (
            <MoreMenu
              label={`More actions for the visit of ${shortDate(visit.date)}`}
              actions={[
                { label: "Visit details", icon: Eye, onSelect: () => handlers.open(apptDoc) },
                {
                  label: "Open in OPD",
                  icon: Stethoscope,
                  href: `/opd?patientId=${patientId}&appointmentId=${appointment.id}`,
                },
                { label: "Edit visit", icon: Pencil, onSelect: () => handlers.open(apptDoc, "edit") },
                { label: "Print appointment slip", icon: Ticket, onSelect: () => handlers.print(apptDoc) },
                { label: "Send on WhatsApp", icon: Send, onSelect: () => handlers.send(apptDoc) },
              ]}
            />
          )}
        </div>
      </div>

      {steps.length > 0 && (
        <div className="border-t border-slate-100 px-4 py-3">
          <VisitJourney steps={steps} />
        </div>
      )}

      <ul className="divide-y divide-slate-100 border-t border-slate-200 empty:hidden">
        {visit.workups.map((w) => (
          <RecordRow
            key={w.id}
            icon={FileText}
            title={OPD_WORKUP_META[w.workupReason]?.label || w.workupReason}
            detail={
              (w.diagnoses ?? []).map((d) => d.description).filter(Boolean).join(", ") ||
              w.consultationNumber ||
              ""
            }
            status={<RecordStatusBadge status={w.status} />}
            doc={{ type: "workup", data: w }}
            canEdit
            handlers={handlers}
          />
        ))}
        {visit.prescriptions.map((rx) => (
          <RecordRow
            key={rx.id}
            icon={Pill}
            title="Prescription"
            detail={
              (rx.itemsJson ?? []).map((m) => m.brandName || m.genericName).filter(Boolean).join(", ") ||
              "No medicines"
            }
            status={<RecordStatusBadge status={rx.status} />}
            doc={{ type: "prescription", data: rx }}
            canEdit={rx.status !== "APPROVED"}
            handlers={handlers}
          />
        ))}
        {visit.tests.map((test) => (
          <li key={test.id} className="flex min-h-11 items-center gap-2.5 px-4 py-2">
            <FlaskConical className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-900">
              {test.name}
              <span className="ml-2 text-xs font-normal text-slate-500">
                {test.isCancelled ? "Test, no longer needed" : "Test"}
              </span>
            </span>
            {!test.isCancelled && <BillStatusBadge bill={test.bill} />}
          </li>
        ))}
        {visit.therapies.map((plan) => (
          <li key={plan.id} className="flex min-h-11 items-center gap-2.5 px-4 py-2">
            <Dumbbell className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-900">
              {plan.name}
              <span className="ml-2 text-xs font-normal text-slate-500">
                {plan.isWithdrawn
                  ? "Therapy, no longer needed"
                  : plan.sessions > 0
                    ? `Therapy, ${plan.completedSessions} of ${plan.sessions} sessions done`
                    : "Therapy"}
              </span>
            </span>
            {!plan.isWithdrawn && <BillStatusBadge bill={plan.bill} />}
          </li>
        ))}
        {visit.invoices.map((inv) => (
          <RecordRow
            key={inv.id}
            icon={Receipt}
            title={`Bill ${inv.invoiceNumber}`}
            detail={
              Number(inv.balanceDue ?? 0) > 0 && inv.status !== "DRAFT" && inv.status !== "VOID"
                ? `${money(inv.grandTotal)}, ${money(inv.balanceDue)} due`
                : money(inv.grandTotal)
            }
            status={<InvoiceStatusBadge invoice={inv} />}
            doc={{ type: "invoice", data: inv }}
            canEdit={false}
            handlers={handlers}
          />
        ))}
      </ul>
    </section>
  );
}

export function VisitsTab({
  patientId,
  visits,
  today,
  care,
  canBill,
  handlers,
  onBook,
}: {
  patientId: string;
  visits: PatientVisit[];
  today: string;
  care: PatientCareSummary;
  canBill: boolean;
  handlers: RecordHandlers;
  onBook: () => void;
}) {
  const [limit, setLimit] = React.useState(FIRST_VISITS);
  if (visits.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white">
        <EmptyState
          icon={Calendar}
          title="No visits yet"
          text="Each visit appears here with its clinical notes, prescription, tests and bill."
          action={
            <Button type="button" size="sm" variant="outline" onClick={onBook}>
              Book the first visit
            </Button>
          }
        />
      </div>
    );
  }
  // The nearest upcoming visit first, then the past ones from newest to oldest.
  const upcoming = visits.filter((v) => v.date > today).reverse();
  const past = visits.filter((v) => v.date <= today);
  const groups = [
    { title: "Upcoming", visits: upcoming },
    { title: upcoming.length > 0 ? "Today and earlier" : "", visits: past.slice(0, limit) },
  ].filter((group) => group.visits.length > 0);

  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <div key={group.title} className="space-y-3">
          {group.title && <h2 className="text-[13px] font-semibold text-slate-700">{group.title}</h2>}
          {group.visits.map((visit) => (
            <VisitCard
              key={visit.key}
              patientId={patientId}
              visit={visit}
              care={care}
              canBill={canBill}
              handlers={handlers}
            />
          ))}
        </div>
      ))}
      {past.length > limit && (
        <Button
          type="button"
          variant="outline"
          className="w-full"
          onClick={() => setLimit((shown) => shown + FIRST_VISITS)}
        >
          Show older visits ({past.length - limit} more)
        </Button>
      )}
    </div>
  );
}
