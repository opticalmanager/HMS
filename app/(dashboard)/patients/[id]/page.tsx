"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { AlertCircle, ArrowLeft } from "lucide-react";
import { AppointmentBookingModal } from "@/components/appointments/AppointmentBookingModal";
import { TokenSlipPrintModal } from "@/components/appointments/TokenSlipPrintModal";
import { PatientFormsTab } from "@/components/forms/PatientFormsTab";
import {
  PatientDocumentModal,
  type PatientAppointmentRecord,
  type PatientDocumentSelection,
  type PatientInvoiceRecord,
  type PatientPrescriptionRecord,
  type PatientWorkupRecord,
} from "@/components/patients/PatientDocumentModal";
import { PatientDocuments } from "@/components/patients/PatientDocuments";
import { PatientEditDialog } from "@/components/patients/PatientEditDialog";
import {
  SendPatientWhatsAppModal,
  type PatientWhatsAppDocType,
} from "@/components/patients/SendPatientWhatsAppModal";
import { BillsTab } from "@/components/patients/profile/BillsTab";
import { MedicinesTab } from "@/components/patients/profile/MedicinesTab";
import { OverviewTab } from "@/components/patients/profile/OverviewTab";
import { PatientHeader } from "@/components/patients/profile/PatientHeader";
import { VisitsTab } from "@/components/patients/profile/VisitsTab";
import {
  buildClinicalPrintData,
  buildInvoicePrintData,
  toSlipAppointment,
} from "@/components/patients/profile/print-data";
import {
  money,
  plural,
  shortDate,
  type ProfileTab,
  type RecordHandlers,
} from "@/components/patients/profile/shared";
import type { MockPrintData } from "@/components/print/PrintoutEngine";
import { UniversalPrintModal } from "@/components/print/UniversalPrintModal";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formState, usePatientForms } from "@/hooks/usePatientForms";
import { useStaffAccess } from "@/hooks/useStaffAccess";
import { isCurrentMedicine, unbilledItems, type PatientCareSummary } from "@/lib/patients/care-summary";
import { groupVisits } from "@/lib/patients/visits";
import type { PrintTemplateType } from "@/lib/print-defaults";
import { cn } from "@/lib/utils";
import type { Appointment } from "@/types/hms";
import { getLocalDateStr } from "@/utils/appointment-time";
import { mapPatientRowToUi, type PatientRow } from "@/utils/patient-mapper";

interface PatientRecords {
  patient: PatientRow;
  appointments: PatientAppointmentRecord[];
  workups: PatientWorkupRecord[];
  prescriptions: PatientPrescriptionRecord[];
  invoices: PatientInvoiceRecord[];
  care: PatientCareSummary;
}

interface PrintJob {
  template: PrintTemplateType;
  title: string;
  data: Partial<MockPrintData>;
  templates: Array<{ id: PrintTemplateType; label: string }>;
}

const TABS: Array<{ id: ProfileTab; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "visits", label: "Visits" },
  { id: "medicines", label: "Medicines" },
  { id: "bills", label: "Bills" },
  { id: "documents", label: "Documents" },
  { id: "forms", label: "Forms" },
];
const isTab = (value: string | null): value is ProfileTab => TABS.some((tab) => tab.id === value);

const CLINICAL_TEMPLATES: Record<"opd_treatment" | "opd_case_paper" | "opd_consent_form" | "lab_order", string> = {
  opd_treatment: "OPD Treatment (Rx)",
  opd_case_paper: "OPD Case Paper",
  opd_consent_form: "Consent Form",
  lab_order: "Lab / Order",
};
const clinicalTemplates = (first: "opd_treatment" | "opd_case_paper"): PrintJob["templates"] =>
  (Object.keys(CLINICAL_TEMPLATES) as Array<keyof typeof CLINICAL_TEMPLATES>)
    .sort((a, b) => Number(b === first) - Number(a === first))
    .map((id) => ({ id, label: CLINICAL_TEMPLATES[id] }));

const WHATSAPP_TYPE: Record<PatientDocumentSelection["type"], PatientWhatsAppDocType> = {
  invoice: "invoice",
  prescription: "prescription",
  workup: "medical_record",
  appointment: "appointment",
};
const UPCOMING = new Set(["scheduled", "pending_approval", "arrived"]);

function PatientProfile() {
  const patientId = useParams<{ id: string }>()?.id ?? "";
  const tabParam = useSearchParams().get("tab");
  const activeTab: ProfileTab = isTab(tabParam) ? tabParam : "overview";

  const { access } = useStaffAccess();
  const hasPage = (page: string) =>
    access?.role === "owner" || Boolean(access?.allowedPages.includes(page));

  const [records, setRecords] = useState<PatientRecords | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const { forms, error: formsError, reload: reloadForms } = usePatientForms(patientId);

  const [record, setRecord] = useState<{ doc: PatientDocumentSelection; mode: "view" | "edit" } | null>(null);
  const [slip, setSlip] = useState<Appointment | null>(null);
  const [printJob, setPrintJob] = useState<PrintJob | null>(null);
  const [whatsApp, setWhatsApp] = useState<{ type?: PatientWhatsAppDocType; docId: string | null } | null>(null);
  const [isBooking, setIsBooking] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const tabsRef = useRef<HTMLDivElement>(null);

  const loadRecords = useCallback(async () => {
    if (!patientId) return;
    setIsRefreshing(true);
    try {
      const res = await fetch(`/api/crm/patients/${encodeURIComponent(patientId)}?include=records`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || "The patient could not be loaded.");
      const next: PatientRecords = {
        patient: data.patient,
        appointments: data.appointments ?? [],
        workups: data.opdConsultations ?? [],
        prescriptions: data.prescriptions ?? [],
        invoices: data.invoices ?? [],
        care: data.care,
      };
      setRecords(next);
      setError(null);
      // An open record shows what was just saved, not the copy from before.
      setRecord((shown) => {
        if (!shown) return shown;
        const { type, data: old } = shown.doc;
        const list = { workup: next.workups, prescription: next.prescriptions, invoice: next.invoices, appointment: next.appointments }[type];
        const fresh = list.find((row) => row.id === old.id);
        return fresh ? { ...shown, doc: { type, data: fresh } as PatientDocumentSelection } : shown;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "The patient could not be loaded.");
    } finally {
      setIsRefreshing(false);
    }
  }, [patientId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadRecords(), 0);
    window.addEventListener("hms-patients-updated", loadRecords);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("hms-patients-updated", loadRecords);
    };
  }, [loadRecords]);

  const visits = useMemo(() => (records ? groupVisits(records) : []), [records]);

  // The open tab is in the address, so Back, refresh and shared links keep it.
  const setTab = (tab: ProfileTab) => {
    const url = new URL(window.location.href);
    if (tab === "overview") url.searchParams.delete("tab");
    else url.searchParams.set("tab", tab);
    window.history.replaceState(null, "", url);
    const top = tabsRef.current?.getBoundingClientRect().top ?? 0;
    if (top < 0) tabsRef.current?.scrollIntoView({ block: "start" });
  };

  if (!records || records.patient.id !== patientId) {
    if (error) {
      return (
        <div className="space-y-3">
          <Button variant="outline" size="sm" asChild>
            <Link href="/patients">
              <ArrowLeft />
              All patients
            </Link>
          </Button>
          <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-[13px] font-medium text-rose-800">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
            <span className="flex-1">{error}</span>
            <Button type="button" variant="outline" size="sm" onClick={() => void loadRecords()}>
              Try again
            </Button>
          </div>
        </div>
      );
    }
    return <ProfileSkeleton />;
  }

  const { patient, appointments, workups, prescriptions, invoices, care } = records;
  const today = getLocalDateStr();
  const canBill = Boolean(care.money) && hasPage("billing");

  const printClinical = (
    template: "opd_treatment" | "opd_case_paper",
    parts: { workup?: PatientWorkupRecord; rx?: PatientPrescriptionRecord; appointmentId?: string | null }
  ) => {
    const appointment = appointments.find((a) => a.id === parts.appointmentId);
    setPrintJob({
      template,
      title: `${template === "opd_treatment" ? "Prescription" : "OPD Case Paper"} — ${patient.fullName}`,
      data: buildClinicalPrintData(patient, parts.workup, parts.rx, appointment),
      templates: clinicalTemplates(template),
    });
  };

  // A printout only ever combines records of one visit. A visit without a workup prints without one.
  const printCasePaper = (workup = workups[0]) =>
    printClinical("opd_case_paper", {
      workup,
      rx: prescriptions.find((rx) => workup?.appointmentId && rx.appointmentId === workup.appointmentId),
      appointmentId: workup?.appointmentId,
    });

  const handlers: RecordHandlers = {
    open: (doc, mode = "view") => setRecord({ doc, mode }),
    send: (doc) => setWhatsApp({ type: WHATSAPP_TYPE[doc.type], docId: doc.data.id }),
    print: (doc) => {
      if (doc.type === "appointment") setSlip(toSlipAppointment(patient, doc.data));
      else if (doc.type === "workup") printCasePaper(doc.data);
      else if (doc.type === "prescription") {
        const rx = doc.data;
        const sameVisit = rx.appointmentId ? workups.filter((w) => w.appointmentId === rx.appointmentId) : [];
        printClinical("opd_treatment", {
          rx,
          workup: sameVisit.find((w) => w.doctorRecordId && w.doctorRecordId === rx.doctorId) ?? sameVisit[0],
          appointmentId: rx.appointmentId,
        });
      } else {
        const invoice = doc.data;
        setPrintJob({
          template: "opd_billing",
          title: `Bill ${invoice.invoiceNumber} — ${patient.fullName}`,
          data: buildInvoicePrintData(
            patient,
            invoice,
            appointments.find((a) => a.id === invoice.appointmentId)?.doctorName
          ),
          templates: [
            { id: "opd_billing", label: "OPD Bill (A4)" },
            { id: "opd_receipt", label: "OPD Receipt" },
            { id: "thermal_print", label: "80mm Thermal Bill" },
          ],
        });
      }
    },
  };

  const open = unbilledItems(care);
  const openCount = open.medicines.length + open.tests.length + open.therapies.length;
  const hasUnlinked = care.medicines.some((m) => m.bill?.status === "NOT_LINKED");
  const currentCount = care.medicines.filter(isCurrentMedicine).length;
  const nextVisit = [...visits]
    .reverse()
    .find((v) => v.date >= today && v.appointment && UPCOMING.has(v.appointment.status));
  const waitingForms = (forms ?? []).filter((form) => formState(form) === "WAITING").length;
  const consent = (forms ?? []).filter((form) => form.templateCategory === "CONSENT");
  const signed = consent.find((form) => formState(form) === "SIGNED");
  const consentText = !forms
    ? { value: formsError ? "Not loaded" : "…", hint: "" }
    : signed
      ? { value: "Signed", hint: shortDate(signed.signedAt) }
      : consent.some((form) => formState(form) === "WAITING")
        ? { value: "Waiting", hint: "Sent, not signed" }
        : { value: "Not signed", hint: "No form sent" };

  const summary: Array<{ label: string; value: string; hint: string; tab: ProfileTab; tone?: string }> = [
    {
      label: "Current medicines",
      value: String(currentCount),
      hint: currentCount > 0 ? "Running now" : "None running",
      tab: "medicines",
    },
    ...(care.money
      ? [
          {
            label: "Not billed",
            value: plural(openCount, "item"),
            hint: openCount > 0 ? "Needs a bill" : hasUnlinked ? "Older ones not linked" : "Nothing open",
            tab: "bills" as const,
            tone: openCount > 0 ? "text-amber-700" : undefined,
          },
          {
            label: "Balance due",
            value: money(care.money.balanceDue),
            hint: care.money.unpaidBills > 0 ? `On ${plural(care.money.unpaidBills, "bill")}` : "Nothing to collect",
            tab: "bills" as const,
            tone: care.money.balanceDue > 0 ? "text-rose-700" : undefined,
          },
        ]
      : []),
    {
      label: "Next visit",
      value: nextVisit ? (nextVisit.date === today ? "Today" : shortDate(nextVisit.date)) : "Not booked",
      hint: nextVisit?.appointment ? nextVisit.appointment.timeSlot : "",
      tab: "visits",
    },
    { label: "Consent form", ...consentText, tab: "forms" },
  ];

  const counts: Partial<Record<ProfileTab, number>> = {
    visits: visits.length,
    medicines: care.medicines.length,
    bills: care.money ? invoices.length : undefined,
    forms: forms?.length,
  };

  return (
    <div className="space-y-3.5 animate-fade-in">
      <PatientHeader
        patient={patient}
        canBill={canBill}
        canUseCopilot={hasPage("copilot")}
        isRefreshing={isRefreshing}
        onBook={() => setIsBooking(true)}
        onEdit={() => setIsEditing(true)}
        onSend={() => setWhatsApp({ docId: null })}
        onPrintCasePaper={() => printCasePaper()}
        onRefresh={() => {
          void loadRecords();
          void reloadForms();
        }}
      />

      {error && (
        <p role="alert" className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
          This page could not be refreshed, so it may be out of date. {error}
        </p>
      )}

      <div
        className={cn(
          "grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200",
          summary.length === 5 ? "md:grid-cols-5" : "md:grid-cols-3"
        )}
      >
        {summary.map((item, idx) => (
          <button
            key={item.label}
            type="button"
            onClick={() => setTab(item.tab)}
            className={cn(
              "cursor-pointer bg-white px-4 py-3 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500",
              idx === summary.length - 1 && "max-md:col-span-2"
            )}
          >
            <span className="block text-xs font-medium text-slate-600">{item.label}</span>
            <span className={cn("block text-base font-bold tabular-nums text-slate-900", item.tone)}>{item.value}</span>
            <span className="block min-h-4 text-xs text-slate-500">{item.hint}</span>
          </button>
        ))}
      </div>

      <Tabs value={activeTab} onValueChange={(tab) => isTab(tab) && setTab(tab)} ref={tabsRef}>
        <div className="overflow-x-auto">
          <TabsList aria-label="Patient record" className="h-auto w-max">
            {TABS.map((tab) => (
              <TabsTrigger key={tab.id} value={tab.id} className="min-h-8 gap-1.5 px-3.5 max-md:min-h-11">
                {tab.label}
                {counts[tab.id] !== undefined && (
                  <span className="tabular-nums text-slate-500">{counts[tab.id]}</span>
                )}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        <TabsContent value="overview" className="mt-3.5">
          <OverviewTab
            patient={patient}
            visits={visits}
            today={today}
            prescriptions={prescriptions}
            care={care}
            waitingForms={waitingForms}
            canBill={canBill}
            handlers={handlers}
            onTab={setTab}
            onBook={() => setIsBooking(true)}
            onEdit={() => setIsEditing(true)}
          />
        </TabsContent>
        <TabsContent value="visits" className="mt-3.5">
          <VisitsTab
            patientId={patient.id}
            visits={visits}
            today={today}
            care={care}
            canBill={canBill}
            handlers={handlers}
            onBook={() => setIsBooking(true)}
          />
        </TabsContent>
        <TabsContent value="medicines" className="mt-3.5">
          <MedicinesTab
            key={patient.id}
            patientId={patient.id}
            medicines={care.medicines}
            prescriptions={prescriptions}
            canBill={canBill}
            handlers={handlers}
          />
        </TabsContent>
        <TabsContent value="bills" className="mt-3.5">
          <BillsTab
            patientId={patient.id}
            invoices={invoices}
            visits={visits}
            care={care}
            canBill={canBill}
            handlers={handlers}
          />
        </TabsContent>
        <TabsContent value="documents" className="mt-3.5">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <PatientDocuments key={patient.id} patientId={patient.id} listFirst />
          </div>
        </TabsContent>
        <TabsContent value="forms" className="mt-3.5">
          <PatientFormsTab
            patientId={patient.id}
            patientName={patient.fullName}
            patientPhone={patient.phoneE164 || patient.phone}
            branchId={patient.branchId}
            forms={forms}
            error={formsError}
            onChanged={reloadForms}
          />
        </TabsContent>
      </Tabs>

      <PatientDocumentModal
        open={record !== null}
        onOpenChange={(isOpen) => !isOpen && setRecord(null)}
        initialMode={record?.mode ?? "view"}
        doc={record?.doc ?? null}
        patientId={patient.id}
        patientName={patient.fullName}
        care={care}
        canBill={canBill}
        onSaved={loadRecords}
        onPrint={handlers.print}
        onSendToPatient={(doc) => {
          setRecord(null);
          handlers.send(doc);
        }}
      />
      <TokenSlipPrintModal
        open={slip !== null}
        onOpenChange={(isOpen) => !isOpen && setSlip(null)}
        appointment={slip}
      />
      <AppointmentBookingModal
        open={isBooking}
        onOpenChange={setIsBooking}
        initialPatient={mapPatientRowToUi(patient)}
        initialDate={today}
        onBookSuccess={() => void loadRecords()}
      />
      <UniversalPrintModal
        open={printJob !== null}
        onOpenChange={(isOpen) => !isOpen && setPrintJob(null)}
        templateType={printJob?.template ?? "opd_treatment"}
        title={printJob?.title ?? ""}
        data={printJob?.data ?? {}}
        availableTemplates={printJob?.templates ?? []}
      />
      <SendPatientWhatsAppModal
        open={whatsApp !== null}
        onOpenChange={(isOpen) => !isOpen && setWhatsApp(null)}
        patient={patient}
        initialDocType={whatsApp?.type}
        initialDocId={whatsApp?.docId ?? null}
      />
      <PatientEditDialog
        patient={isEditing ? patient : null}
        onClose={() => setIsEditing(false)}
        onSaved={loadRecords}
      />
    </div>
  );
}

function ProfileSkeleton() {
  return (
    <div className="space-y-3.5" aria-busy="true" aria-label="Loading patient">
      {["h-28", "h-20", "h-10 w-2/3", "h-80"].map((size) => (
        <div key={size} className={cn("animate-pulse rounded-xl border border-slate-200 bg-white", size)} />
      ))}
    </div>
  );
}

export default function PatientDetailPage() {
  return (
    <Suspense fallback={<ProfileSkeleton />}>
      <PatientProfile />
    </Suspense>
  );
}
