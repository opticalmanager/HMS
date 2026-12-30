"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { InvoiceBuilder } from "@/components/billing/InvoiceBuilder";
import type { EvaActionResult } from "@/components/copilot/EvaAssistantProvider";
import { useBillPrefill, type SpokenBill } from "@/hooks/useBillPrefill";
import { useBillingEntities } from "@/hooks/useBillingEntities";
import { readDraftBill, type DraftBill } from "@/lib/billing/draft-bill";
import type { UnsavedBill } from "@/lib/validations/eva-conversation";
import { formatCurrencyINR } from "@/utils/formatting";
import type { Appointment, Patient } from "@/types/hms";

export interface BillPanelHandle {
  /** Puts dictated items into the bill. It waits until the form is ready. */
  fill: (bill: SpokenBill) => Promise<EvaActionResult>;
}

interface BillPanelProps {
  appointment: Appointment;
  patient: Patient | null;
  /** False while another tab is shown, so the bill's keyboard shortcuts stay off. */
  active: boolean;
  /** After a draft was saved or the bill was issued. */
  onChanged?: () => void;
  /** What was typed or dictated before and not saved. Read once, when the bill opens. */
  unsaved?: UnsavedBill | null;
  /** Gets what is not saved yet, or null when everything is. */
  onEdited?: (bill: UnsavedBill | null) => void;
  ref?: React.Ref<BillPanelHandle>;
}

interface VisitBill {
  draft: DraftBill | null;
  doctorName: string;
  consultationFee?: number;
  issued: Array<{ id: string; invoiceNumber: string; grandTotal: number; status: string }>;
}

async function read(url: string): Promise<Record<string, unknown>> {
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) throw new Error(data?.error || "The bill could not be opened.");
  return data;
}

/** What is already known about the bill of this visit: its draft, its fee, earlier bills. */
async function loadVisitBill(appointment: Appointment): Promise<VisitBill> {
  const [list, team] = await Promise.all([
    read(`/api/crm/invoices?patientId=${encodeURIComponent(appointment.patientId)}&limit=50`),
    read("/api/crm/doctors").catch((): Record<string, unknown> => ({})),
  ]);
  const bills = ((list.invoices ?? []) as Array<Record<string, unknown>>).filter(
    (bill) => bill.appointmentId === appointment.id
  );
  const doctor = (
    (team.doctors ?? []) as Array<{
      id: string;
      fullName: string;
      consultationFee?: string | number;
    }>
  ).find((d) => d.id === appointment.doctorId);
  const saved = bills.find((bill) => bill.status === "DRAFT");
  const draft = saved
    ? readDraftBill(
        (await read(`/api/crm/invoices/${saved.id}`)).invoice as Parameters<typeof readDraftBill>[0]
      )
    : null;
  return {
    draft,
    doctorName: doctor?.fullName || appointment.doctorName || "",
    consultationFee: Number(doctor?.consultationFee) || undefined,
    issued: bills
      .filter((bill) => bill.status !== "DRAFT" && bill.status !== "VOID")
      .map((bill) => ({
        id: String(bill.id),
        invoiceNumber: String(bill.invoiceNumber),
        grandTotal: Number(bill.grandTotal) || 0,
        status: String(bill.status),
      })),
  };
}

/** The clinic's bill form for one visit, shown as a tab next to the patient's other forms. */
export function BillPanel({
  appointment,
  patient,
  active,
  onChanged,
  unsaved,
  onEdited,
  ref,
}: BillPanelProps) {
  const [visit, setVisit] = React.useState<VisitBill | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [attempt, setAttempt] = React.useState(0);
  const { prefill, fill } = useBillPrefill();
  const billingEntities = useBillingEntities({ draftEntityId: visit?.draft?.billingEntityId });

  const appointmentRef = React.useRef(appointment);
  React.useEffect(() => {
    let current = true;
    const load = async () => {
      setProblem(null);
      try {
        const loaded = await loadVisitBill(appointmentRef.current);
        if (current) setVisit(loaded);
      } catch (err) {
        if (current) {
          setProblem(err instanceof Error ? err.message : "The bill could not be opened.");
        }
      }
    };
    void load();
    return () => {
      current = false;
    };
  }, [attempt]);

  React.useImperativeHandle(
    ref,
    () => ({
      fill: (bill) => fill(bill, { patientId: appointment.patientId, startNew: false }),
    }),
    [fill, appointment.patientId]
  );

  if (problem) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-10 text-xs text-rose-700"
      >
        {problem}
        <button
          type="button"
          onClick={() => setAttempt((n) => n + 1)}
          className="font-semibold text-blue-700 hover:underline cursor-pointer"
        >
          Try again
        </button>
      </div>
    );
  }
  if (!visit || billingEntities.loading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-16 text-xs text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Opening the bill...
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {visit.issued.length > 0 && (
        <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
          Already billed for this visit:{" "}
          {visit.issued.map((bill, idx) => (
            <React.Fragment key={bill.id}>
              {idx > 0 && ", "}
              <a
                href={`/billing/invoices/${bill.id}`}
                target="_blank"
                rel="noreferrer"
                className="font-semibold underline"
              >
                {bill.invoiceNumber}
              </a>{" "}
              ({formatCurrencyINR(bill.grandTotal)})
            </React.Fragment>
          ))}
          . What you issue below is a new bill.
        </p>
      )}
      {visit.draft && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          This bill is a saved draft. The patient owes nothing until it is issued.
        </p>
      )}
      {billingEntities.entities.length >= 2 && (
        <label className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-700">
          Billing entity
          <select
            value={billingEntities.active?.code ?? ""}
            onChange={(e) => billingEntities.select(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-[13px] font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer"
          >
            {billingEntities.entities.map((entity) => (
              <option key={entity.id} value={entity.code}>
                {entity.name} ({entity.isGstEnabled ? "GST" : "Non-GST"})
              </option>
            ))}
          </select>
        </label>
      )}
      <InvoiceBuilder
        embedded
        active={active}
        draft={visit.draft}
        onDraftSaved={onChanged}
        onInvoiceCreated={onChanged}
        unsaved={unsaved}
        onEdited={onEdited}
        patientId={appointment.patientId}
        patientName={patient?.fullName || appointment.patientName || ""}
        patientPhone={patient?.phone || appointment.patientPhone || ""}
        uhid={patient?.uhid || appointment.patientUhid || ""}
        patientAge={patient?.age || ""}
        patientGender={patient?.gender || ""}
        patientAddress={patient?.address || ""}
        appointmentId={appointment.id}
        doctorName={visit.doctorName}
        initialConsultationFee={visit.consultationFee}
        selectedEntity={billingEntities.active}
        prefill={prefill}
      />
    </div>
  );
}
