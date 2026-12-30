"use client";

import * as React from "react";
import { useRouter, usePathname } from "next/navigation";
import { toast } from "sonner";
import type {
  EvaOpdModal,
  EvaPageAction,
  EvaPageContext,
} from "@/modules/ai/copilot/tool-registry";
import type { OpdWorkupReason } from "@/lib/validations/opd-workup";
import { matchQueuePatient } from "@/lib/eva/patient-match";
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
  appointmentId?: string;
  patientId?: string;
}

/** Outcome of one screen action. `error` can accompany `ok: true` when only part was done. */
export interface EvaActionResult {
  ok: boolean;
  label?: string;
  error?: string;
  /** Several patients fit the spoken name, so the user has to pick one. */
  choices?: EvaPatientChoice[];
}

export interface EvaSelectPatientResult {
  ok: boolean;
  appointmentId?: string;
  patientName?: string;
  error?: string;
  choices?: EvaPatientChoice[];
}

type HandlerResult = boolean | void | EvaActionResult;

/**
 * Executes the actions of one spoken command in order. It remembers which patient the
 * command is for, so a failed or ambiguous selection stops the later form actions instead
 * of writing them into another patient's record.
 */
export interface EvaActionRun {
  run: (action: EvaPageAction) => Promise<EvaActionResult>;
  /** Actions that were held back because the patient has to be picked first. */
  heldActions: () => EvaPageAction[];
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
  }) => Promise<EvaSelectPatientResult>;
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
  /** Call once per command, after `captureRequestContext`, when the command is sent. */
  createActionRun: () => EvaActionRun;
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

const PAGE_OPEN_TIMEOUT_MS = 20_000;
const PATIENT_LOAD_TIMEOUT_MS = 15_000;

/** Resolves true as soon as `check` passes, or false when the time is up. */
async function waitUntil(check: () => boolean, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) return false;
    await new Promise((resolve) => window.setTimeout(resolve, 40));
  }
  return true;
}

function toActionResult(result: HandlerResult, label: string, failure: string): EvaActionResult {
  if (result && typeof result === "object") {
    return result.ok ? { label, ...result } : { ...result, error: result.error || failure };
  }
  return result === false ? { ok: false, error: failure } : { ok: true, label };
}

function buildPageContext(pathname: string, mergedBridge: EvaPageBridge): EvaPageContext {
  return {
    pathname,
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
    const isOpdForm = Boolean(merged.getFormValues) && !snapshot?.screen.isPopup;
    screenRef.current = isOpdForm ? null : snapshot;
    return {
      ...buildPageContext(pathnameRef.current, merged),
      activeWorkupSummary: merged.getFormValues?.() ?? null,
      rxSummary: merged.getRxValues?.() ?? null,
      screen: screenRef.current?.screen.fields.length ? screenRef.current.screen : null,
    };
  }, []);

  const createActionRun = React.useCallback((): EvaActionRun => {
    const bridge = () => mergeBridges(bridgesRef.current);
    const screen = screenRef.current;
    // The patient on screen when the command was sent. Form actions only ever apply to this
    // patient, or to one that the command itself selects.
    let targetAppointmentId = bridge().activeAppointmentId ?? null;
    let stopReason: string | null = null;
    let rxOpened = false;
    const held: EvaPageAction[] = [];

    const openPage = async (route: string, isReady: (b: EvaPageBridge) => boolean, href = route) => {
      if (isReady(bridge())) return true;
      routerRef.current.push(href);
      return waitUntil(() => isReady(bridge()), PAGE_OPEN_TIMEOUT_MS);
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
      if (!bridge().onSelectPatient) return "Go back to the OPD page to fill this patient's forms.";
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

    const openBilling = async (
      action: Extract<EvaPageAction, { type: "BILLING_CONTROL" }>
    ): Promise<EvaActionResult> => {
      const { patientId, appointmentId, doctorId } = action.prefillInvoice ?? {};
      const query = new URLSearchParams({
        ...(patientId ? { patientId } : {}),
        ...(appointmentId ? { appointmentId } : {}),
        ...(doctorId ? { doctorId } : {}),
      }).toString();
      const opened = await openPage(
        "/billing",
        (b) => Boolean(b.onBillingControl),
        query ? `/billing?${query}` : "/billing"
      );
      if (!opened) return { ok: false, error: "The Billing page did not open. Please try again." };
      return toActionResult(
        await bridge().onBillingControl!(action),
        action.prefillInvoice ? "Filled the bill for review" : "Updated Billing",
        "Could not update the Billing page."
      );
    };

    const runModule = async <T extends EvaPageAction>(
      action: T,
      route: string,
      name: string,
      getHandler: (
        b: EvaPageBridge
      ) => ((payload: T) => HandlerResult | Promise<HandlerResult>) | undefined
    ): Promise<EvaActionResult> => {
      const opened = await openPage(route, (b) => Boolean(getHandler(b)));
      if (!opened) return { ok: false, error: `The ${name} page did not open. Please try again.` };
      return toActionResult(
        await getHandler(bridge())!(action),
        `Updated ${name}`,
        `Could not update the ${name} page.`
      );
    };

    const execute = async (action: EvaPageAction): Promise<EvaActionResult> => {
      switch (action.type) {
        case "NAVIGATE":
          if (action.href !== pathnameRef.current) routerRef.current.push(action.href);
          return { ok: true, label: `Opened ${action.label}` };

        case "OPD_SELECT_PATIENT": {
          const opened = await openPage("/opd", (b) => Boolean(b.onSelectPatient));
          if (!opened) return { ok: false, error: "The OPD page did not open. Please try again." };
          await waitUntil(() => bridge().queueReady === true, PATIENT_LOAD_TIMEOUT_MS);
          const selected = await bridge().onSelectPatient!({
            appointmentId: action.appointmentId,
            patientId: action.patientId,
            query: action.query,
            patientName: action.patientName,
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
          return toActionResult(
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
          const name = {
            rx: "Prescription",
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
          const result = toActionResult(
            bridge().onPrefillRx?.(action) ?? false,
            action.summary,
            "Could not fill the prescription."
          );
          rxOpened = result.ok;
          return result;
        }

        case "OPD_PREFILL_BILLING": {
          const b = bridge();
          const active =
            targetAppointmentId && b.activeAppointmentId === targetAppointmentId && b.activePatientId
              ? {
                  id: targetAppointmentId,
                  patientId: b.activePatientId,
                  patientName: b.activePatientName,
                }
              : null;
          const isActivePatient =
            active &&
            (!action.patientQuery ||
              matchQueuePatient([active], { query: action.patientQuery }).kind === "match");
          if (!isActivePatient && !action.patientQuery) {
            return { ok: false, error: (await checkPatient()) ?? "Tell me who the bill is for." };
          }
          const billing: Extract<EvaPageAction, { type: "BILLING_CONTROL" }> = {
            type: "BILLING_CONTROL",
            activeTab: "create",
            prefillInvoice: {
              ...(isActivePatient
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
          if (!rxOpened) return openBilling(billing);
          // Billing is another page. Opening it now would hide the prescription that the
          // same command just filled, before the doctor has checked it.
          toast("The bill is ready", {
            description: "Check and save the prescription first, then open the bill.",
            duration: Infinity,
            action: {
              label: "Open bill",
              onClick: () => {
                void openBilling(billing).then((res) => {
                  if (res.error) toast.warning(res.error, { duration: 10000 });
                });
              },
            },
          });
          return { ok: true, label: "Bill ready to open" };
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

    return {
      heldActions: () => [...held],
      run: async (action) => {
        const isPatientAction = action.type.startsWith("OPD_") || action.type === "SCREEN_FILL";
        if (stopReason && isPatientAction && action.type !== "OPD_SELECT_PATIENT") {
          held.push(action);
          return { ok: false };
        }
        const result = await execute(action);
        if (action.type === "OPD_SELECT_PATIENT") {
          stopReason = result.ok ? null : result.error || "Patient not selected";
        }
        return result;
      },
    };
  }, []);

  // Stable context object: never changes identity across chats, voice states, or page transitions.
  const bridgeApi = React.useMemo<EvaBridgeContextValue>(
    () => ({
      registerPageBridge,
      unregisterPageBridge,
      captureRequestContext,
      createActionRun,
    }),
    [registerPageBridge, unregisterPageBridge, captureRequestContext, createActionRun]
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
      clearChat: evaStoreActions.clearChat,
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
    hasSaveWorkup,
    hasAppointmentsControl,
    hasPatientsControl,
    hasBillingControl,
    hasInventoryControl,
  ]);
}
