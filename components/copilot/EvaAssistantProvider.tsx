"use client";

import * as React from "react";
import { useRouter, usePathname } from "next/navigation";
import { toast } from "sonner";
import type { EvaPageAction, EvaPageContext } from "@/modules/ai/copilot/tool-registry";
import type { OpdWorkupReason } from "@/lib/validations/opd-workup";

export type EvaAssistantMode = "closed" | "menu" | "dictate" | "chat";

export interface EvaChatActionCard {
  id: string;
  cardType: string;
  payload: Record<string, unknown>;
  status: "pending" | "confirming" | "confirmed" | "cancelled";
}

export interface EvaChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  actionCards?: EvaChatActionCard[];
  appliedActions?: string[];
}

export interface EvaPageBridge {
  pageLabel?: string;
  activeAppointmentId?: string | null;
  activePatientId?: string | null;
  activePatientName?: string | null;
  activeWorkupReason?: OpdWorkupReason | null;
  availableWorkupReasons?: OpdWorkupReason[];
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
}

interface EvaAssistantContextValue {
  mode: EvaAssistantMode;
  setMode: (mode: EvaAssistantMode) => void;
  messages: EvaChatMessage[];
  setMessages: React.Dispatch<React.SetStateAction<EvaChatMessage[]>>;
  isStreaming: boolean;
  setIsStreaming: React.Dispatch<React.SetStateAction<boolean>>;
  pageContext: EvaPageContext;
  registerPageBridge: (id: string, bridge: EvaPageBridge) => () => void;
  executePageAction: (action: EvaPageAction) => Promise<string | null>;
  clearChat: () => void;
}

const EvaAssistantContext = React.createContext<EvaAssistantContextValue | null>(null);

function mergeBridges(map: Map<string, EvaPageBridge>): EvaPageBridge {
  const merged: EvaPageBridge = {};
  for (const b of map.values()) {
    if (b.pageLabel !== undefined) merged.pageLabel = b.pageLabel;
    if (b.activeAppointmentId !== undefined) merged.activeAppointmentId = b.activeAppointmentId;
    if (b.activePatientId !== undefined) merged.activePatientId = b.activePatientId;
    if (b.activePatientName !== undefined) merged.activePatientName = b.activePatientName;
    if (b.activeWorkupReason !== undefined) merged.activeWorkupReason = b.activeWorkupReason;
    if (b.availableWorkupReasons !== undefined) merged.availableWorkupReasons = b.availableWorkupReasons;
    if (b.onSelectPatient) merged.onSelectPatient = b.onSelectPatient;
    if (b.onSwitchOrAddWorkup) merged.onSwitchOrAddWorkup = b.onSwitchOrAddWorkup;
    if (b.onPatchWorkup) merged.onPatchWorkup = b.onPatchWorkup;
    if (b.onOpenModal) merged.onOpenModal = b.onOpenModal;
    if (b.onPrefillRx) merged.onPrefillRx = b.onPrefillRx;
    if (b.onPrefillBilling) merged.onPrefillBilling = b.onPrefillBilling;
  }
  return merged;
}

export function EvaAssistantProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname() || "/dashboard";
  const [mode, setMode] = React.useState<EvaAssistantMode>("closed");
  const [messages, setMessages] = React.useState<EvaChatMessage[]>([]);
  const [isStreaming, setIsStreaming] = React.useState(false);

  const [bridges, setBridges] = React.useState<Map<string, EvaPageBridge>>(() => new Map());
  const bridgesRef = React.useRef<Map<string, EvaPageBridge>>(bridges);
  React.useEffect(() => {
    bridgesRef.current = bridges;
  }, [bridges]);

  const registerPageBridge = React.useCallback((id: string, bridge: EvaPageBridge) => {
    setBridges((prev) => {
      const existing = prev.get(id);
      if (
        existing &&
        existing.pageLabel === bridge.pageLabel &&
        existing.activeAppointmentId === bridge.activeAppointmentId &&
        existing.activePatientId === bridge.activePatientId &&
        existing.activePatientName === bridge.activePatientName &&
        existing.activeWorkupReason === bridge.activeWorkupReason
      ) {
        return prev;
      }
      const next = new Map(prev);
      next.set(id, bridge);
      return next;
    });
    return () => {
      setBridges((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Map(prev);
        next.delete(id);
        return next;
      });
    };
  }, []);

  const mergedBridge = React.useMemo<EvaPageBridge>(() => mergeBridges(bridges), [bridges]);

  const pageContext = React.useMemo<EvaPageContext>(
    () => ({
      pathname,
      pageLabel: mergedBridge.pageLabel,
      activeAppointmentId: mergedBridge.activeAppointmentId ?? null,
      activePatientId: mergedBridge.activePatientId ?? null,
      activePatientName: mergedBridge.activePatientName ?? null,
      activeWorkupReason: mergedBridge.activeWorkupReason ?? null,
      availableWorkupReasons: mergedBridge.availableWorkupReasons,
    }),
    [pathname, mergedBridge]
  );

  const executePageAction = React.useCallback(
    async (action: EvaPageAction): Promise<string | null> => {
      const current = mergeBridges(bridgesRef.current);

      switch (action.type) {
        case "NAVIGATE": {
          if (action.href === pathname) {
            return null;
          }
          router.push(action.href);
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
        default:
          return null;
      }
    },
    [router, pathname]
  );

  const clearChat = React.useCallback(() => {
    setMessages([]);
  }, []);

  const value = React.useMemo<EvaAssistantContextValue>(
    () => ({
      mode,
      setMode,
      messages,
      setMessages,
      isStreaming,
      setIsStreaming,
      pageContext,
      registerPageBridge,
      executePageAction,
      clearChat,
    }),
    [mode, messages, isStreaming, pageContext, registerPageBridge, executePageAction, clearChat]
  );

  return (
    <EvaAssistantContext.Provider value={value}>{children}</EvaAssistantContext.Provider>
  );
}

export function useEvaAssistant() {
  const ctx = React.useContext(EvaAssistantContext);
  if (!ctx) {
    throw new Error("useEvaAssistant must be used within EvaAssistantProvider");
  }
  return ctx;
}

/**
 * Allows any CRM page or workspace component to expose live context & reversible UI actions
 * to the floating Eva AI voice dock and chat card.
 */
export function useEvaPageBridge(id: string, bridge: EvaPageBridge | null) {
  const ctx = React.useContext(EvaAssistantContext);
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
  const hasSelectPatient = Boolean(bridge?.onSelectPatient);
  const hasSwitchOrAddWorkup = Boolean(bridge?.onSwitchOrAddWorkup);
  const hasPatchWorkup = Boolean(bridge?.onPatchWorkup);
  const hasOpenModal = Boolean(bridge?.onOpenModal);
  const hasPrefillRx = Boolean(bridge?.onPrefillRx);
  const hasPrefillBilling = Boolean(bridge?.onPrefillBilling);

  React.useEffect(() => {
    if (!registerPageBridge || !hasBridge) return;
    return registerPageBridge(id, {
      ...(pageLabel !== undefined ? { pageLabel } : {}),
      ...(activeAppointmentId !== undefined ? { activeAppointmentId } : {}),
      ...(activePatientId !== undefined ? { activePatientId } : {}),
      ...(activePatientName !== undefined ? { activePatientName } : {}),
      ...(activeWorkupReason !== undefined ? { activeWorkupReason } : {}),
      ...(latestRef.current?.availableWorkupReasons !== undefined
        ? { availableWorkupReasons: latestRef.current.availableWorkupReasons }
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
    hasSelectPatient,
    hasSwitchOrAddWorkup,
    hasPatchWorkup,
    hasOpenModal,
    hasPrefillRx,
    hasPrefillBilling,
  ]);
}
