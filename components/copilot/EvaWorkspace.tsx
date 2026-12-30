"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { AlertCircle, Loader2, ShieldAlert, Users } from "lucide-react";
import { toast } from "sonner";
import { AppointmentBookingModal } from "@/components/appointments/AppointmentBookingModal";
import {
  QuickPatientRegistrationModal,
  type EvaPatientRegisterSeed,
} from "@/components/appointments/QuickPatientRegistrationModal";
import { useActiveBranch } from "@/hooks/useActiveBranch";
import { useEvaQueue } from "@/hooks/useEvaQueue";
import { useStaffAccess } from "@/hooks/useStaffAccess";
import { evaConversations } from "@/lib/eva/conversations";
import { useEvaConversation, useEvaConversationReady } from "@/lib/eva/eva-store";
import { EVA_PAGE_PATH } from "@/lib/eva/eva-page-path";
import { findVisit } from "@/lib/eva/find-visit";
import type { StaffOperationalControls } from "@/db/schema/staff";
import type { Appointment, Patient } from "@/types/hms";
import { mapDbAppointmentToUi } from "@/utils/appointment-time";
import { formatClinicalDate } from "@/utils/formatting";
import {
  useEvaPageBridge,
  type EvaPatientChoice,
  type EvaSelectPatientResult,
} from "./EvaAssistantProvider";
import { useEvaCommand } from "./EvaCommandProvider";
import { EvaConversationButtons, EvaConversationList } from "./EvaConversationList";
import { EvaPatientView } from "./EvaPatientView";
import { EvaQueueRail } from "./EvaQueueRail";
import { EvaStartScreen } from "./EvaStartScreen";

const NOT_IN_QUEUE = new Set(["completed", "cancelled", "no_show"]);

/** The visit that this page wrote in the address itself, so it is not a link from elsewhere. */
let ownAddressVisitId: string | null = null;

type BookingStep =
  | { kind: "register"; seed: EvaPatientRegisterSeed | null }
  | { kind: "walk_in"; patient: Patient };

async function readPatient(patientId: string): Promise<Patient | null> {
  const res = await fetch(`/api/crm/patients/${encodeURIComponent(patientId)}`);
  const data = await res.json().catch(() => ({}));
  return res.ok && data?.patient ? (data.patient as Patient) : null;
}

/**
 * EVA's own page. It starts with EVA in the middle and today's queue on the left. Once a
 * patient is opened, by hand or by voice, it shows the clinic's own forms as tabs.
 */
export function EvaWorkspace() {
  const params = useSearchParams();
  const { access } = useStaffAccess();
  const { activeBranchId } = useActiveBranch();
  const queue = useEvaQueue();
  const command = useEvaCommand();

  const hasPage = (page: string) =>
    access?.role === "owner" || access?.allowedPages.includes(page) === true;
  const can = (control: keyof StaffOperationalControls) =>
    access?.role === "owner" || access?.controls[control] === true;
  const canOpd = hasPage("opd");
  const canBill = hasPage("billing");
  const canBook = can("canManageAppointments");
  const canRegister = can("canCreatePatients") && canBook;

  const conversation = useEvaConversation();
  const isConversationReady = useEvaConversationReady();
  const [listOpenIn, setListOpenIn] = React.useState<string | null>(null);
  const isListOpen = listOpenIn === conversation.id;

  const [visit, setVisit] = React.useState<Appointment | null>(null);
  const [patient, setPatient] = React.useState<Patient | null>(null);
  const [opening, setOpening] = React.useState(false);
  const [railOpen, setRailOpen] = React.useState(false);
  const [booking, setBooking] = React.useState<BookingStep | null>(null);
  /** The command, or the click, that waits for the booking to be finished. */
  const bookedRef = React.useRef<((visit: Appointment | null) => void) | null>(null);

  // The queue is part of the start screen where there is room for it.
  React.useEffect(() => {
    if (!window.matchMedia("(min-width: 1024px)").matches) return;
    const timer = window.setTimeout(() => setRailOpen(true), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const openSeqRef = React.useRef(0);
  const visitIdRef = React.useRef<string | null>(null);
  const openVisit = React.useCallback(
    async (appointmentId: string): Promise<EvaSelectPatientResult> => {
      const seq = ++openSeqRef.current;
      setOpening(true);
      try {
        const res = await fetch(`/api/crm/appointments/${encodeURIComponent(appointmentId)}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.appointment) {
          return { ok: false, error: data?.error || "This visit could not be opened." };
        }
        const next = mapDbAppointmentToUi(data.appointment);
        const person = await readPatient(next.patientId).catch(() => null);
        if (seq !== openSeqRef.current) {
          return { ok: false, error: "Another patient was opened in the meantime." };
        }
        const patientName = person?.fullName || next.patientName || "";
        // What was said about another patient must not stand next to this one.
        await evaConversations.openForVisit({
          patientId: next.patientId,
          patientName,
          appointmentId: next.id,
        });
        if (seq !== openSeqRef.current) {
          return { ok: false, error: "Another patient was opened in the meantime." };
        }
        visitIdRef.current = next.id;
        ownAddressVisitId = next.id;
        setVisit(next);
        setPatient(person);
        setRailOpen(false);
        // Coming back to this address, also after a step on another page, opens the same visit.
        window.history.replaceState(
          null,
          "",
          `${EVA_PAGE_PATH}?${new URLSearchParams({
            patientId: next.patientId,
            appointmentId: next.id,
          })}`
        );
        return {
          ok: true,
          appointmentId: next.id,
          patientName,
        };
      } catch {
        return { ok: false, error: "This visit could not be opened. Check the connection." };
      } finally {
        if (seq === openSeqRef.current) setOpening(false);
      }
    },
    []
  );

  const clearVisit = React.useCallback(() => {
    openSeqRef.current++;
    visitIdRef.current = null;
    ownAddressVisitId = null;
    setVisit(null);
    setPatient(null);
    setOpening(false);
    setRailOpen(window.matchMedia("(min-width: 1024px)").matches);
    window.history.replaceState(null, "", EVA_PAGE_PATH);
  }, []);
  /** The conversation that was open, with its patient and forms, stays in the list. */
  const startNew = () => {
    command.reset();
    evaConversations.startNew();
    clearVisit();
  };

  /** Opens the clinic's own booking form and resolves once the visit is booked. */
  const bookVisit = React.useCallback((step: BookingStep): Promise<Appointment | null> => {
    bookedRef.current?.(null);
    setRailOpen(false);
    setBooking(step);
    return new Promise((resolve) => {
      bookedRef.current = resolve;
    });
  }, []);
  const registeredRef = React.useRef(false);
  const finishBooking = (booked: Appointment | null) => {
    setBooking(null);
    bookedRef.current?.(booked);
    bookedRef.current = null;
  };
  React.useEffect(() => () => bookedRef.current?.(null), []);

  const bookAndOpen = async (step: BookingStep): Promise<EvaSelectPatientResult> => {
    const booked = await bookVisit(step);
    if (!booked) return { ok: false, error: "No visit was booked, so nothing was filled." };
    void queue.reload();
    return openVisit(booked.id);
  };
  const bookWalkIn = async (patientId: string): Promise<EvaSelectPatientResult> => {
    const person = await readPatient(patientId).catch(() => null);
    return person
      ? bookAndOpen({ kind: "walk_in", patient: person })
      : { ok: false, error: "This patient's record could not be opened." };
  };
  const register = (fullName: string) =>
    bookAndOpen({
      kind: "register",
      seed: fullName ? { nonce: crypto.randomUUID(), fullName } : null,
    });

  /** Finds the visit for today. Older visits are only opened when the person says so. */
  const selectPatient = async (target: {
    appointmentId?: string;
    patientId?: string;
    query?: string;
    patientName?: string;
    newVisit?: EvaPatientChoice["newVisit"];
  }): Promise<EvaSelectPatientResult> => {
    const spoken = (target.query || target.patientName || "").trim();
    if (target.newVisit === "register") return register(spoken);
    if (target.newVisit === "walk_in" && target.patientId) return bookWalkIn(target.patientId);

    const found = await findVisit(
      { appointmentId: target.appointmentId, patientId: target.patientId, query: spoken },
      [queue.queue]
    );
    if ("error" in found) {
      if (!found.notFound || !spoken || !canRegister) return { ok: false, ...found };
      return {
        ok: false,
        error: `I could not find "${spoken}". Say the name again, or register a new patient.`,
        choices: [{ label: `Register ${spoken}`, name: spoken, newVisit: "register" }],
      };
    }
    const past = "visit" in found ? found.visit : null;
    if (
      past &&
      (past.id === target.appointmentId ||
        queue.queue.some((item) => item.id === past.id) ||
        ("appointmentDate" in past && past.appointmentDate === queue.today))
    ) {
      return openVisit(past.id);
    }
    const patientId = "visit" in found ? found.visit.patientId : found.patient.id;
    const name =
      ("visit" in found ? found.visit.patientName : found.patient.fullName) || spoken || "The patient";
    return {
      ok: false,
      error: `${name} has no visit today. What should I open?`,
      choices: [
        ...(canBook
          ? [{ label: "Book a walk-in visit for today", name, patientId, newVisit: "walk_in" as const }]
          : []),
        ...(past && "appointmentDate" in past
          ? [
              {
                label: `Visit of ${formatClinicalDate(past.appointmentDate)}`,
                name,
                appointmentId: past.id,
              },
            ]
          : []),
      ],
    };
  };

  const waiting = queue.queue.filter((item) => !NOT_IN_QUEUE.has(item.status));
  useEvaPageBridge("eva-page", {
    pageLabel: "Eva AI",
    ...(visit
      ? {}
      : { activeAppointmentId: null, activePatientId: null, activePatientName: null }),
    activeBranchId: activeBranchId ?? null,
    queueReady: queue.loaded,
    ...(canOpd
      ? {
          onSelectPatient: selectPatient,
          getPatientChoices: () =>
            waiting.slice(0, 6).map((item) => ({
              label: `#${item.tokenNumber} ${item.patientName} · ${item.patientUhid}`,
              name: item.patientName,
              appointmentId: item.id,
            })),
        }
      : {}),
  });

  // A link from another page, or the way back to it, names the visit.
  const [isLinkRead, setIsLinkRead] = React.useState(false);
  const linkedVisit = params.get("appointmentId") || "";
  const linkedPatient = params.get("patientId") || "";
  React.useEffect(() => {
    if (isLinkRead || !isConversationReady) return;
    const isLink =
      Boolean(linkedVisit || linkedPatient) && (!linkedVisit || linkedVisit !== ownAddressVisitId);
    if (isLink && !linkedVisit && !queue.loaded) return;
    const id = isLink
      ? linkedVisit || queue.queue.find((q) => q.patientId === linkedPatient)?.id
      : undefined;
    void Promise.resolve().then(async () => {
      setIsLinkRead(true);
      if (!id) return;
      const res = await openVisit(id);
      if (res.error) toast.error(res.error);
    });
  }, [
    isLinkRead,
    isConversationReady,
    linkedVisit,
    linkedPatient,
    queue.loaded,
    queue.queue,
    openVisit,
  ]);

  // The page shows the patient of the open conversation, also when it was opened elsewhere.
  const talkedAboutId = conversation.visit?.appointmentId ?? null;
  const failedIdRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!isConversationReady || !isLinkRead || opening) return;
    if (talkedAboutId === visitIdRef.current || talkedAboutId === failedIdRef.current) return;
    void Promise.resolve().then(async () => {
      if (!talkedAboutId) return clearVisit();
      const res = await openVisit(talkedAboutId);
      if (res.ok) return;
      failedIdRef.current = talkedAboutId;
      if (visitIdRef.current) clearVisit();
      if (res.error) toast.error(res.error);
    });
  }, [talkedAboutId, isConversationReady, isLinkRead, opening, openVisit, clearVisit]);

  // Alt+E dictates here like it does on every other page, and Escape drops the dictation.
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && command.isListening) {
        command.reset();
        return;
      }
      if (!e.altKey || e.ctrlKey || e.metaKey || e.code !== "KeyE" || command.isBusy) return;
      e.preventDefault();
      void (command.isListening ? command.stopAndRun() : command.startListening());
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [command]);

  const report = (result: Promise<EvaSelectPatientResult>) => {
    void result.then((res) => {
      if (!res.ok && res.error && !res.error.startsWith("No visit was booked")) {
        toast.error(res.error);
      }
    });
  };

  if (access && !canOpd && !canBill) {
    return (
      <div className="m-auto max-w-sm space-y-2 p-6 text-center">
        <ShieldAlert className="mx-auto h-8 w-8 text-slate-400" />
        <p className="text-sm font-semibold text-slate-900">Eva has no forms to open for you</p>
        <p className="text-xs leading-relaxed text-slate-600">
          Ask your clinic administrator for the OPD or Billing page in Staff Access.
        </p>
      </div>
    );
  }

  return (
    <div className="relative flex h-full min-h-0 w-full min-w-0 flex-1 gap-2 overflow-hidden">
      {railOpen && (
        <>
          <button
            type="button"
            aria-label="Close the patient queue"
            onClick={() => setRailOpen(false)}
            className="absolute inset-0 z-30 bg-slate-900/30 lg:hidden"
          />
          <div className="absolute inset-y-0 left-0 z-40 overflow-hidden bg-white shadow-xl lg:static lg:z-auto lg:rounded-xl lg:border lg:border-slate-300/85 lg:shadow-xs print:hidden">
            <EvaQueueRail
              doctors={queue.doctors}
              selectedDoctorId={queue.selectedDoctorId}
              onSelectDoctor={queue.selectDoctor}
              queue={queue.queue}
              activeAppointmentId={visit?.id}
              onSelectVisit={(item) => report(openVisit(item.id))}
              onSelectPatient={(person) =>
                canBook
                  ? report(bookWalkIn(person.id))
                  : toast.error("This patient has no visit today. Ask the desk to book one.")
              }
              onRegister={canRegister ? (name) => report(register(name)) : undefined}
            />
          </div>
        </>
      )}

      {visit ? (
        <EvaPatientView
          key={visit.id}
          visit={visit}
          patient={patient}
          access={access}
          canOpd={canOpd}
          canBill={canBill}
          onToggleQueue={() => setRailOpen((open) => !open)}
          queueCount={waiting.length}
          onClose={startNew}
          onVisitChanged={() => void queue.reload()}
        />
      ) : (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-white sm:rounded-xl sm:border sm:border-slate-300/85 sm:shadow-xs">
          <div className="flex h-12 shrink-0 items-center gap-2 border-b border-slate-200/80 px-3">
            <button
              type="button"
              onClick={() => setRailOpen((open) => !open)}
              aria-pressed={railOpen}
              className="flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer pointer-coarse:h-11"
            >
              <Users className="h-3.5 w-3.5 text-[#2563EB]" />
              {railOpen ? "Hide queue" : "Patient queue"}
              <span className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-[#2563EB]">
                {waiting.length}
              </span>
            </button>
            {opening && (
              <span className="flex items-center gap-1.5 text-xs text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Opening the patient...
              </span>
            )}
            <span className="ml-auto">
              <EvaConversationButtons
                isListOpen={isListOpen}
                onListOpenChange={(open) => setListOpenIn(open ? conversation.id : null)}
                disabled={command.isBusy || command.isListening}
                onStartNew={startNew}
              />
            </span>
          </div>
          {queue.error && (
            <div
              role="alert"
              className="flex shrink-0 items-center gap-2 border-b border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span className="flex-1">{queue.error}</span>
              <button
                type="button"
                onClick={() => void queue.reload()}
                className="font-semibold underline cursor-pointer"
              >
                Try again
              </button>
            </div>
          )}
          {isListOpen ? (
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
              <div className="mx-auto w-full max-w-2xl">
                <EvaConversationList
                  onClose={() => setListOpenIn(null)}
                  onBeforeOpen={command.reset}
                />
              </div>
            </div>
          ) : (
            <EvaStartScreen doctorName={queue.ownDoctor?.fullName} access={access} />
          )}
        </div>
      )}

      <QuickPatientRegistrationModal
        open={booking?.kind === "register"}
        onOpenChange={(open) => {
          if (open) return;
          // After registering, the booking form comes next. Only a cancelled form ends here.
          if (registeredRef.current) registeredRef.current = false;
          else finishBooking(null);
        }}
        aiSeed={booking?.kind === "register" ? booking.seed : null}
        onPatientCreated={(created) => {
          registeredRef.current = true;
          setBooking({ kind: "walk_in", patient: created });
        }}
      />
      <AppointmentBookingModal
        open={booking?.kind === "walk_in"}
        onOpenChange={(open) => {
          if (!open) finishBooking(null);
        }}
        isQuickWalkIn
        initialPatient={booking?.kind === "walk_in" ? booking.patient : null}
        initialDoctorId={
          queue.selectedDoctorId === "all" ? undefined : queue.selectedDoctorId
        }
        onBookSuccess={(booked) => finishBooking(booked)}
      />
    </div>
  );
}
