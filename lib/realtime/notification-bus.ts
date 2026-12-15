import "server-only";
import { EventEmitter } from "node:events";
import type { StaffNotificationEntity } from "@/db/schema/notifications";

declare global {
  var __hmsStaffNotificationBus: EventEmitter | undefined;
}

const bus: EventEmitter =
  globalThis.__hmsStaffNotificationBus ?? new EventEmitter();

bus.setMaxListeners(500);

if (process.env.NODE_ENV !== "production") {
  globalThis.__hmsStaffNotificationBus = bus;
}

function getChannelName(organizationId: string, recipientUserId: string): string {
  return `notif:${organizationId}:${recipientUserId}`;
}

export function publishStaffNotification(
  notification: StaffNotificationEntity
): void {
  const channel = getChannelName(
    notification.organizationId,
    notification.recipientUserId
  );
  bus.emit(channel, notification);
}

export function subscribeStaffNotifications(
  organizationId: string,
  recipientUserId: string,
  listener: (notification: StaffNotificationEntity) => void
): () => void {
  const channel = getChannelName(organizationId, recipientUserId);
  bus.on(channel, listener);
  return () => {
    bus.off(channel, listener);
  };
}
