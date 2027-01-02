"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  MessageSquare,
  Pencil,
  Phone,
  Printer,
  Receipt,
  RefreshCw,
  Sparkles,
  Stethoscope,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { MoreMenu } from "@/components/patients/profile/shared";
import { isRealAllergy } from "@/lib/allergies";
import { billHref } from "@/lib/patients/visits";
import { cn } from "@/lib/utils";
import type { PatientRow } from "@/utils/patient-mapper";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join("");

export function PatientHeader({
  patient,
  canBill,
  canUseCopilot,
  isRefreshing,
  onBook,
  onEdit,
  onSend,
  onPrintCasePaper,
  onRefresh,
}: {
  patient: PatientRow;
  canBill: boolean;
  canUseCopilot: boolean;
  isRefreshing: boolean;
  onBook: () => void;
  onEdit: () => void;
  onSend: () => void;
  onPrintCasePaper: () => void;
  onRefresh: () => void;
}) {
  const phone = patient.phoneE164 || patient.phone;
  const allergies = (patient.allergies ?? []).filter(isRealAllergy);
  const conditions = (patient.chronicConditions ?? []).filter(Boolean);
  const facts = [
    patient.age != null ? `${patient.age} years` : null,
    patient.gender ? patient.gender[0].toUpperCase() + patient.gender.slice(1) : null,
    patient.bloodGroup ? `Blood group ${patient.bloodGroup}` : null,
  ].filter(Boolean);

  return (
    <header className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-col gap-3.5 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <Button variant="ghost" size="icon-sm" asChild className="-ml-1 mt-1 max-md:h-11 max-md:w-11">
            <Link href="/patients" aria-label="Back to all patients">
              <ArrowLeft />
            </Link>
          </Button>
          <div
            aria-hidden
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-blue-100 text-sm font-bold text-blue-800 max-sm:hidden"
          >
            {initials(patient.fullName)}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h1 className="break-words text-lg font-bold text-slate-900">{patient.fullName}</h1>
              {patient.uhid && (
                <span className="font-mono text-xs font-semibold text-slate-600">{patient.uhid}</span>
              )}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-slate-600">
              {facts.length > 0 && <span>{facts.join(" · ")}</span>}
              {phone && (
                <a
                  href={`tel:${phone}`}
                  className="inline-flex items-center gap-1 font-medium tabular-nums text-slate-800 hover:text-blue-700 hover:underline"
                >
                  <Phone className="h-3.5 w-3.5 text-slate-500" aria-hidden />
                  {phone}
                </a>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" onClick={onBook} className="max-md:h-11 max-sm:flex-1">
            <Calendar />
            Book appointment
          </Button>
          {canBill && (
            <Button variant="outline" size="sm" asChild className="max-md:h-11 max-sm:flex-1">
              <Link href={billHref(patient.id)}>
                <Receipt />
                Create bill
              </Link>
            </Button>
          )}
          <MoreMenu
            label="More actions for this patient"
            text="More"
            size="sm"
            actions={[
              { label: "Edit profile", icon: Pencil, onSelect: onEdit },
              { label: "Send on WhatsApp", icon: MessageSquare, onSelect: onSend },
              { label: "Print case paper", icon: Printer, onSelect: onPrintCasePaper },
              { label: "Open in OPD", icon: Stethoscope, href: `/opd?patientId=${patient.id}` },
              {
                label: "Ask AI Copilot",
                icon: Sparkles,
                href: `/dashboard/copilot?patientId=${patient.id}`,
                isHidden: !canUseCopilot,
              },
              { label: isRefreshing ? "Refreshing…" : "Refresh", icon: RefreshCw, onSelect: onRefresh },
            ]}
          />
        </div>
      </div>

      {/* Safety line: always in the same place, also when there is nothing to warn about. */}
      <div
        className={cn(
          "flex flex-wrap items-center gap-x-4 gap-y-1 border-t px-4 py-2 text-xs",
          allergies.length > 0 ? "border-rose-200 bg-rose-50" : "border-slate-200 bg-slate-50"
        )}
      >
        <span
          className={cn(
            "inline-flex items-center gap-1.5",
            allergies.length > 0 ? "font-bold text-rose-800" : "text-slate-600"
          )}
        >
          {allergies.length > 0 && <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />}
          {allergies.length > 0 ? `Allergies: ${allergies.join(", ")}` : "No allergies recorded"}
        </span>
        {conditions.length > 0 && (
          <span className="text-slate-700">
            <span className="font-semibold">Conditions:</span> {conditions.join(", ")}
          </span>
        )}
      </div>
    </header>
  );
}
