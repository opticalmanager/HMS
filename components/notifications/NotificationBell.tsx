"use client";

import * as React from "react";
import Link from "next/link";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ArrowLeft, Bell, CheckCheck, Maximize2, X } from "lucide-react";
import { Dialog, DialogPortal } from "@/components/ui/dialog";
import { useStaffNotifications } from "@/hooks/useStaffNotifications";
import { cn } from "@/lib/utils";
import { NotificationDetail } from "./NotificationDetail";
import { NotificationList } from "./NotificationList";
import { useNotificationActions } from "./useNotificationActions";

const TABS = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread" },
  { key: "pending", label: "Pending" },
] as const;

const iconButton =
  "flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50";

export function NotificationBell() {
  const {
    notifications,
    unreadCount,
    loading,
    hasError,
    refresh,
    markAsRead,
    markAsActioned,
    markAsPending,
    markAllAsRead,
  } = useStaffNotifications();
  const [open, setOpen] = React.useState(false);
  const [tab, setTab] = React.useState<(typeof TABS)[number]["key"]>("all");
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const { access, run, bookingModal } = useNotificationActions({
    onBooked: (id) => void markAsActioned(id),
    onOrderChanged: () => void refresh(),
    onLeave: () => setOpen(false),
  });

  const selected = notifications.find((n) => n.id === selectedId) ?? null;
  const visible = notifications.filter((n) =>
    tab === "unread" ? !n.isRead : tab === "pending" ? !n.isActioned : true
  );

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setSelectedId(null);
          setOpen(true);
          void refresh();
        }}
        className={cn(iconButton, "relative")}
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
        title="Notifications"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-bold text-white ring-2 ring-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPortal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-900/30 data-[state=open]:animate-in data-[state=open]:fade-in-0 print:hidden" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="fixed inset-y-0 right-0 z-50 flex w-full flex-col bg-white shadow-2xl sm:max-w-md sm:border-l sm:border-slate-200 data-[state=open]:animate-in data-[state=open]:slide-in-from-right data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right print:hidden"
          >
            <div className="flex items-center gap-1 border-b border-slate-200 px-3 py-2">
              {selected && (
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className={iconButton}
                  aria-label="Back to all notifications"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              )}
              <DialogPrimitive.Title className="flex-1 pl-1 text-[15px] font-bold text-slate-900">
                Notifications
              </DialogPrimitive.Title>
              {!selected && unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void markAllAsRead()}
                  className={iconButton}
                  aria-label="Mark all as read"
                  title="Mark all as read"
                >
                  <CheckCheck className="h-4 w-4" />
                </button>
              )}
              <Link
                href="/notifications"
                onClick={() => setOpen(false)}
                className={iconButton}
                aria-label="Open the notifications page"
                title="Open full page"
              >
                <Maximize2 className="h-4 w-4" />
              </Link>
              <DialogPrimitive.Close className={iconButton} aria-label="Close">
                <X className="h-4 w-4" />
              </DialogPrimitive.Close>
            </div>

            {!selected && (
              <div className="flex gap-1 border-b border-slate-200 px-3 py-2">
                {TABS.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setTab(t.key)}
                    aria-pressed={tab === t.key}
                    className={cn(
                      "cursor-pointer rounded-full px-3 py-1 text-xs font-semibold transition-colors",
                      tab === t.key
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:bg-slate-100"
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            )}

            <div className="min-h-0 flex-1 overflow-y-auto">
              {selected ? (
                <NotificationDetail
                  item={selected}
                  access={access}
                  onAction={(item, action) => void run(item, action)}
                  onMarkDone={(id) => void markAsActioned(id)}
                  onReopen={(id) => void markAsPending(id)}
                />
              ) : (
                <NotificationList
                  items={visible}
                  loading={loading}
                  hasError={hasError}
                  onRetry={() => void refresh()}
                  emptyText={tab === "all" ? "No notifications yet" : `Nothing ${tab}`}
                  onSelect={(item) => {
                    setSelectedId(item.id);
                    if (!item.isRead) void markAsRead(item.id);
                  }}
                />
              )}
            </div>
          </DialogPrimitive.Content>
        </DialogPortal>
      </Dialog>

      {bookingModal}
    </>
  );
}
