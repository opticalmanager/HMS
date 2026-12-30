"use client";

import * as React from "react";
import { MessageSquare, Users, X } from "lucide-react";
import { BillPanel, type BillPanelHandle } from "@/components/billing/BillPanel";
import { OpdConsultationWorkspace } from "@/components/opd/OpdConsultationWorkspace";
import { OpdPatientActions, type OpdPatientActionsHandle } from "@/components/opd/OpdPatientActions";
import type { OpdExtraTab } from "@/components/opd/OpdReasonSelector";
import { PrescriptionForm } from "@/components/opd/PrescriptionForm";
import { useOpdDraftSaving } from "@/hooks/useOpdDraftSaving";
import { useOpdPatientRecords } from "@/hooks/useOpdPatientRecords";
import { usePatientAllergies } from "@/hooks/usePatientAllergies";
import { evaStoreActions, useEvaConversation, useEvaPageContext } from "@/lib/eva/eva-store";
import { waitUntil } from "@/lib/eva/wait-until";
import { getEvaStarterPrompts } from "@/lib/eva/starter-prompts";
import type { UnsavedBill } from "@/lib/validations/eva-conversation";
import type { AnyOpdWorkupData, OpdWorkupReason } from "@/lib/validations/opd-workup";
import type { Appointment, Patient } from "@/types/hms";
import type { StaffAccessSnapshot } from "@/hooks/useStaffAccess";
import { cn } from "@/lib/utils";
import { useEvaPageBridge, type EvaActionResult } from "./EvaAssistantProvider";
import { useEvaCommand } from "./EvaCommandProvider";
import { EvaComposer } from "./EvaComposer";
import { EvaConversationButtons, EvaConversationList } from "./EvaConversationList";
import { EvaMessageList } from "./EvaMessageList";

interface EvaPatientViewProps {
  visit: Appointment;
  patient: Patient | null;
  access: StaffAccessSnapshot | null;
  canOpd: boolean;
  canBill: boolean;
  onToggleQueue: () => void;
  queueCount: number;
  onClose: () => void;
  onVisitChanged: () => void;
}

/** The open patient on EVA's page: the clinic's own forms as tabs, with EVA beside them. */
export function EvaPatientView({
  visit,
  patient,
  access,
  canOpd,
  canBill,
  onToggleQueue,
  queueCount,
  onClose,
  onVisitChanged,
}: EvaPatientViewProps) {
  const command = useEvaCommand();
  const conversation = useEvaConversation();
  const { messages } = conversation;
  /** Null for a moment while another patient's conversation opens. */
  const conversationId =
    conversation.visit?.appointmentId === visit.id ? conversation.id : null;
  const pageContext = useEvaPageContext();
  const records = useOpdPatientRecords(canOpd ? visit.patientId : null);
  const allergyRecord = usePatientAllergies(canOpd ? visit.patientId : null);
  useOpdDraftSaving(access?.clinicId);

  const actionsRef = React.useRef<OpdPatientActionsHandle>(null);
  const endRef = React.useRef<HTMLDivElement>(null);
  const [printOpen, setPrintOpen] = React.useState(false);
  const [panelOpen, setPanelOpen] = React.useState(true);
  /** On screens without room for the conversation beside the forms, it opens over them. */
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [listOpenIn, setListOpenIn] = React.useState<string | null>(null);
  const isListOpen = listOpenIn === conversation.id;
  const [activeReason, setActiveReason] = React.useState<OpdWorkupReason>("GENERAL_OPD");
  const [workups, setWorkups] = React.useState<{
    appointmentId: string;
    workups: Record<OpdWorkupReason, AnyOpdWorkupData>;
  } | null>(null);

  const keepWorkups = React.useCallback(
    (appointmentId: string, forms: Record<OpdWorkupReason, AnyOpdWorkupData>) =>
      setWorkups({ appointmentId, workups: forms }),
    []
  );

  // The open tab belongs to the conversation, so it is there again after a look elsewhere.
  const savedTab: OpdExtraTab | null = conversationId ? conversation.tab : null;
  const openTab: OpdExtraTab | null = !canOpd
    ? "bill"
    : savedTab === "bill" && !canBill
      ? null
      : savedTab;
  const showTab = React.useCallback(
    (tab: OpdExtraTab | null) => {
      if (conversationId) evaStoreActions.updateConversation(conversationId, { tab });
    },
    [conversationId]
  );
  /** Tabs that were opened stay mounted, so that switching between them is instant. */
  const [mounted, setMounted] = React.useState({ rx: false, bill: false });
  if (openTab && !mounted[openTab]) setMounted({ ...mounted, [openTab]: true });
  const [rxStart, setRxStart] = React.useState<{ chiefComplaint?: string; diagnosis?: string }>({});
  const billRef = React.useRef<BillPanelHandle>(null);
  const openBill = React.useCallback(() => showTab("bill"), [showTab]);
  const keepBill = React.useCallback(
    (bill: UnsavedBill | null) => {
      if (conversationId) evaStoreActions.updateConversation(conversationId, { bill });
    },
    [conversationId]
  );

  React.useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages, panelOpen, drawerOpen, isListOpen]);

  useEvaPageBridge("eva-patient", {
    pageLabel: "Eva AI",
    activeAppointmentId: visit.id,
    activePatientId: visit.patientId,
    activePatientName: patient?.fullName || visit.patientName || null,
    activeDoctorId: visit.doctorId || null,
    openModal: printOpen ? "print" : openTab === "rx" ? "rx" : openTab === "bill" ? "billing" : null,
    onOpenModal: (modal) => {
      const actions = actionsRef.current;
      if (!actions) return false;
      if (modal === "print") actions.print(openTab === "bill" ? "opd_billing" : "opd_treatment");
      if (modal === "allergy") actions.addAllergy();
      if (modal === "report") actions.openReport();
      if (modal === "upload") actions.openUpload();
      return true;
    },
    onShowPage: (href) => {
      if (href !== "/billing" || !canBill) return false;
      openBill();
      return true;
    },
    ...(canBill
      ? {
          onBillingControl: async (payload): Promise<EvaActionResult> => {
            openBill();
            const bill = payload.prefillInvoice;
            if (!bill?.items?.length) return { ok: true, label: "Opened the bill" };
            const ready = await waitUntil(() => billRef.current !== null, 15_000);
            if (!ready) return { ok: false, error: "The bill did not open. Please try again." };
            return billRef.current!.fill(bill);
          },
        }
      : {}),
  });

  const billPanel = mounted.bill && (
    <div
      hidden={openTab !== "bill"}
      data-eva-screen={openTab === "bill" || undefined}
      className="min-h-0 flex-1 overflow-y-auto"
    >
      <BillPanel
        ref={billRef}
        appointment={visit}
        patient={patient}
        active={openTab === "bill"}
        onChanged={records.reload}
        unsaved={conversationId ? conversation.bill : null}
        onEdited={conversationId ? keepBill : undefined}
      />
    </div>
  );

  const suggestions = getEvaStarterPrompts({
    pathname: pageContext.pathname,
    pageContext,
    access,
  });
  const name = (patient?.fullName || visit.patientName || "Patient").trim();
  const details = [
    patient?.gender && patient.gender !== "other" ? patient.gender : null,
    patient?.age ? `${patient.age}Y` : null,
    visit.patientUhid,
  ].filter(Boolean);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      <header className="flex min-h-11 shrink-0 items-center gap-2 max-sm:flex-wrap rounded-xl border border-slate-300/85 bg-white px-2.5 py-1 text-xs shadow-xs">
        <button
          type="button"
          onClick={onToggleQueue}
          aria-label={`Patient queue (${queueCount})`}
          className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-slate-300/90 bg-slate-50 px-2 font-semibold text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 cursor-pointer pointer-coarse:h-11"
        >
          <Users className="h-3.5 w-3.5 text-blue-600" />
          <span className="hidden lg:inline">Queue</span>
          <span className="rounded bg-blue-100 px-1 font-mono text-[10px] font-bold text-blue-800">
            {queueCount}
          </span>
        </button>
        <span className="shrink-0 font-mono font-bold text-blue-700">#{visit.tokenNumber}</span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[13px] font-bold leading-tight text-slate-900">{name}</h1>
          <p className="truncate text-[11px] capitalize text-slate-500">
            {[...details, `${visit.appointmentDate} ${visit.timeSlot}`].join(" · ")}
          </p>
        </div>
        {canOpd && (
          <div className="max-sm:order-last max-sm:flex max-sm:w-full max-sm:justify-end">
            <OpdPatientActions
              ref={actionsRef}
              appointment={visit}
              patient={patient}
              records={records}
              allergyRecord={allergyRecord}
              activeWorkupReason={activeReason}
              workups={workups?.appointmentId === visit.id ? workups.workups : null}
              onPrintOpenChange={setPrintOpen}
            />
          </div>
        )}
        <button
          type="button"
          onClick={() =>
            window.matchMedia("(min-width: 1280px)").matches
              ? setPanelOpen((open) => !open)
              : setDrawerOpen((open) => !open)
          }
          title="Show or hide the conversation"
          aria-label="Show or hide the conversation"
          className={cn(
            "flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 cursor-pointer pointer-coarse:h-11 pointer-coarse:w-11",
            drawerOpen && "max-xl:border-blue-200 max-xl:bg-blue-50 max-xl:text-blue-700",
            panelOpen && "xl:border-blue-200 xl:bg-blue-50 xl:text-blue-700"
          )}
        >
          <MessageSquare className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onClose}
          title="Close this patient"
          aria-label="Close this patient"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 cursor-pointer pointer-coarse:h-11 pointer-coarse:w-11"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="relative flex min-h-0 flex-1 gap-2">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {canOpd ? (
            <OpdConsultationWorkspace
              appointment={visit}
              patient={patient}
              onOpenBillingModal={canBill ? openBill : undefined}
              onOpenPrescriptionModal={(context) => {
                if (!mounted.rx) setRxStart(context ?? {});
                showTab("rx");
              }}
              onOpenPrintModal={(reason) => actionsRef.current?.print("opd_case_paper", reason)}
              onOpenPrintRx={(reason) => actionsRef.current?.print("opd_treatment", reason)}
              onOpenPrintBill={() => actionsRef.current?.print("opd_billing")}
              onActiveReasonChange={setActiveReason}
              onWorkupsSnapshotChange={keepWorkups}
              onAppointmentUpdated={onVisitChanged}
              rxCount={records.rxCount}
              billCount={records.invoices.length}
              openTab={openTab}
              onShowForm={() => showTab(null)}
            >
              {mounted.rx && (
                <div hidden={openTab !== "rx"} className="min-h-0 flex-1 overflow-y-auto">
                  <PrescriptionForm
                    embedded
                    patientId={visit.patientId}
                    appointmentId={visit.id}
                    doctorId={visit.doctorId}
                    chiefComplaint={rxStart.chiefComplaint}
                    diagnosis={rxStart.diagnosis}
                  />
                </div>
              )}
              {billPanel}
            </OpdConsultationWorkspace>
          ) : (
            billPanel
          )}
        </div>

        {(panelOpen || drawerOpen) && (
          <aside
            aria-label="Conversation with Eva"
            className={cn(
              "shrink-0 flex-col overflow-hidden rounded-xl border border-slate-300/85 bg-white print:hidden",
              "max-xl:absolute max-xl:inset-y-0 max-xl:right-0 max-xl:z-30 max-xl:w-[min(22rem,100%)] max-xl:shadow-xl",
              "xl:w-72 xl:shadow-xs 2xl:w-80",
              drawerOpen ? "max-xl:flex" : "max-xl:hidden",
              panelOpen ? "xl:flex" : "xl:hidden"
            )}
          >
            <div className="flex min-h-9 shrink-0 items-center justify-between border-b border-slate-200 pl-3 pr-1 text-xs font-bold text-slate-900">
              Conversation
              <EvaConversationButtons
                iconsOnly
                isListOpen={isListOpen}
                onListOpenChange={(open) => setListOpenIn(open ? conversation.id : null)}
                disabled={command.isBusy || command.isListening}
                onStartNew={onClose}
              />
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
              {isListOpen && (
                <EvaConversationList
                  onClose={() => setListOpenIn(null)}
                  onBeforeOpen={command.reset}
                />
              )}
              {!isListOpen && messages.length === 0 && (
                <p className="text-xs leading-relaxed text-slate-500">
                  Dictate everything in one go. Eva puts each detail in the right form and opens
                  it for you. Say more at any time to add or change something.
                </p>
              )}
              {!isListOpen && (
                <EvaMessageList
                  isBusy={command.isBusy}
                  onFormShown={() => setDrawerOpen(false)}
                />
              )}
              <div ref={endRef} />
            </div>
            {suggestions.length > 0 && !command.isBusy && !command.isListening && (
              <div className="flex shrink-0 flex-wrap gap-1.5 border-t border-slate-200 p-2.5">
                {suggestions.map((suggestion) => (
                  <button
                    key={suggestion.label}
                    type="button"
                    onClick={() => command.runText(suggestion.prompt)}
                    className="rounded-full border border-sky-200/80 bg-sky-50/70 px-2.5 py-1 text-[11px] font-medium text-sky-800 transition-colors hover:border-sky-300 hover:bg-sky-100 cursor-pointer"
                  >
                    {suggestion.label}
                  </button>
                ))}
              </div>
            )}
          </aside>
        )}
      </div>

      <EvaComposer
        placeholder={`Dictate for ${name}: findings, medicines, bill... or ask a question`}
        outcome={panelOpen ? "narrow" : "always"}
      />
    </div>
  );
}
