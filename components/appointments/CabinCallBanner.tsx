"use client";

import * as React from "react";
import { BellRing, Check, Clock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useStaffNotifications } from "@/hooks/useStaffNotifications";
import { getNotificationKind } from "@/lib/notifications/presentation";
import { formatSlot12h, getLocalDateStr } from "@/utils/appointment-time";

interface CabinCallBannerProps {
  activeBranchId?: string | null;
}

/**
 * Floating real-time popup on the Appointments page whenever a doctor/user calls
 * a patient to the cabin in the active branch. Clicking OK marks the notification
 * read persistently so it vanishes cleanly.
 */
export function CabinCallBanner({ activeBranchId }: CabinCallBannerProps) {
  const { notifications, markAsRead } = useStaffNotifications({ enableStream: false });
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const todayStr = getLocalDateStr();
  const calls = React.useMemo(() => {
    return notifications.filter((n) => {
      if (n.isRead) return false;
      if (getNotificationKind(n) !== "cabin_call") return false;
      if (n.metadataJson?.appointmentDate && n.metadataJson.appointmentDate !== todayStr) {
        return false;
      }
      if (activeBranchId && activeBranchId !== "all" && n.branchId && n.branchId !== activeBranchId) {
        return false;
      }
      return true;
    });
  }, [notifications, activeBranchId, todayStr]);

  if (calls.length === 0) return null;

  const handleAck = async (id: string) => {
    setBusyId(id);
    try {
      await markAsRead(id, true);
      window.dispatchEvent(new Event("hms-appointments-updated"));
    } finally {
      setBusyId((cur) => (cur === id ? null : cur));
    }
  };

  const handleAckAll = async () => {
    setBusyId("ALL");
    try {
      await Promise.all(calls.map((c) => markAsRead(c.id, true)));
      window.dispatchEvent(new Event("hms-appointments-updated"));
    } finally {
      setBusyId(null);
    }
  };

  const current = calls[0];
  const caller = current.senderName || current.metadataJson?.doctorName || "Doctor";
  const token = current.metadataJson?.tokenNumber;
  const slot = current.metadataJson?.timeSlot;

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="fixed bottom-20 left-1/2 -translate-x-1/2 z-40 w-[calc(100vw-2rem)] max-w-md animate-in fade-in slide-in-from-bottom-4 duration-200"
    >
      <div className="rounded-xl border-2 border-amber-400 bg-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-2 bg-gradient-to-r from-amber-500 to-orange-500 px-3.5 py-2 text-white">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/20">
              <BellRing className="h-3.5 w-3.5 animate-pulse" />
            </span>
            <span className="text-xs font-bold tracking-wide uppercase">
              Call to Cabin
            </span>
            {calls.length > 1 && (
              <span className="rounded-full bg-white/25 px-2 py-0.5 text-[10px] font-bold">
                +{calls.length - 1} more
              </span>
            )}
          </div>
          {calls.length > 1 && (
            <button
              type="button"
              onClick={() => void handleAckAll()}
              disabled={busyId === "ALL"}
              className="text-[10.5px] font-semibold text-white/95 hover:underline cursor-pointer disabled:opacity-60"
            >
              OK All
            </button>
          )}
        </div>

        <div className="p-3.5 flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-bold text-slate-900 truncate">
                {current.patientName || "Patient"}
              </span>
              {token ? (
                <span className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-blue-700">
                  #{token}
                </span>
              ) : null}
            </div>
            <p className="text-xs text-slate-600">
              Called to cabin by{" "}
              <span className="font-semibold text-slate-900">{caller}</span>
            </p>
            {slot && (
              <p className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
                <Clock className="h-3 w-3 text-slate-400" />
                {formatSlot12h(slot)}
              </p>
            )}
          </div>

          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <Button
              type="button"
              size="sm"
              disabled={busyId === current.id || busyId === "ALL"}
              onClick={() => void handleAck(current.id)}
              className="h-8 gap-1 bg-amber-600 px-3.5 text-xs font-bold text-white hover:bg-amber-700"
            >
              <Check className="h-3.5 w-3.5" />
              OK
            </Button>
            <button
              type="button"
              aria-label="Dismiss call alert"
              onClick={() => void handleAck(current.id)}
              className="text-[10px] font-medium text-slate-400 hover:text-slate-600 inline-flex items-center gap-0.5 cursor-pointer"
            >
              <X className="h-2.5 w-2.5" />
              Dismiss
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
