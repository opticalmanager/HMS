"use client";

import * as React from "react";
import {
  CheckCircle2,
  ChevronRight,
  Dumbbell,
  FileSignature,
  IndianRupee,
  Pill,
  Receipt,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  EmptyState,
  Panel,
  money,
  plural,
  shortDate,
  type ProfileTab,
  type RecordHandlers,
} from "@/components/patients/profile/shared";
import { MedicineTable } from "@/components/patients/profile/MedicinesTab";
import { VisitCard } from "@/components/patients/profile/VisitsTab";
import type { PatientPrescriptionRecord } from "@/components/patients/PatientDocumentModal";
import { isCurrentMedicine, unbilledItems, type PatientCareSummary } from "@/lib/patients/care-summary";
import type { PatientVisit } from "@/lib/patients/visits";
import type { PatientRow } from "@/utils/patient-mapper";

interface Task {
  id: string;
  icon: LucideIcon;
  title: string;
  detail: string;
  action: string;
  onSelect: () => void;
}

export function OverviewTab({
  patient,
  visits,
  today,
  prescriptions,
  care,
  waitingForms,
  canBill,
  handlers,
  onTab,
  onBook,
  onEdit,
}: {
  patient: PatientRow;
  visits: PatientVisit[];
  today: string;
  prescriptions: PatientPrescriptionRecord[];
  care: PatientCareSummary;
  waitingForms: number;
  canBill: boolean;
  handlers: RecordHandlers;
  onTab: (tab: ProfileTab) => void;
  onBook: () => void;
  onEdit: () => void;
}) {
  const current = care.medicines.filter(isCurrentMedicine);
  const open = unbilledItems(care);
  const openItems = [...open.medicines, ...open.tests, ...open.therapies];
  const drafts = prescriptions.filter((rx) => rx.status === "DRAFT");
  const therapies = care.therapies.filter((t) => !t.isWithdrawn && t.status !== "CANCELLED" && t.status !== "COMPLETED");
  const past = visits.filter((v) => v.date <= today);
  const latest = past.find((v) => v.appointment || v.workups.length > 0) ?? past[0];

  const tasks: Task[] = [];
  if (drafts.length > 0) {
    tasks.push({
      id: "drafts",
      icon: Pill,
      title: `${plural(drafts.length, "prescription")} waiting for the doctor's approval`,
      detail: `Latest from ${shortDate(drafts[0].createdAt)}`,
      action: "Review",
      onSelect: () => handlers.open({ type: "prescription", data: drafts[0] }),
    });
  }
  if (openItems.length > 0) {
    tasks.push({
      id: "unbilled",
      icon: Receipt,
      title: `${plural(openItems.length, "item")} not billed yet`,
      detail: openItems.map((item) => item.name).join(", "),
      action: "See items",
      onSelect: () => onTab("bills"),
    });
  }
  if (care.money && care.money.balanceDue > 0) {
    tasks.push({
      id: "due",
      icon: IndianRupee,
      title: `${money(care.money.balanceDue)} to collect`,
      detail: `On ${plural(care.money.unpaidBills, "bill")}`,
      action: "See bills",
      onSelect: () => onTab("bills"),
    });
  }
  if (waitingForms > 0) {
    tasks.push({
      id: "forms",
      icon: FileSignature,
      title: `${plural(waitingForms, "form")} waiting for the patient`,
      detail: "Sent, but not signed or filled in yet",
      action: "See forms",
      onSelect: () => onTab("forms"),
    });
  }

  const details: Array<[string, string | null | undefined]> = [
    ["Date of birth", patient.dateOfBirth ? shortDate(patient.dateOfBirth) : null],
    ["Email", patient.email],
    ["Address", [patient.address, patient.city].filter(Boolean).join(", ")],
    ["Referred by", patient.referringDoctorName || patient.referralSource],
    ["Special needs", patient.specialRequirements],
    ["Registered", shortDate(patient.createdAt)],
  ];

  return (
    <div className="grid grid-cols-1 items-start gap-3.5 lg:grid-cols-3">
      <div className="min-w-0 space-y-3.5 lg:col-span-2">
        <Panel title="Needs attention">
          {tasks.length === 0 ? (
            <p className="flex items-center gap-2 px-4 py-3.5 text-[13px] text-slate-700">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
              Nothing is waiting for this patient.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {tasks.map(({ id, icon: Icon, title, detail, action, onSelect }) => (
                <li key={id}>
                  <button
                    type="button"
                    onClick={onSelect}
                    className="flex min-h-11 w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
                  >
                    <Icon className="h-4 w-4 shrink-0 text-amber-600" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold text-slate-900">{title}</span>
                      <span className="block truncate text-xs text-slate-500">{detail}</span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-blue-700">
                      {action}
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="Current medicines"
          hint="Counted from the day the prescription was approved"
          action={
            care.medicines.length > 0 && (
              <Button type="button" variant="ghost" size="sm" onClick={() => onTab("medicines")}>
                All medicines
                <ChevronRight />
              </Button>
            )
          }
        >
          {current.length > 0 ? (
            <MedicineTable medicines={current} showPrescribed />
          ) : (
            <EmptyState
              icon={Pill}
              title="No medicines running"
              text={
                care.medicines.length > 0
                  ? "Every prescribed course has ended. Earlier ones are under Medicines."
                  : "Medicines appear here once a doctor approves a prescription."
              }
            />
          )}
        </Panel>

        {latest && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-semibold text-slate-700">Latest visit</h2>
              <Button type="button" variant="ghost" size="sm" onClick={() => onTab("visits")}>
                All visits
                <ChevronRight />
              </Button>
            </div>
            <VisitCard
              patientId={patient.id}
              visit={latest}
              care={care}
              canBill={canBill}
              handlers={handlers}
            />
          </div>
        )}
      </div>

      <div className="min-w-0 space-y-3.5">
        {therapies.length > 0 && (
          <Panel title="Therapy plans">
            <ul className="divide-y divide-slate-100">
              {therapies.map((plan) => {
                const share = plan.sessions > 0 ? Math.min(100, (plan.completedSessions / plan.sessions) * 100) : 0;
                return (
                  <li key={plan.id} className="px-4 py-2.5">
                    <p className="flex items-center gap-2 text-[13px] font-semibold text-slate-900">
                      <Dumbbell className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
                      {plan.name}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-600">
                      {plan.sessions > 0
                        ? `${plan.completedSessions} of ${plan.sessions} sessions done`
                        : "No sessions booked yet"}
                    </p>
                    {plan.sessions > 0 && (
                      <div aria-hidden className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-blue-600" style={{ width: `${share}%` }} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </Panel>
        )}

        <Panel
          title="Patient details"
          action={
            <Button type="button" variant="ghost" size="sm" onClick={onEdit}>
              Edit
            </Button>
          }
        >
          <dl className="divide-y divide-slate-100 text-xs">
            {details.map(([label, value]) =>
              value ? (
                <div key={label} className="flex justify-between gap-4 px-4 py-2">
                  <dt className="shrink-0 text-slate-500">{label}</dt>
                  <dd className="min-w-0 break-words text-right font-medium text-slate-900">{value}</dd>
                </div>
              ) : null
            )}
          </dl>
        </Panel>

        {!visits.some((v) => v.date > today) && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
            <p className="text-xs text-slate-600">No next visit is booked.</p>
            <Button type="button" size="sm" variant="ghost" onClick={onBook}>
              Book
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
