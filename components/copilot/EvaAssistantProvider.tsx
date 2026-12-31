"use client";

import * as React from "react";
import { isDialogOpen } from "@/components/copilot/EvaLayer";
import { useRouter, usePathname } from "next/navigation";
import { toast } from "sonner";
import type {
  EvaOpdModal,
  EvaPageAction,
  EvaPageContext,
} from "@/modules/ai/copilot/tool-registry";
import type { OpdWorkupReason } from "@/lib/validations/opd-workup";
import { matchQueuePatient } from "@/lib/eva/patient-match";
import { EVA_PAGE_PATH, isEvaPagePath } from "@/lib/eva/eva-page-path";
import { evaConversations } from "@/lib/eva/conversations";
import { billRef, popupRef, rxRef, workupRef } from "@/lib/eva/form-refs";
import { waitUntil } from "@/lib/eva/wait-until";
import { fillScreen, readScreen, type EvaScreenSnapshot } from "@/lib/eva/screen-fields";
import {
  evaStoreActions,
  useEvaMode,
  useEvaMessages,
  useEvaStreaming,
  useEvaVoiceStatus,
  useEvaPageContext,
  useEvaLastError,
  type EvaAssistantMode,
  type EvaVoiceStatus,
  type EvaChatActionCard,
  type EvaChatMessage,
  type EvaFormRef,
  getEvaState,
} from "@/lib/eva/eva-store";

export type {
  EvaAssistantMode,
  EvaVoiceStatus,
  EvaChatActionCard,
  EvaChatMessage,
};

export {
  useEvaMode,
  useEvaMessages,
  useEvaStreaming,
  useEvaVoiceStatus,
  useEvaPageContext,
  useEvaLastError,
  evaStoreActions,
};

export interface EvaPatientChoice {
  label: string;
  /** The patient's name, where the label says more than that. */
  name?: string;
  appointmentId?: string;
  patientId?: string;
  /** The patient has no visit today, so one is booked in the clinic's own form first. */
  newVisit?: "walk_in" | "register";
}

/** Outcome of one screen action. `error` can accompany `ok: true` when only part was done. */
export interface EvaActionResult {
  ok: boolean;
  label?: string;
  error?: string;
  /** Several patients fit the spoken name, so the user has to pick one. */
  choices?: EvaPatientChoice[];
  /** The built-in form that was filled. The conversation shows it as a card. */
  form?: EvaFormRef;
  /** What the person has to know about a step that worked. */
  note?: string;
}

export interface EvaSelectPatientResult {
  ok: boolean;
  appointmentId?: string;
  patientName?: string;
  error?: string;
  choices?: EvaPatientChoice[];
}

type HandlerResult = boolean | void | EvaActionResult;

interface EvaActionRunState {
  targetAppointmentId: string | null;
  /** The prescription was filled and still has to be checked and saved by the person. */
  rxOpened: boolean;
  /** The run itself went from the patient's forms to another page, so it may also go back. */
  leftOpd: boolean;
  home: string;
}

/**
 * Executes the actions of one spoken command in order. It remembers which patient the
 * command is for, so a failed or ambiguous selection stops the later form actions instead
 * of writing them into another patient's record.
 */
export interface EvaActionRun {
  run: (action: EvaPageAction) => Promise<EvaActionResult>;
  /** Actions that were held back because the patient has to be picked first. */
  heldActions: () => EvaPageAction[];
  /** What a following run of the same request has to know. */
  state: () => EvaActionRunState;
}

export interface EvaPageBridge {
  pageLabel?: string;
  activeAppointmentId?: string | null;
  activePatientId?: string | null;
  activePatientName?: string | null;
  activeDoctorId?: string | null;
  /** True once the OPD queue has loaded, so a name can be matched against it. */
  queueReady?: boolean;
  /** Appointment whose saved forms have finished loading into the OPD workspace. */
  workupReadyAppointmentId?: string | null;
  /** Why the saved forms of the open patient could not be loaded. */
  workupLoadProblem?: string | null;
  activeWorkupReason?: OpdWorkupReason | null;
  availableWorkupReasons?: OpdWorkupReason[];
  activeBranchId?: string | null;
  activeWorkupStatus?: "DRAFT" | "FINALIZED" | null;
  dirtyWorkups?: OpdWorkupReason[];
  openModal?: "rx" | "billing" | "print" | null;
  filledFieldKeys?: string[];
  moduleState?: Record<string, string | number | boolean | null>;
  onSelectPatient?: (args: {
    appointmentId?: string;
    patientId?: string;
    query?: string;
    patientName?: string;
    newVisit?: EvaPatientChoice["newVisit"];
  }) => Promise<EvaSelectPatientResult>;
  /** Who a dictation without a name can be for. It is kept until one of them is picked. */
  getPatientChoices?: () => EvaPatientChoice[];
  onSwitchOrAddWorkup?: (reason: OpdWorkupReason) => HandlerResult;
  onPatchWorkup?: (
    patch: Record<string, unknown>,
    workupReason?: OpdWorkupReason,
    summary?: string,
    overwrite?: boolean,
    clear?: string[]
  ) => HandlerResult;
  /** Values on the open form, read at the moment a command is sent. */
  getFormValues?: () => Record<string, unknown>;
  /** The prescription on screen, read at the moment a command is sent. */
  getRxValues?: () => Record<string, unknown>;
  onSaveWorkup?: () => Promise<EvaActionResult>;
  onOpenModal?: (modal: Exclude<EvaOpdModal, "billing">) => HandlerResult;
  /** Shows another page's form as a tab here. False when that page has to be opened itself. */
  onShowPage?: (href: string) => boolean;
  /** Opens the clinic's prescription form for the open patient, like the Prescription button. */
  onOpenPrescription?: () => void;
  onPrefillRx?: (payload: Extract<EvaPageAction, { type: "OPD_PREFILL_RX" }>) => HandlerResult;
  onAppointmentsControl?: (
    payload: Extract<EvaPageAction, { type: "APPOINTMENTS_CONTROL" }>
  ) => HandlerResult | Promise<HandlerResult>;
  onPatientsControl?: (
    payload: Extract<EvaPageAction, { type: "PATIENTS_CONTROL" }>
  ) => HandlerResult | Promise<HandlerResult>;
  onBillingControl?: (
    payload: Extract<EvaPageAction, { type: "BILLING_CONTROL" }>
  ) => HandlerResult | Promise<HandlerResult>;
  onInventoryControl?: (
    payload: Extract<EvaPageAction, { type: "INVENTORY_CONTROL" }>
  ) => HandlerResult | Promise<HandlerResult>;
}

interface EvaBridgeContextValue {
  registerPageBridge: (id: string, bridge: EvaPageBridge) => () => void;
  unregisterPageBridge: (id: string) => void;
  /** Page context plus what the open form, prescription or pop-up holds right now. */
  captureRequestContext: () => EvaPageContext;
  /**
   * Goes on in the conversation of the patient on the screen, then reads the context. Call it
   * when a person sends a request.
   */
  prepareRequest: () => Promise<EvaPageContext>;
  /** Call once per command, after `captureRequestContext`, when the command is sent. */
  createActionRun: (previous?: EvaActionRun) => EvaActionRun;
  /** Resolves when the page or pop-up that just opened has stopped changing. */
  waitForScreen: () => Promise<void>;
  /** Brings a form from a card in the conversation back on the screen. */
  showForm: (form: EvaFormRef) => Promise<EvaActionResult>;
}

const EvaBridgeContext = React.createContext<EvaBridgeContextValue | null>(null);

function mergeBridges(map: Map<string, EvaPageBridge>): EvaPageBridge {
  const merged: Record<string, unknown> = {};
  for (const bridge of map.values()) {
    for (const [key, value] of Object.entries(bridge)) {
      if (value !== undefined) merged[key] = value;
    }
  }
  return merged;
}

const NOT_ON_OPD_PAGE = new Set<EvaPageAction["type"]>([
  "SCREEN_FILL",
  "OPD_SELECT_PATIENT",
  "OPD_PREFILL_BILLING",
]);

/** Stays until it is used, away from the save and approve buttons at the top of the forms. */
const WAITING_TOAST = { duration: Infinity, position: "bottom-left", closeButton: true } as const;

const PAGE_OPEN_TIMEOUT_MS = 20_000;
const PATIENT_LOAD_TIMEOUT_MS = 15_000;
const FORM_OPEN_TIMEOUT_MS = 8_000;

function whichPatient(choices: EvaPatientChoice[]): { choices: EvaPatientChoice[]; error: string } {
  return {
    choices,
    error:
      choices.length > 0
        ? "Which patient is this for? Pick one or say the name."
        : "Which patient is this for? Say the name or the MRD number.",
  };
}

function toActionResult(result: HandlerResult, label: string, failure: string): EvaActionResult {
  if (result && typeof result === "object") {
    return result.ok ? { label, ...result } : { ...result, error: result.error || failure };
  }
  return result === false ? { ok: false, error: failure } : { ok: true, label };
}

function buildPageContext(pathname: string, mergedBridge: EvaPageBridge): EvaPageContext {
  return {
    // EVA's page holds the OPD forms as tabs, so commands are planned for it as for OPD.
    pathname: isEvaPagePath(pathname) && mergedBridge.onSelectPatient ? "/opd" : pathname,
    pageLabel: mergedBridge.pageLabel,
    activeAppointmentId: mergedBridge.activeAppointmentId ?? null,
    activePatientId: mergedBridge.activePatientId ?? null,
    activePatientName: mergedBridge.activePatientName ?? null,
    activeWorkupReason: mergedBridge.activeWorkupReason ?? null,
    availableWorkupReasons: mergedBridge.availableWorkupReasons,
    activeBranchId: mergedBridge.activeBranchId ?? null,
    activeWorkupStatus: mergedBridge.activeWorkupStatus ?? null,
    dirtyWorkups: mergedBridge.dirtyWorkups,
    openModal: mergedBridge.openModal ?? null,
    filledFieldKeys: mergedBridge.filledFieldKeys,
    moduleState: mergedBridge.moduleState,
  };
}

/**
 * EvaAssistantProvider
 * Zero-state, ref-backed bridge registry. Volatile UI/chat/voice state lives in
 * `lib/eva/eva-store.ts` via `useSyncExternalStore` so streaming chat tokens or
 * voice dock status updates never re-render DashboardShell, AppSidebar, AppTopbar,
 * or active page routes.
 */
export function EvaAssistantProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname() || "/dashboard";

  const routerRef = React.useRef(router);
  const pathnameRef = React.useRef(pathname);
  const bridgesRef = React.useRef<Map<string, EvaPageBridge>>(new Map());

  React.useEffect(() => {
    routerRef.current = router;
  }, [router]);

  const syncPageContext = React.useCallback(() => {
    const merged = mergeBridges(bridgesRef.current);
    evaStoreActions.setPageContext(buildPageContext(pathnameRef.current, merged));
  }, []);

  React.useEffect(() => {
    pathnameRef.current = pathname;
    syncPageContext();
  }, [pathname, syncPageContext]);

  const unregisterPageBridge = React.useCallback(
    (id: string) => {
      if (!bridgesRef.current.has(id)) return;
      bridgesRef.current.delete(id);
      syncPageContext();
    },
    [syncPageContext]
  );

  const registerPageBridge = React.useCallback(
    (id: string, bridge: EvaPageBridge) => {
      bridgesRef.current.set(id, bridge);
      syncPageContext();
      return () => {
        unregisterPageBridge(id);
      };
    },
    [syncPageContext, unregisterPageBridge]
  );

  const screenRef = React.useRef<EvaScreenSnapshot | null>(null);

  const captureRequestContext = React.useCallback((): EvaPageContext => {
    const merged = mergeBridges(bridgesRef.current);
    const snapshot = readScreen();
    // The OPD forms have their own commands, so their boxes are not listed a second time.
    const isOpdForm =
      Boolean(merged.getFormValues) &&
      !snapshot?.screen.isPopup &&
      merged.openModal !== "billing";
    screenRef.current = isOpdForm ? null : snapshot;
    return {
      ...buildPageContext(pathnameRef.current, merged),
      conversationPatient: getEvaState().conversation.visit,
      activeWorkupSummary: merged.getFormValues?.() ?? null,
      rxSummary: merged.getRxValues?.() ?? null,
      screen: screenRef.current?.screen.fields.length ? screenRef.current.screen : null,
    };
  }, []);

  const prepareRequest = React.useCallback(async () => {
    const { activePatientId, activePatientName, activeAppointmentId } = mergeBridges(
      bridgesRef.current
    );
    if (activePatientId) {
      await evaConversations.openForVisit({
        patientId: activePatientId,
        patientName: activePatientName || "",
        appointmentId: activeAppointmentId ?? null,
      });
    }
    return captureRequestContext();
  }, [captureRequestContext]);

  const waitForScreen = React.useCallback(async () => {
    const look = () => {
      const screen = readScreen()?.screen;
      return JSON.stringify([
        pathnameRef.current,
        screen?.title,
        screen?.fields.map((f) => [f.label, f.options?.length]),
      ]);
    };
    const deadline = Date.now() + 6000;
    let last = look();
    let calm = 0;
    while (calm < 4 && Date.now() < deadline) {
      await new Promise((resolve) => window.setTimeout(resolve, 120));
      const now = look();
      calm = now === last ? calm + 1 : 0;
      last = now;
    }
  }, []);

  const createActionRun = React.useCallback((previous?: EvaActionRun): EvaActionRun => {
    const before = previous?.state();
    const bridge = () => mergeBridges(bridgesRef.current);
    const screen = screenRef.current;
    // The patient on screen when the command was sent. Form actions only ever apply to this
    // patient, or to one that the command itself selects.
    let targetAppointmentId = before?.targetAppointmentId ?? bridge().activeAppointmentId ?? null;
    const isOnPrescription = (b: EvaPageBridge) =>
      Boolean(b.getRxValues && b.activeAppointmentId && !b.onSelectPatient);
    // The prescription is written on a page of its own, and the forms of the same visit are
    // one step back from it.
    let leftOpd = before?.leftOpd ?? isOnPrescription(bridge());
    /** Where this request opens its patients: EVA's own page or the OPD page. */
    const home = before?.home ?? (isEvaPagePath(pathnameRef.current) ? EVA_PAGE_PATH : "/opd");
    let stopReason: string | null = null;
    let rxOpened = before?.rxOpened ?? false;
    const held: EvaPageAction[] = [];

    const goTo = (href: string) => {
      const isHome = (path: string) => path.split("?")[0] === home;
      if (isHome(pathnameRef.current) && !isHome(href)) leftOpd = true;
      // The command goes on in the sticky window, because EVA's page is left behind.
      if (isEvaPagePath(pathnameRef.current)) evaStoreActions.setMode("dictate");
      routerRef.current.push(href);
    };

    const openPage = async (route: string, isReady: (b: EvaPageBridge) => boolean, href = route) => {
      if (isReady(bridge())) return true;
      goTo(href);
      return waitUntil(() => isReady(bridge()), PAGE_OPEN_TIMEOUT_MS);
    };

    /**
     * Opening another page now would hide the prescription that the same request just
     * filled, before it was checked. The step waits behind a button instead.
     */
    const afterPrescription = (
      title: string,
      button: string,
      open: () => Promise<EvaActionResult>
    ): EvaActionResult => {
      toast(title, {
        description: "Check and save the prescription first, then continue.",
        ...WAITING_TOAST,
        action: {
          label: button,
          onClick: () => {
            void open().then((res) => {
              if (res.error) toast.warning(res.error, { duration: 10000 });
            });
          },
        },
      });
      return { ok: true, error: `${title}. Check and save the prescription first, then tap ${button}.` };
    };

    /** The filled prescription is kept as a draft, so the run may go on and it is found again. */
    const remindOfPrescription = () => {
      const b = bridge();
      if (!rxOpened || !isOnPrescription(b)) return;
      rxOpened = false;
      const query = new URLSearchParams({
        ...(b.activePatientId ? { patientId: b.activePatientId } : {}),
        ...(b.activeAppointmentId ? { appointmentId: b.activeAppointmentId } : {}),
        ...(b.activeDoctorId ? { doctorId: b.activeDoctorId } : {}),
      });
      toast(`The prescription${b.activePatientName ? ` for ${b.activePatientName}` : ""} is waiting`, {
        description: "It is filled in but not saved or approved yet.",
        ...WAITING_TOAST,
        action: {
          label: "Open prescription",
          onClick: () => routerRef.current.push(`/opd/prescription?${query}`),
        },
      });
    };

    /** Opens the prescription form of the open patient and waits until it can be filled. */
    const openPrescription = async (): Promise<EvaActionResult> => {
      // Where the prescription is a tab, it is brought to the front even if it is ready.
      if (!bridge().onPrefillRx || bridge().onOpenPrescription) {
        if (!isOnPrescription(bridge())) {
          const problem = await checkWorkspace();
          if (problem) return { ok: false, error: problem };
          if (!bridge().onOpenPrescription) {
            return { ok: false, error: "The prescription form is not available on this page." };
          }
          if (pathnameRef.current === "/opd") leftOpd = true;
          bridge().onOpenPrescription!();
        }
        const ready = await waitUntil(() => Boolean(bridge().onPrefillRx), PAGE_OPEN_TIMEOUT_MS);
        if (!ready) {
          return { ok: false, error: "The prescription form did not open. Please try again." };
        }
      }
      const problem = await checkPatient();
      return problem ? { ok: false, error: problem } : { ok: true };
    };

    /** Back to the patient of this request, when a step of it went to another page. */
    const returnToPatient = async () => {
      const here = bridge();
      if (!targetAppointmentId || !leftOpd) return;
      if (here.onSelectPatient && here.activeAppointmentId === targetAppointmentId) return;
      remindOfPrescription();
      if (!(await openPage(home, (b) => Boolean(b.onSelectPatient)))) return;
      await waitUntil(() => bridge().queueReady === true, PATIENT_LOAD_TIMEOUT_MS);
      if (bridge().activeAppointmentId !== targetAppointmentId) {
        await bridge().onSelectPatient!({ appointmentId: targetAppointmentId });
        await waitUntil(
          () => bridge().activeAppointmentId === targetAppointmentId,
          PATIENT_LOAD_TIMEOUT_MS
        );
      }
      leftOpd = false;
    };

    const checkPatient = async (): Promise<string | null> => {
      if (!targetAppointmentId) {
        return "Tell me which patient first, for example \"Open Priya and fill the refraction form\".";
      }
      if (bridge().activeAppointmentId !== targetAppointmentId) {
        return "The open patient changed while I was working, so I did not fill anything. Please dictate again.";
      }
      return null;
    };

    const checkWorkspace = async (): Promise<string | null> => {
      const problem = await checkPatient();
      if (problem) return problem;
      if (!bridge().onSelectPatient) return "Go back to the patient's forms to fill them.";
      const ready = await waitUntil(
        () =>
          bridge().workupReadyAppointmentId === targetAppointmentId ||
          Boolean(bridge().workupLoadProblem),
        PATIENT_LOAD_TIMEOUT_MS
      );
      const loadProblem = bridge().workupLoadProblem;
      if (loadProblem) return loadProblem;
      if (!ready) return "The patient's saved forms did not finish loading, so I did not fill anything.";
      return checkPatient();
    };

    /** The open patient, when the spoken name is theirs or no name was said. */
    const activePatientFor = (patientQuery?: string) => {
      const b = bridge();
      if (!b.activePatientId || !b.activeAppointmentId) return null;
      const active = {
        id: b.activeAppointmentId,
        patientId: b.activePatientId,
        patientName: b.activePatientName,
      };
      return !patientQuery || matchQueuePatient([active], { query: patientQuery }).kind === "match"
        ? active
        : null;
    };

    const openBilling = async (
      action: Extract<EvaPageAction, { type: "BILLING_CONTROL" }>
    ): Promise<EvaActionResult> => {
      const talkedAbout = getEvaState().conversation.visit;
      const isForNobody =
        action.prefillInvoice &&
        !action.prefillInvoice.patientId &&
        !action.prefillInvoice.patientQuery &&
        !bridge().activePatientId;
      const bill =
        isForNobody && talkedAbout
          ? {
              ...action.prefillInvoice,
              patientId: talkedAbout.patientId,
              appointmentId: talkedAbout.appointmentId ?? undefined,
            }
          : action.prefillInvoice;
      // On EVA's page the bill of the open patient is a tab. The register and other
      // patients' bills are on the Billing page.
      const billPatient = bridge().onSelectPatient ? activePatientFor(bill?.patientQuery) : null;
      const fitsTab =
        Boolean(bill && billPatient) &&
        action.activeTab !== "history" &&
        (!bill?.patientId || bill.patientId === billPatient?.patientId);
      const { patientId, appointmentId, doctorId } = bill ?? {};
      const query = new URLSearchParams({
        ...(patientId ? { patientId } : {}),
        ...(appointmentId ? { appointmentId } : {}),
        ...(doctorId ? { doctorId } : {}),
      }).toString();
      const opened = await openPage(
        "/billing",
        (b) =>
          Boolean(b.onBillingControl) &&
          (fitsTab || (!b.onSelectPatient && (!patientId || b.activePatientId === patientId))),
        query ? `/billing?${query}` : "/billing"
      );
      if (!opened) return { ok: false, error: "The Billing page did not open. Please try again." };
      const result = toActionResult(
        await bridge().onBillingControl!(
          fitsTab
            ? { ...action, prefillInvoice: { ...bill, patientQuery: undefined } }
            : { ...action, prefillInvoice: bill }
        ),
        bill ? "Filled the bill for review" : "Updated Billing",
        "Could not update the Billing page."
      );
      return result.ok && bill?.items?.length
        ? { ...result, form: billRef(bill.items) }
        : result;
    };

    const runModule = async <T extends EvaPageAction>(
      action: T,
      route: string,
      name: string,
      getHandler: (
        b: EvaPageBridge
      ) => ((payload: T) => HandlerResult | Promise<HandlerResult>) | undefined
    ): Promise<EvaActionResult> => {
      const open = async () => {
        const opened = await openPage(route, (b) => Boolean(getHandler(b)));
        if (!opened) return { ok: false, error: `The ${name} page did not open. Please try again.` };
        return toActionResult(
          await getHandler(bridge())!(action),
          `Updated ${name}`,
          `Could not update the ${name} page.`
        );
      };
      return rxOpened && !getHandler(bridge())
        ? afterPrescription(`${name} is next`, `Open ${name}`, open)
        : open();
    };

    const execute = async (action: EvaPageAction): Promise<EvaActionResult> => {
      switch (action.type) {
        case "NAVIGATE":
          {
            const target = action.href.split("?")[0];
            const open = async (): Promise<EvaActionResult> => {
              if (bridge().onShowPage?.(action.href)) {
                return { ok: true, label: `Opened ${action.label}` };
              }
              if (pathnameRef.current !== target) goTo(action.href);
              return (await waitUntil(() => pathnameRef.current === target, PAGE_OPEN_TIMEOUT_MS))
                ? { ok: true, label: `Opened ${action.label}` }
                : { ok: false, error: `${action.label} did not open. Please try again.` };
            };
            return rxOpened && pathnameRef.current !== target
              ? afterPrescription(`${action.label} is next`, "Open", open)
              : open();
          }

        case "OPEN_FORM": {
          const formId = crypto.randomUUID();
          if (!evaStoreActions.openForm(action.form, formId)) {
            return {
              ok: false,
              error: `The ${action.label} is already open. Say which box to change.`,
            };
          }
          await waitUntil(isDialogOpen, FORM_OPEN_TIMEOUT_MS);
          return {
            ok: true,
            label: `Opened the ${action.label}`,
            form: popupRef(formId, action.form, action.label),
            note: action.note,
          };
        }

        case "OPD_SELECT_PATIENT": {
          remindOfPrescription();
          const opened = await openPage(home, (b) => Boolean(b.onSelectPatient));
          if (!opened) return { ok: false, error: "The patient list did not open. Please try again." };
          await waitUntil(() => bridge().queueReady === true, PATIENT_LOAD_TIMEOUT_MS);
          if (!action.appointmentId && !action.patientId && !action.query && !action.patientName) {
            return { ok: false, ...whichPatient(bridge().getPatientChoices?.() ?? []) };
          }
          const selected = await bridge().onSelectPatient!({
            appointmentId: action.appointmentId,
            patientId: action.patientId,
            query: action.query,
            patientName: action.patientName,
            newVisit: action.newVisit,
          });
          const spokenName = action.query || action.patientName || "that patient";
          if (!selected.ok || !selected.appointmentId) {
            return {
              ok: false,
              choices: selected.choices,
              error: selected.error || `I could not find ${spokenName} in OPD.`,
            };
          }
          targetAppointmentId = selected.appointmentId;
          const shown = await waitUntil(
            () => bridge().activeAppointmentId === selected.appointmentId,
            PATIENT_LOAD_TIMEOUT_MS
          );
          return shown
            ? { ok: true, label: `Opened ${selected.patientName || spokenName}` }
            : { ok: false, error: `${selected.patientName || spokenName} did not open in time.` };
        }

        case "OPD_SWITCH_WORKUP": {
          const problem = await checkWorkspace();
          if (problem) return { ok: false, error: problem };
          return toActionResult(
            bridge().onSwitchOrAddWorkup?.(action.workupReason) ?? false,
            `Opened ${action.label} form`,
            `Could not open the ${action.label} form.`
          );
        }

        case "OPD_PATCH_WORKUP": {
          const problem = await checkWorkspace();
          if (problem) return { ok: false, error: problem };
          const reason = action.workupReason ?? bridge().activeWorkupReason;
          const patched = toActionResult(
            bridge().onPatchWorkup?.(
              action.patch,
              action.workupReason,
              action.summary,
              action.overwrite,
              action.clear
            ) ?? false,
            action.summary,
            "Could not fill the form."
          );
          return patched.ok && reason
            ? { ...patched, form: workupRef(reason, action.summary) }
            : patched;
        }

        case "OPD_SAVE_WORKUP": {
          const problem = await checkWorkspace();
          if (problem) return { ok: false, error: problem };
          return (
            (await bridge().onSaveWorkup?.()) ?? { ok: false, error: "Could not save the form." }
          );
        }

        case "OPD_OPEN_MODAL": {
          const problem = await checkPatient();
          if (problem) return { ok: false, error: problem };
          if (action.modal === "billing") {
            const b = bridge();
            return openBilling({
              type: "BILLING_CONTROL",
              activeTab: "create",
              prefillInvoice: {
                patientId: b.activePatientId ?? undefined,
                appointmentId: targetAppointmentId ?? undefined,
                doctorId: b.activeDoctorId ?? undefined,
              },
            });
          }
          if (action.modal === "rx") {
            const opened = await openPrescription();
            if (!opened.ok) return opened;
            return toActionResult(
              bridge().onOpenModal?.("rx") ?? true,
              "Opened Prescription",
              "Could not open Prescription."
            );
          }
          const name = {
            print: "Print Preview",
            allergy: "Allergies",
            report: "Patient Report",
            upload: "Upload Document",
          }[action.modal];
          return toActionResult(
            bridge().onOpenModal?.(action.modal) ?? false,
            `Opened ${name}`,
            `Could not open ${name}.`
          );
        }

        case "OPD_PREFILL_RX": {
          const problem = await checkPatient();
          if (problem) return { ok: false, error: problem };
          const opened = await openPrescription();
          if (!opened.ok) return opened;
          const result = toActionResult(
            bridge().onPrefillRx!(action),
            action.summary,
            "Could not fill the prescription."
          );
          rxOpened = result.ok;
          return result.ok ? { ...result, form: rxRef(action) } : result;
        }

        case "OPD_PREFILL_BILLING": {
          const b = bridge();
          const active =
            b.activeAppointmentId === targetAppointmentId
              ? activePatientFor(action.patientQuery)
              : null;
          // Without a name the bill is for the patient of the conversation, see `openBilling`.
          if (!active && !action.patientQuery && !getEvaState().conversation.visit) {
            return { ok: false, error: (await checkPatient()) ?? "Tell me who the bill is for." };
          }
          const billing: Extract<EvaPageAction, { type: "BILLING_CONTROL" }> = {
            type: "BILLING_CONTROL",
            activeTab: "create",
            prefillInvoice: {
              ...(active
                ? {
                    patientId: active.patientId,
                    appointmentId: active.id,
                    doctorId: b.activeDoctorId ?? undefined,
                  }
                : { patientQuery: action.patientQuery }),
              items: action.items,
              addToExisting: action.addToExisting,
              discountPercent: action.discountPercent,
              paymentMode: action.paymentMode,
            },
          };
          // As tabs, the prescription and the bill are open side by side.
          const isTab = Boolean(active && b.onSelectPatient && b.onBillingControl);
          if (!rxOpened || isTab) return openBilling(billing);
          return afterPrescription("Bill ready to open", "Open bill", () => openBilling(billing));
        }

        case "SCREEN_FILL": {
          const { filled, problems } = await fillScreen(
            screen,
            action.fields,
            action.overwrite === true
          );
          return {
            ok: filled.length > 0,
            label: `Filled ${filled.join(", ")}`,
            ...(problems.length > 0 ? { error: problems.join(" ") } : {}),
          };
        }

        case "APPOINTMENTS_CONTROL":
          return runModule(action, "/appointments", "Appointments", (b) => b.onAppointmentsControl);
        case "PATIENTS_CONTROL":
          return runModule(action, "/patients", "Patients", (b) => b.onPatientsControl);
        case "BILLING_CONTROL":
          return openBilling(action);
        case "INVENTORY_CONTROL":
          return runModule(action, "/inventory", "Inventory", (b) => b.onInventoryControl);
      }
    };

    /** The conversation goes on with the patient that this step was for. */
    const followPatient = async () => {
      const b = bridge();
      if (!b.activePatientId) return;
      await evaConversations.openForVisit({
        patientId: b.activePatientId,
        patientName: b.activePatientName || "",
        appointmentId: b.activeAppointmentId ?? null,
      });
    };

    /**
     * Opens the patient's forms for a step that needs them, when the person is on another page
     * and named nobody: the patient on the screen, or else the one the conversation is about.
     */
    const openTalkedAbout = async (): Promise<EvaActionResult | null> => {
      const b = bridge();
      const { visit } = getEvaState().conversation;
      const appointmentId =
        targetAppointmentId ??
        (visit && (!b.activePatientId || b.activePatientId === visit.patientId)
          ? visit.appointmentId
          : null);
      if (!appointmentId) return null;
      return execute({ type: "OPD_SELECT_PATIENT", appointmentId });
    };

    return {
      heldActions: () => [...held],
      state: () => ({ targetAppointmentId, rxOpened, leftOpd, home }),
      run: async (action) => {
        const isPatientAction = action.type.startsWith("OPD_") || action.type === "SCREEN_FILL";
        const needsOpd = isPatientAction && !NOT_ON_OPD_PAGE.has(action.type);
        if (stopReason && isPatientAction && action.type !== "OPD_SELECT_PATIENT") {
          held.push(action);
          return { ok: false };
        }
        const here = bridge();
        const staysOnPrescription =
          isOnPrescription(here) &&
          here.activeAppointmentId === targetAppointmentId &&
          (action.type === "OPD_PREFILL_RX" ||
            (action.type === "OPD_OPEN_MODAL" && ["rx", "print", "billing"].includes(action.modal)));
        const isSelect = action.type === "OPD_SELECT_PATIENT";
        const hasNoForms =
          !targetAppointmentId || (!here.onSelectPatient && !leftOpd && !staysOnPrescription);
        if (needsOpd && !isSelect && hasNoForms) {
          const opened = await openTalkedAbout();
          if (opened && !opened.ok) return opened;
          if (opened) await followPatient();
        }
        const needsPatient =
          isPatientAction &&
          !targetAppointmentId &&
          action.type !== "OPD_SELECT_PATIENT" &&
          action.type !== "SCREEN_FILL" &&
          !(
            action.type === "OPD_PREFILL_BILLING" &&
            (action.patientQuery || getEvaState().conversation.visit)
          );
        const choices = needsPatient ? bridge().getPatientChoices?.() : undefined;
        if (choices) {
          stopReason = "Patient not selected";
          held.push(action);
          return {
            ok: false,
            ...whichPatient(choices),
          };
        }
        if (needsOpd && !staysOnPrescription) await returnToPatient();
        const result = await execute(action);
        if (action.type === "OPD_SELECT_PATIENT") {
          stopReason = result.ok ? null : result.error || "Patient not selected";
        }
        if (result.ok && (isPatientAction || result.form?.kind === "bill")) {
          await followPatient();
          // Eva's page opens later with the form that was filled last, on whichever page.
          const { conversation } = getEvaState();
          const kind = result.form?.kind;
          if (kind && kind !== "popup" && conversation.visit) {
            evaStoreActions.updateConversation(conversation.id, {
              tab: kind === "workup" ? null : kind,
            });
          }
        }
        return result;
      },
    };
  }, []);

  const showForm = React.useCallback(async (form: EvaFormRef): Promise<EvaActionResult> => {
    if (form.kind === "popup") {
      if (form.saved || !form.request) return { ok: false, error: "This form was saved." };
      evaStoreActions.openForm(form.request, form.key.replace(/^popup:/, ""));
      return { ok: true };
    }
    const bridge = () => mergeBridges(bridgesRef.current);
    const { conversation } = getEvaState();
    const { visit } = conversation;
    if (!visit) return { ok: false, error: "The patient of this form is not known." };
    if (!visit.appointmentId) {
      // Without a visit there are no OPD forms, only the bill of this patient.
      routerRef.current.push(`/billing?patientId=${visit.patientId}`);
      return { ok: true };
    }
    evaStoreActions.updateConversation(conversation.id, {
      tab: form.kind === "workup" ? null : form.kind,
    });
    if (!isEvaPagePath(pathnameRef.current)) {
      evaStoreActions.setMode("closed");
      evaConversations.goOn();
      routerRef.current.push(EVA_PAGE_PATH);
    }
    if (form.kind !== "workup" || !form.workupReason) return { ok: true };
    const isOpen = await waitUntil(
      () =>
        isEvaPagePath(pathnameRef.current) &&
        bridge().workupReadyAppointmentId === visit.appointmentId,
      PAGE_OPEN_TIMEOUT_MS
    );
    return isOpen && bridge().onSwitchOrAddWorkup?.(form.workupReason) !== false
      ? { ok: true }
      : { ok: false, error: "The form did not open. Please try again." };
  }, []);

  // Stable context object: never changes identity across chats, voice states, or page transitions.
  const bridgeApi = React.useMemo<EvaBridgeContextValue>(
    () => ({
      registerPageBridge,
      unregisterPageBridge,
      captureRequestContext,
      prepareRequest,
      createActionRun,
      waitForScreen,
      showForm,
    }),
    [
      registerPageBridge,
      unregisterPageBridge,
      captureRequestContext,
      prepareRequest,
      createActionRun,
      waitForScreen,
      showForm,
    ]
  );

  return (
    <EvaBridgeContext.Provider value={bridgeApi}>{children}</EvaBridgeContext.Provider>
  );
}

/**
 * Stable bridge-only hook for components that need `createActionRun` or
 * `registerPageBridge` without subscribing to chat/voice state changes.
 */
export function useEvaBridgeActions(): EvaBridgeContextValue {
  const ctx = React.useContext(EvaBridgeContext);
  if (!ctx) {
    throw new Error("useEvaBridgeActions must be used within EvaAssistantProvider");
  }
  return ctx;
}

/**
 * Backwards-compatible hook subscribing to Eva store slices + stable bridge API.
 * Prefer granular hooks (`useEvaMode`, `useEvaMessages`, `useEvaStreaming`,
 * `useEvaPageContext`, `useEvaBridgeActions`) in hot leaf components.
 */
export function useEvaAssistant() {
  const bridge = useEvaBridgeActions();
  const mode = useEvaMode();
  const messages = useEvaMessages();
  const isStreaming = useEvaStreaming();
  const voiceStatus = useEvaVoiceStatus();
  const pageContext = useEvaPageContext();
  const lastError = useEvaLastError();

  return React.useMemo(
    () => ({
      mode,
      setMode: evaStoreActions.setMode,
      messages,
      setMessages: evaStoreActions.setMessages,
      isStreaming,
      setIsStreaming: evaStoreActions.setIsStreaming,
      voiceStatus,
      setVoiceStatus: evaStoreActions.setVoiceStatus,
      lastError,
      setLastError: evaStoreActions.setLastError,
      pageContext,
      registerPageBridge: bridge.registerPageBridge,
      unregisterPageBridge: bridge.unregisterPageBridge,
      createActionRun: bridge.createActionRun,
    }),
    [mode, messages, isStreaming, voiceStatus, lastError, pageContext, bridge]
  );
}

/**
 * Allows any CRM page or workspace component to expose live context & reversible UI actions
 * to the floating Eva AI voice dock and chat card without triggering shell re-renders.
 */
export function useEvaPageBridge(id: string, bridge: EvaPageBridge | null) {
  const ctx = React.useContext(EvaBridgeContext);
  const registerPageBridge = ctx?.registerPageBridge ?? null;
  const latestRef = React.useRef<EvaPageBridge | null>(bridge);
  React.useEffect(() => {
    latestRef.current = bridge;
  }, [bridge]);

  const hasBridge = Boolean(bridge);
  const pageLabel = bridge?.pageLabel;
  const activeAppointmentId = bridge?.activeAppointmentId;
  const activePatientId = bridge?.activePatientId;
  const activePatientName = bridge?.activePatientName;
  const activeWorkupReason = bridge?.activeWorkupReason;
  const activeBranchId = bridge?.activeBranchId;
  const activeWorkupStatus = bridge?.activeWorkupStatus;
  const activeDoctorId = bridge?.activeDoctorId;
  const queueReady = bridge?.queueReady;
  const workupReadyAppointmentId = bridge?.workupReadyAppointmentId;
  const workupLoadProblem = bridge?.workupLoadProblem;
  const openModal = bridge?.openModal;
  const dirtyWorkupsKey = bridge?.dirtyWorkups?.join(",") ?? "";
  const availableWorkupReasonsKey = bridge?.availableWorkupReasons?.join(",") ?? "";
  const filledFieldKeysKey = bridge?.filledFieldKeys?.join(",") ?? "";
  const moduleStateKey = bridge?.moduleState ? JSON.stringify(bridge.moduleState) : "";
  const hasSelectPatient = Boolean(bridge?.onSelectPatient);
  const hasSwitchOrAddWorkup = Boolean(bridge?.onSwitchOrAddWorkup);
  const hasPatchWorkup = Boolean(bridge?.onPatchWorkup);
  const hasFormValues = Boolean(bridge?.getFormValues);
  const hasRxValues = Boolean(bridge?.getRxValues);
  const hasOpenModal = Boolean(bridge?.onOpenModal);
  const hasPrefillRx = Boolean(bridge?.onPrefillRx);
  const hasOpenPrescription = Boolean(bridge?.onOpenPrescription);
  const hasShowPage = Boolean(bridge?.onShowPage);
  const hasPatientChoices = Boolean(bridge?.getPatientChoices);
  const hasSaveWorkup = Boolean(bridge?.onSaveWorkup);
  const hasAppointmentsControl = Boolean(bridge?.onAppointmentsControl);
  const hasPatientsControl = Boolean(bridge?.onPatientsControl);
  const hasBillingControl = Boolean(bridge?.onBillingControl);
  const hasInventoryControl = Boolean(bridge?.onInventoryControl);

  React.useEffect(() => {
    if (!registerPageBridge || !hasBridge) return;
    return registerPageBridge(id, {
      ...(pageLabel !== undefined ? { pageLabel } : {}),
      ...(activeAppointmentId !== undefined ? { activeAppointmentId } : {}),
      ...(activePatientId !== undefined ? { activePatientId } : {}),
      ...(activePatientName !== undefined ? { activePatientName } : {}),
      ...(activeWorkupReason !== undefined ? { activeWorkupReason } : {}),
      ...(activeBranchId !== undefined ? { activeBranchId } : {}),
      ...(activeWorkupStatus !== undefined ? { activeWorkupStatus } : {}),
      ...(activeDoctorId !== undefined ? { activeDoctorId } : {}),
      ...(queueReady !== undefined ? { queueReady } : {}),
      ...(workupReadyAppointmentId !== undefined ? { workupReadyAppointmentId } : {}),
      ...(workupLoadProblem !== undefined ? { workupLoadProblem } : {}),
      ...(openModal !== undefined ? { openModal } : {}),
      ...(latestRef.current?.availableWorkupReasons !== undefined
        ? { availableWorkupReasons: latestRef.current.availableWorkupReasons }
        : {}),
      ...(latestRef.current?.dirtyWorkups !== undefined
        ? { dirtyWorkups: latestRef.current.dirtyWorkups }
        : {}),
      ...(latestRef.current?.filledFieldKeys !== undefined
        ? { filledFieldKeys: latestRef.current.filledFieldKeys }
        : {}),
      ...(latestRef.current?.moduleState !== undefined
        ? { moduleState: latestRef.current.moduleState }
        : {}),
      ...(hasSelectPatient
        ? {
            onSelectPatient: async (...args) =>
              (await latestRef.current?.onSelectPatient?.(...args)) ?? { ok: false },
          }
        : {}),
      ...(hasSwitchOrAddWorkup
        ? {
            onSwitchOrAddWorkup: (...args) =>
              latestRef.current?.onSwitchOrAddWorkup?.(...args) ?? false,
          }
        : {}),
      ...(hasPatchWorkup
        ? { onPatchWorkup: (...args) => latestRef.current?.onPatchWorkup?.(...args) ?? false }
        : {}),
      ...(hasRxValues ? { getRxValues: () => latestRef.current?.getRxValues?.() ?? {} } : {}),
      ...(hasFormValues
        ? { getFormValues: () => latestRef.current?.getFormValues?.() ?? {} }
        : {}),
      ...(hasOpenModal
        ? { onOpenModal: (...args) => latestRef.current?.onOpenModal?.(...args) ?? false }
        : {}),
      ...(hasPatientChoices
        ? { getPatientChoices: () => latestRef.current?.getPatientChoices?.() ?? [] }
        : {}),
      ...(hasShowPage
        ? { onShowPage: (...args) => latestRef.current?.onShowPage?.(...args) ?? false }
        : {}),
      ...(hasOpenPrescription
        ? { onOpenPrescription: () => latestRef.current?.onOpenPrescription?.() }
        : {}),
      ...(hasPrefillRx
        ? { onPrefillRx: (...args) => latestRef.current?.onPrefillRx?.(...args) ?? false }
        : {}),
      ...(hasSaveWorkup
        ? {
            onSaveWorkup: async () =>
              (await latestRef.current?.onSaveWorkup?.()) ?? { ok: false },
          }
        : {}),
      ...(hasAppointmentsControl
        ? {
            onAppointmentsControl: (...args) =>
              latestRef.current?.onAppointmentsControl?.(...args) ?? false,
          }
        : {}),
      ...(hasPatientsControl
        ? {
            onPatientsControl: (...args) =>
              latestRef.current?.onPatientsControl?.(...args) ?? false,
          }
        : {}),
      ...(hasBillingControl
        ? {
            onBillingControl: (...args) =>
              latestRef.current?.onBillingControl?.(...args) ?? false,
          }
        : {}),
      ...(hasInventoryControl
        ? {
            onInventoryControl: (...args) =>
              latestRef.current?.onInventoryControl?.(...args) ?? false,
          }
        : {}),
    });
  }, [
    registerPageBridge,
    hasBridge,
    id,
    pageLabel,
    activeAppointmentId,
    activePatientId,
    activePatientName,
    activeWorkupReason,
    activeBranchId,
    activeWorkupStatus,
    activeDoctorId,
    queueReady,
    workupReadyAppointmentId,
    workupLoadProblem,
    openModal,
    dirtyWorkupsKey,
    availableWorkupReasonsKey,
    filledFieldKeysKey,
    moduleStateKey,
    hasSelectPatient,
    hasSwitchOrAddWorkup,
    hasPatchWorkup,
    hasFormValues,
    hasRxValues,
    hasOpenModal,
    hasPrefillRx,
    hasOpenPrescription,
    hasShowPage,
    hasPatientChoices,
    hasSaveWorkup,
    hasAppointmentsControl,
    hasPatientsControl,
    hasBillingControl,
    hasInventoryControl,
  ]);
}
