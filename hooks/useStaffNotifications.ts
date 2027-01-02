"use client";

import * as React from "react";
import { toast } from "sonner";
import { isTestOrderNotification, type TestOrderView } from "@/lib/opd/test-orders";
import { isTherapyOrderNotification, type TherapyOrderView } from "@/lib/opd/therapy-plan";
import { getNotificationKind, type NotificationVisit } from "@/lib/notifications/presentation";
import { readSwrCache, writeSwrCache } from "@/lib/client-swr";

export interface StaffNotificationMetadata {
  kind?: string | null;
  testOrderIds?: string[];
  carePlanIds?: string[];
  doctorName?: string | null;
  department?: string | null;
  tokenNumber?: number | null;
  appointmentDate?: string | null;
  timeSlot?: string | null;
  extraNote?: string | null;
}

export interface StaffNotificationItem {
  id: string;
  organizationId: string;
  recipientUserId: string;
  senderUserId: string;
  senderName: string;
  senderRole: string;
  message: string;
  sourcePage: string;
  sourcePath: string;
  patientId?: string | null;
  patientName?: string | null;
  patientUhid?: string | null;
  patientPhone?: string | null;
  appointmentId?: string | null;
  branchId?: string | null;
  metadataJson?: StaffNotificationMetadata | null;
  /** What has become of the tests in a test order notification. */
  tests?: TestOrderView[];
  /** What has become of the therapies in a therapy order notification. */
  therapyOrders?: TherapyOrderView[];
  /** The doctor and prescribed therapies of the visit, when the viewer may see them. */
  visit?: NotificationVisit;
  isRead: boolean;
  readAt?: string | null;
  isActioned: boolean;
  actionedAt?: string | null;
  createdAt: string;
}

interface NotificationsCachePayload {
  notifications: StaffNotificationItem[];
  unreadCount: number;
}

const NOTIFICATIONS_CACHE_KEY = "staff:notifications:me";
const NOTIFICATIONS_UPDATED_EVENT = "hms-staff-notifications-updated";

export function useStaffNotifications(options?: { enableStream?: boolean }) {
  const enableStream = options?.enableStream ?? false;

  const [notifications, setNotifications] = React.useState<StaffNotificationItem[]>(() => {
    const cached = readSwrCache<NotificationsCachePayload>(NOTIFICATIONS_CACHE_KEY, 60 * 1000);
    return cached?.notifications ?? [];
  });
  const [unreadCount, setUnreadCount] = React.useState<number>(() => {
    const cached = readSwrCache<NotificationsCachePayload>(NOTIFICATIONS_CACHE_KEY, 60 * 1000);
    return cached?.unreadCount ?? 0;
  });
  const [loading, setLoading] = React.useState<boolean>(() => {
    const cached = readSwrCache<NotificationsCachePayload>(NOTIFICATIONS_CACHE_KEY, 60 * 1000);
    return !cached;
  });
  const [streamConnected, setStreamConnected] = React.useState(false);
  const [hasError, setHasError] = React.useState(false);

  const syncCacheAndBroadcast = React.useCallback(
    (nextList: StaffNotificationItem[], nextUnread: number) => {
      writeSwrCache(NOTIFICATIONS_CACHE_KEY, {
        notifications: nextList,
        unreadCount: nextUnread,
      });
      if (typeof window !== "undefined") {
        // Deferred: this runs inside a state updater, and other instances set state on it.
        queueMicrotask(() => window.dispatchEvent(new Event(NOTIFICATIONS_UPDATED_EVENT)));
      }
    },
    []
  );

  const fetchNotifications = React.useCallback(async () => {
    try {
      const res = await fetch("/api/crm/notifications?limit=60");
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        const list = Array.isArray(data.notifications)
          ? (data.notifications as StaffNotificationItem[])
          : [];
        const unread =
          typeof data.unreadCount === "number"
            ? data.unreadCount
            : list.filter((n) => !n.isRead).length;
        setNotifications(list);
        setUnreadCount(unread);
        writeSwrCache(NOTIFICATIONS_CACHE_KEY, {
          notifications: list,
          unreadCount: unread,
        });
        setHasError(false);
        window.dispatchEvent(new Event(NOTIFICATIONS_UPDATED_EVENT));
      } else {
        setHasError(true);
      }
    } catch {
      setHasError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void Promise.resolve().then(() => fetchNotifications());

    const handleSync = () => {
      const cached = readSwrCache<NotificationsCachePayload>(NOTIFICATIONS_CACHE_KEY, 60 * 1000);
      if (cached) {
        setNotifications(cached.notifications);
        setUnreadCount(cached.unreadCount);
      }
    };
    const handleFocus = () => {
      void fetchNotifications();
    };

    window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, handleSync);
    window.addEventListener("focus", handleFocus);
    return () => {
      window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, handleSync);
      window.removeEventListener("focus", handleFocus);
    };
  }, [fetchNotifications]);

  React.useEffect(() => {
    if (!enableStream || typeof window === "undefined" || typeof EventSource === "undefined") {
      return;
    }

    let es: EventSource | null = null;
    try {
      es = new EventSource("/api/crm/notifications/stream");

      es.addEventListener("connected", () => {
        setStreamConnected(true);
      });

      es.addEventListener("notification", (event) => {
        try {
          const item = JSON.parse((event as MessageEvent).data) as StaffNotificationItem;
          if (!item?.id) return;

          setNotifications((prev) => {
            if (prev.some((n) => n.id === item.id)) return prev;
            const next = [item, ...prev];
            const nextUnread = next.filter((n) => !n.isRead).length;
            setUnreadCount(nextUnread);
            syncCacheAndBroadcast(next, nextUnread);
            return next;
          });

          const kind = getNotificationKind(item);
          if (kind === "arrival" || kind === "cabin_call") {
            window.dispatchEvent(new Event("hms-appointments-updated"));
          }

          const patientTag = item.patientName ? ` · ${item.patientName}` : "";
          const order = isTestOrderNotification(item.metadataJson)
            ? "Test order"
            : isTherapyOrderNotification(item.metadataJson)
              ? "Therapy order"
              : null;
          toast.info(
            kind === "cabin_call"
              ? `Call to Cabin${patientTag} (by ${item.senderName})`
              : kind === "arrival"
                ? `Patient Arrived${patientTag}`
                : order
                  ? `${order} from ${item.senderName}${patientTag}`
                  : `${item.senderName} tagged you (${item.sourcePage}${patientTag})`,
            { description: item.message }
          );
          // The live message carries neither the state of the tests nor the visit.
          void fetchNotifications();
        } catch {
          // ignore malformed SSE frame
        }
      });

      es.onerror = () => {
        setStreamConnected(false);
      };
    } catch {
      void Promise.resolve().then(() => setStreamConnected(false));
    }

    return () => {
      setStreamConnected(false);
      es?.close();
    };
  }, [enableStream, syncCacheAndBroadcast, fetchNotifications]);

  const patchNotification = React.useCallback(
    async (id: string, body: { isRead?: boolean; isActioned?: boolean }) => {
      setNotifications((prev) => {
        const next = prev.map((n) =>
          n.id === id
            ? {
                ...n,
                ...(body.isRead !== undefined ? { isRead: body.isRead } : {}),
                ...(body.isActioned !== undefined ? { isActioned: body.isActioned } : {}),
              }
            : n
        );
        const nextUnread = next.filter((n) => !n.isRead).length;
        setUnreadCount(nextUnread);
        syncCacheAndBroadcast(next, nextUnread);
        return next;
      });

      try {
        await fetch(`/api/crm/notifications/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
      } catch {
        void fetchNotifications();
      }
    },
    [fetchNotifications, syncCacheAndBroadcast]
  );

  const markAllAsRead = React.useCallback(async () => {
    setNotifications((prev) => {
      const next = prev.map((n) => ({ ...n, isRead: true }));
      setUnreadCount(0);
      syncCacheAndBroadcast(next, 0);
      return next;
    });

    try {
      await fetch("/api/crm/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
      });
    } catch {
      void fetchNotifications();
    }
  }, [fetchNotifications, syncCacheAndBroadcast]);

  return {
    notifications,
    unreadCount,
    loading,
    streamConnected,
    hasError,
    refresh: fetchNotifications,
    markAsRead: (id: string, isRead = true) => patchNotification(id, { isRead }),
    markAsActioned: (id: string) => patchNotification(id, { isRead: true, isActioned: true }),
    markAsPending: (id: string) => patchNotification(id, { isActioned: false }),
    markAllAsRead,
  };
}
