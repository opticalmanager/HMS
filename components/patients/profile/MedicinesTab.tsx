"use client";

import * as React from "react";
import Link from "next/link";
import { Eye, Pencil, Pill, Printer, Receipt, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PatientPrescriptionRecord } from "@/components/patients/PatientDocumentModal";
import {
  BillStatusBadge,
  EmptyState,
  FilterChips,
  MoreMenu,
  RecordStatusBadge,
  shortDate,
  type RecordHandlers,
} from "@/components/patients/profile/shared";
import { isCurrentMedicine, type CareMedicine } from "@/lib/patients/care-summary";
import { billHref } from "@/lib/patients/visits";
import { cn } from "@/lib/utils";

type Filter = "current" | "past" | "unbilled" | "all";

/** How far the course is, in words and as a bar. */
export function CourseProgress({ medicine }: { medicine: CareMedicine }) {
  const { course, durationDays } = medicine;
  if (course.state === "DRAFT") return <span className="text-slate-500">Starts after approval</span>;
  if (course.state === "NO_END_DATE") return <span className="text-slate-500">No end date given</span>;
  if (course.state === "COMPLETED") {
    return <span className="text-slate-500">Course ended {shortDate(course.endedOn)}</span>;
  }
  const total = durationDays ?? 1;
  const isEnding = course.daysLeft <= 3;
  return (
    <div className="min-w-32">
      <p className={cn("font-medium", isEnding ? "text-amber-800" : "text-slate-900")}>
        {course.daysLeft === 1 ? "Last day today" : `${course.daysLeft} of ${total} days left`}
      </p>
      <div aria-hidden className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div
          className={cn("h-full rounded-full", isEnding ? "bg-amber-500" : "bg-blue-600")}
          style={{ width: `${Math.min(100, Math.round(((total - course.daysLeft + 1) / total) * 100))}%` }}
        />
      </div>
    </div>
  );
}

/** Medicine, dose, course, quantity and billing, one line each. */
export function MedicineTable({
  medicines,
  showPrescribed = false,
}: {
  medicines: CareMedicine[];
  showPrescribed?: boolean;
}) {
  const showBilling = medicines.some((m) => m.bill);
  const billing = (m: CareMedicine) =>
    m.course.state === "DRAFT" ? (
      <span className="text-slate-500">After approval</span>
    ) : (
      <BillStatusBadge bill={m.bill} />
    );
  const howToTake = (m: CareMedicine) =>
    [m.dosage, m.frequency].filter(Boolean).join(" · ") || "Dose not stated";
  const prescribed = (m: CareMedicine) =>
    [shortDate(m.prescribedAt), m.doctorName].filter(Boolean).join(" · ");
  return (
    <>
    {/* Phones get a list, so that the bill status never hides behind sideways scrolling. */}
    <ul className="divide-y divide-slate-100 text-xs md:hidden">
      {medicines.map((m) => (
        <li key={`${m.prescriptionId}:${m.prescriptionItem}`} className="space-y-1.5 px-4 py-3">
          <div className="flex items-start justify-between gap-3">
            <p className="text-[13px] font-semibold text-slate-900">{m.name}</p>
            {showBilling && <span className="shrink-0">{billing(m)}</span>}
          </div>
          <p className="text-slate-700">
            {howToTake(m)}
            {m.instructions && ` · ${m.instructions}`}
          </p>
          <CourseProgress medicine={m} />
          <p className="text-slate-500">
            {m.quantity != null && `Quantity ${m.quantity}`}
            {m.quantity != null && showPrescribed && " · "}
            {showPrescribed && prescribed(m)}
          </p>
        </li>
      ))}
    </ul>
    <div className="overflow-x-auto max-md:hidden">
      <table className="w-full min-w-[600px] border-collapse text-left text-xs">
        <thead>
          <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-600">
            <th scope="col" className="px-4 py-2">Medicine</th>
            <th scope="col" className="px-4 py-2">How to take</th>
            <th scope="col" className="px-4 py-2">Course</th>
            <th scope="col" className="px-4 py-2 text-right">Quantity</th>
            {showBilling && <th scope="col" className="px-4 py-2">Billing</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {medicines.map((m) => (
            <tr key={`${m.prescriptionId}:${m.prescriptionItem}`} className="align-top">
              <td className="px-4 py-2.5">
                <p className="text-[13px] font-semibold text-slate-900">{m.name}</p>
                {m.genericName && <p className="text-slate-500">{m.genericName}</p>}
                {showPrescribed && (
                  <p className="text-slate-500">
                    {prescribed(m)}
                  </p>
                )}
              </td>
              <td className="px-4 py-2.5 text-slate-700">
                <p className="font-medium text-slate-900">
                  {howToTake(m)}
                </p>
                {m.instructions && <p>{m.instructions}</p>}
              </td>
              <td className="px-4 py-2.5">
                <CourseProgress medicine={m} />
              </td>
              <td className="px-4 py-2.5 text-right font-medium tabular-nums text-slate-900">
                {m.quantity ?? <span title="The dose does not say how many to give">—</span>}
              </td>
              {showBilling && (
                <td className="px-4 py-2.5">
                  {billing(m)}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

export function MedicinesTab({
  patientId,
  medicines,
  prescriptions,
  canBill,
  handlers,
}: {
  patientId: string;
  medicines: CareMedicine[];
  prescriptions: PatientPrescriptionRecord[];
  canBill: boolean;
  handlers: RecordHandlers;
}) {
  const matches: Record<Filter, (m: CareMedicine) => boolean> = {
    current: (m) => isCurrentMedicine(m) || m.course.state === "DRAFT",
    past: (m) => m.course.state === "COMPLETED",
    unbilled: (m) => m.course.state !== "DRAFT" && m.bill?.status === "NOT_BILLED",
    all: () => true,
  };
  const count = (filter: Filter) => medicines.filter(matches[filter]).length;
  const [filter, setFilter] = React.useState<Filter>(() => (count("current") > 0 ? "current" : "all"));
  const hasBilling = medicines.some((m) => m.bill);

  // A prescription can hold only therapies or tests, and is then listed under All.
  const groups = prescriptions
    .map((rx) => ({
      rx,
      shown: medicines.filter((m) => m.prescriptionId === rx.id && matches[filter](m)),
      toBill: medicines.filter(
        (m) =>
          m.prescriptionId === rx.id &&
          m.course.state !== "DRAFT" &&
          (m.bill?.status === "NOT_BILLED" || m.bill?.status === "NOT_LINKED")
      ),
    }))
    .filter(({ shown }) => shown.length > 0 || filter === "all");

  return (
    <div className="space-y-3.5">
      <FilterChips
        label="Show medicines"
        value={filter}
        onChange={setFilter}
        options={[
          { id: "current", label: "Current and drafts", count: count("current") },
          { id: "past", label: "Past", count: count("past") },
          ...(hasBilling ? [{ id: "unbilled" as const, label: "Not billed", count: count("unbilled") }] : []),
          { id: "all", label: "All", count: count("all") },
        ]}
      />

      {groups.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white">
          <EmptyState
            icon={Pill}
            title={filter === "unbilled" ? "Every linked medicine is billed" : "No medicines here"}
            text={
              prescriptions.length === 0
                ? "Medicines appear here once a doctor writes a prescription."
                : "Choose All to see every prescription of this patient."
            }
          />
        </div>
      ) : (
        groups.map(({ rx, shown, toBill }) => {
          const doc = { type: "prescription" as const, data: rx };
          const isApproved = rx.status === "APPROVED";
          const isUnbilled = toBill.some((m) => m.bill?.status === "NOT_BILLED");
          const href = billHref(patientId, {
            appointmentId: rx.appointmentId,
            doctorId: rx.doctorId,
            prescriptionId: rx.id,
          });
          return (
            <section key={rx.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 px-4 py-2.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[13px] font-semibold text-slate-900">
                      {rx.diagnosis || "Prescription"}
                    </h2>
                    <RecordStatusBadge status={rx.status} />
                  </div>
                  <p className="text-xs text-slate-500">
                    {shortDate(rx.approvedAt ?? rx.createdAt)}
                    {rx.doctorName && ` · ${rx.doctorName}`}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {canBill && isUnbilled ? (
                    <Button size="sm" asChild className="max-md:h-11">
                      <Link href={href}>
                        <Receipt />
                        Bill medicines
                      </Link>
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="max-md:h-11"
                      onClick={() => handlers.open(doc)}
                    >
                      <Eye />
                      View
                    </Button>
                  )}
                  <MoreMenu
                    label={`More actions for the prescription of ${shortDate(rx.createdAt)}`}
                    actions={[
                      { label: "View prescription", icon: Eye, onSelect: () => handlers.open(doc), isHidden: !(canBill && isUnbilled) },
                      { label: "Edit draft", icon: Pencil, onSelect: () => handlers.open(doc, "edit"), isHidden: isApproved },
                      { label: "Print", icon: Printer, onSelect: () => handlers.print(doc) },
                      { label: "Send on WhatsApp", icon: Send, onSelect: () => handlers.send(doc) },
                      {
                        label: "Bill medicines",
                        icon: Receipt,
                        href,
                        isHidden: !canBill || isUnbilled || toBill.length === 0,
                      },
                    ]}
                  />
                </div>
              </div>
              {shown.length > 0 ? (
                <MedicineTable medicines={shown} />
              ) : (
                <p className="px-4 py-3 text-xs text-slate-500">This prescription has no medicines.</p>
              )}
            </section>
          );
        })
      )}
    </div>
  );
}
