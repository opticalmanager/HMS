"use client";

import * as React from "react";
import { useRouter, usePathname } from "next/navigation";
import { toast } from "sonner";
import type { EvaPageAction, EvaPageContext } from "@/modules/ai/copilot/tool-registry";
import type { OpdWorkupReason } from "@/lib/validations/opd-workup";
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

export interface EvaPageBridge {
  pageLabel?: string;
  activeAppointmentId?: string | null;
  activePatientId?: string | null;
  activePatientName?: string | null;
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
  }) => boolean | Promise<boolean>;
  onSwitchOrAddWorkup?: (reason: OpdWorkupReason) => boolean | void;
  onPatchWorkup?: (
    patch: Record<string, unknown>,
    workupReason?: OpdWorkupReason,
    summary?: string
  ) => boolean | { ok: boolean; error?: string } | void;
  onOpenModal?: (modal: "rx" | "billing" | "print") => boolean | void;
  onPrefillRx?: (payload: Extract<EvaPageAction, { type: "OPD_PREFILL_RX" }>) => boolean | void;
  onPrefillBilling?: (
    payload: Extract<EvaPageAction, { type: "OPD_PREFILL_BILLING" }>
  ) => boolean | void;
  onAppointmentsControl?: (
    payload: Extract<EvaPageAction, { type: "APPOINTMENTS_CONTROL" }>
  ) => boolean | Promise<boolean> | void;
  onPatientsControl?: (
    payload: Extract<EvaPageAction, { type: "PATIENTS_CONTROL" }>
  ) => boolean | Promise<boolean> | void;
  onBillingControl?: (
    payload: Extract<EvaPageAction, { type: "BILLING_CONTROL" }>
  ) => boolean | Promise<boolean> | void;
  onInventoryControl?: (
    payload: Extract<EvaPageAction, { type: "INVENTORY_CONTROL" }>
  ) => boolean | Promise<boolean> | void;
}

interface EvaBridgeContextValue {
  registerPageBridge: (id: string, bridge: EvaPageBridge) => () => void;
  unregisterPageBridge: (id: string) => void;
  executePageAction: (action: EvaPageAction) => Promise<string | null>;
}

const EvaBridgeContext = React.createContext<EvaBridgeContextValue | null>(null);

function mergeBridges(map: Map<string, EvaPageBridge>): EvaPageBridge {
  const merged: EvaPageBridge = {};
  for (const b of map.values()) {
    if (b.pageLabel !== undefined) merged.pageLabel = b.pageLabel;
    if (b.activeAppointmentId !== undefined) merged.activeAppointmentId = b.activeAppointmentId;
    if (b.activePatientId !== undefined) merged.activePatientId = b.activePatientId;
    if (b.activePatientName !== undefined) merged.activePatientName = b.activePatientName;
    if (b.activeWorkupReason !== undefined) merged.activeWorkupReason = b.activeWorkupReason;
    if (b.availableWorkupReasons !== undefined) merged.availableWorkupReasons = b.availableWorkupReasons;
    if (b.activeBranchId !== undefined) merged.activeBranchId = b.activeBranchId;
    if (b.activeWorkupStatus !== undefined) merged.activeWorkupStatus = b.activeWorkupStatus;
    if (b.dirtyWorkups !== undefined) merged.dirtyWorkups = b.dirtyWorkups;
    if (b.openModal !== undefined) merged.openModal = b.openModal;
    if (b.filledFieldKeys !== undefined) merged.filledFieldKeys = b.filledFieldKeys;
    if (b.moduleState !== undefined) merged.moduleState = b.moduleState;
    if (b.onSelectPatient) merged.onSelectPatient = b.onSelectPatient;
    if (b.onSwitchOrAddWorkup) merged.onSwitchOrAddWorkup = b.onSwitchOrAddWorkup;
    if (b.onPatchWorkup) merged.onPatchWorkup = b.onPatchWorkup;
    if (b.onOpenModal) merged.onOpenModal = b.onOpenModal;
    if (b.onPrefillRx) merged.onPrefillRx = b.onPrefillRx;
    if (b.onPrefillBilling) merged.onPrefillBilling = b.onPrefillBilling;
    if (b.onAppointmentsControl) merged.onAppointmentsControl = b.onAppointmentsControl;
    if (b.onPatientsControl) merged.onPatientsControl = b.onPatientsControl;
    if (b.onBillingControl) merged.onBillingControl = b.onBillingControl;
    if (b.onInventoryControl) merged.onInventoryControl = b.onInventoryControl;
  }
  return merged;
}

const CROSS_PAGE_QUEUE_TTL_MS = 10_000;

interface QueuedCrossPageAction {
  action: EvaPageAction;
  enqueuedAt: number;
}

function getActionTargetRoute(action: EvaPageAction): string | null {
  switch (action.type) {
    case "APPOINTMENTS_CONTROL":
      return "/appointments";
    case "PATIENTS_CONTROL":
      return "/patients";
    case "BILLING_CONTROL":
      return "/billing";
    case "INVENTORY_CONTROL":
      return "/inventory";
    default:
      return null;
  }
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
  const pendingCrossPageActionsRef = React.useRef<Map<string, QueuedCrossPageAction[]>>(new Map());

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

  const enqueueCrossPageAction = React.useCallback((route: string, action: EvaPageAction) => {
    const now = Date.now();
    const existing = (pendingCrossPageActionsRef.current.get(route) || []).filter(
      (item) => now - item.enqueuedAt < CROSS_PAGE_QUEUE_TTL_MS
    );
    existing.push({ action, enqueuedAt: now });
    pendingCrossPageActionsRef.current.set(route, existing);
  }, []);

  const executePageActionRef = React.useRef<(action: EvaPageAction) => Promise<string | null>>(
    async () => null
  );

  const flushCrossPageActions = React.useCallback((route: string) => {
    const queued = pendingCrossPageActionsRef.current.get(route);
    if (!queued || queued.length === 0) return;
    pendingCrossPageActionsRef.current.delete(route);
    const now = Date.now();
    const valid = queued.filter((item) => now - item.enqueuedAt < CROSS_PAGE_QUEUE_TTL_MS);
    if (valid.length === 0) return;
    void (async () => {
      for (const item of valid) {
        await executePageActionRef.current(item.action);
      }
    })();
  }, []);

  const registerPageBridge = React.useCallback(
    (id: string, bridge: EvaPageBridge) => {
      bridgesRef.current.set(id, bridge);
      syncPageContext();
      if (bridge.onAppointmentsControl) flushCrossPageActions("/appointments");
      if (bridge.onPatientsControl) flushCrossPageActions("/patients");
      if (bridge.onBillingControl) flushCrossPageActions("/billing");
      if (bridge.onInventoryControl) flushCrossPageActions("/inventory");
      return () => {
        unregisterPageBridge(id);
      };
    },
    [flushCrossPageActions, syncPageContext, unregisterPageBridge]
  );

  const executePageAction = React.useCallback(
    async (action: EvaPageAction): Promise<string | null> => {
      const current = mergeBridges(bridgesRef.current);

      switch (action.type) {
        case "NAVIGATE": {
          if (action.href === pathnameRef.current) {
            return null;
          }
          routerRef.current.push(action.href);
          toast.success(`Eva AI opened ${action.label}`);
          return `Opened ${action.label}`;
        }
        case "OPD_SELECT_PATIENT": {
          if (current.onSelectPatient) {
            const ok = await current.onSelectPatient({
              appointmentId: action.appointmentId,
              patientId: action.patientId,
              query: action.query,
              patientName: action.patientName,
            });
            if (ok) {
              toast.success(`Eva AI selected ${action.patientName || action.query || "patient"}`);
              return `Selected ${action.patientName || action.query || "patient"}`;
            }
          }
          toast.info("Open OPD Console to select a patient from the queue.");
          return null;
        }
        case "OPD_SWITCH_WORKUP": {
          if (current.onSwitchOrAddWorkup) {
            const ok = current.onSwitchOrAddWorkup(action.workupReason);
            if (ok !== false) {
              toast.success(`Eva AI opened ${action.label} form`);
              return `Opened ${action.label} form`;
            }
          }
          toast.info("Open a patient in OPD to add or switch workup forms.");
          return null;
        }
        case "OPD_PATCH_WORKUP": {
          if (current.onPatchWorkup) {
            const res = current.onPatchWorkup(action.patch, action.workupReason, action.summary);
            if (res && typeof res === "object" && res.ok === false) {
              return res.error ? `LOCKED:${res.error}` : null;
            }
            if (res !== false) {
              toast.success(`Eva AI: ${action.summary}`);
              return action.summary;
            }
            return "LOCKED:This workup form is finalized and locked. Add a new form tab to make edits.";
          }
          toast.info("Open an OPD workup form to auto-fill fields.");
          return null;
        }
        case "OPD_OPEN_MODAL": {
          if (current.onOpenModal) {
            const ok = current.onOpenModal(action.modal);
            if (ok !== false) {
              const label =
                action.modal === "rx"
                  ? "Prescription"
                  : action.modal === "billing"
                  ? "Billing"
                  : "Print Preview";
              toast.success(`Eva AI opened ${label}`);
              return `Opened ${label}`;
            }
          }
          return null;
        }
        case "OPD_PREFILL_RX": {
          if (current.onPrefillRx) {
            const ok = current.onPrefillRx(action);
            if (ok !== false) {
              toast.success(`Eva AI: ${action.summary}`);
              return action.summary;
            }
          }
          toast.info("Select a patient on OPD to pre-fill a prescription.");
          return null;
        }
        case "OPD_PREFILL_BILLING": {
          if (current.onPrefillBilling) {
            const ok = current.onPrefillBilling(action);
            if (ok !== false) {
              toast.success(`Eva AI: ${action.summary}`);
              return action.summary;
            }
          }
          toast.info("Select a patient on OPD to pre-fill billing.");
          return null;
        }
        case "APPOINTMENTS_CONTROL": {
          if (current.onAppointmentsControl) {
            const ok = await current.onAppointmentsControl(action);
            if (ok !== false) {
              toast.success("Eva AI updated Appointments");
              return "Updated Appointments";
            }
            return null;
          }
          const route = getActionTargetRoute(action);
          if (route) {
            enqueueCrossPageAction(route, action);
            routerRef.current.push(route);
            toast.success("Eva AI opened Appointments");
            return "Opened Appointments";
          }
          return null;
        }
        case "PATIENTS_CONTROL": {
          if (current.onPatientsControl) {
            const ok = await current.onPatientsControl(action);
            if (ok !== false) {
              toast.success("Eva AI updated Patients");
              return "Updated Patients";
            }
            return null;
          }
          const route = getActionTargetRoute(action);
          if (route) {
            enqueueCrossPageAction(route, action);
            routerRef.current.push(route);
            toast.success("Eva AI opened Patients");
            return "Opened Patients";
          }
          return null;
        }
        case "BILLING_CONTROL": {
          if (current.onBillingControl) {
            const ok = await current.onBillingControl(action);
            if (ok !== false) {
              toast.success("Eva AI updated Billing");
              return "Updated Billing";
            }
            return null;
          }
          const route = getActionTargetRoute(action);
          if (route) {
            enqueueCrossPageAction(route, action);
            routerRef.current.push(route);
            toast.success("Eva AI opened Billing");
            return "Opened Billing";
          }
          return null;
        }
        case "INVENTORY_CONTROL": {
          if (current.onInventoryControl) {
            const ok = await current.onInventoryControl(action);
            if (ok !== false) {
              toast.success("Eva AI updated Inventory");
              return "Updated Inventory";
            }
            return null;
          }
          const route = getActionTargetRoute(action);
          if (route) {
            enqueueCrossPageAction(route, action);
            routerRef.current.push(route);
            toast.success("Eva AI opened Inventory");
            return "Opened Inventory";
          }
          return null;
        }
        default:
          return null;
      }
    },
    [enqueueCrossPageAction]
  );

  React.useEffect(() => {
    executePageActionRef.current = executePageAction;
  }, [executePageAction]);

  // Stable context object: never changes identity across chats, voice states, or page transitions.
  const bridgeApi = React.useMemo<EvaBridgeContextValue>(
    () => ({
      registerPageBridge,
      unregisterPageBridge,
      executePageAction,
    }),
    [registerPageBridge, unregisterPageBridge, executePageAction]
  );

  return (
    <EvaBridgeContext.Provider value={bridgeApi}>{children}</EvaBridgeContext.Provider>
  );
}

/**
 * Stable bridge-only hook for components that need `executePageAction` or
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
      executePageAction: bridge.executePageAction,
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
  const openModal = bridge?.openModal;
  const dirtyWorkupsKey = bridge?.dirtyWorkups?.join(",") ?? "";
  const availableWorkupReasonsKey = bridge?.availableWorkupReasons?.join(",") ?? "";
  const filledFieldKeysKey = bridge?.filledFieldKeys?.join(",") ?? "";
  const moduleStateKey = bridge?.moduleState ? JSON.stringify(bridge.moduleState) : "";
  const hasSelectPatient = Boolean(bridge?.onSelectPatient);
  const hasSwitchOrAddWorkup = Boolean(bridge?.onSwitchOrAddWorkup);
  const hasPatchWorkup = Boolean(bridge?.onPatchWorkup);
  const hasOpenModal = Boolean(bridge?.onOpenModal);
  const hasPrefillRx = Boolean(bridge?.onPrefillRx);
  const hasPrefillBilling = Boolean(bridge?.onPrefillBilling);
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
        ? { onSelectPatient: (...args) => latestRef.current?.onSelectPatient?.(...args) ?? false }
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
      ...(hasOpenModal
        ? { onOpenModal: (...args) => latestRef.current?.onOpenModal?.(...args) ?? false }
        : {}),
      ...(hasPrefillRx
        ? { onPrefillRx: (...args) => latestRef.current?.onPrefillRx?.(...args) ?? false }
        : {}),
      ...(hasPrefillBilling
        ? { onPrefillBilling: (...args) => latestRef.current?.onPrefillBilling?.(...args) ?? false }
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
    openModal,
    dirtyWorkupsKey,
    availableWorkupReasonsKey,
    filledFieldKeysKey,
    moduleStateKey,
    hasSelectPatient,
    hasSwitchOrAddWorkup,
    hasPatchWorkup,
    hasOpenModal,
    hasPrefillRx,
    hasPrefillBilling,
    hasAppointmentsControl,
    hasPatientsControl,
    hasBillingControl,
    hasInventoryControl,
  ]);
}
