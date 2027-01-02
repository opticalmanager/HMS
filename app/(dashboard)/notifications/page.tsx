"use client";

import * as React from "react";
import { ArrowLeft, Bell, CheckCheck, MousePointerClick, RefreshCw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NotificationDetail } from "@/components/notifications/NotificationDetail";
import { NotificationList } from "@/components/notifications/NotificationList";
import { useNotificationActions } from "@/components/notifications/useNotificationActions";
import { KIND_STYLES } from "@/components/notifications/visuals";
import { useStaffNotifications } from "@/hooks/useStaffNotifications";
import {
  NOTIFICATION_KIND_LABELS,
  getNotificationKind,
  type NotificationKind,
} from "@/lib/notifications/presentation";
import { cn } from "@/lib/utils";

type Status = "all" | "unread" | "pending" | "done";

export default function NotificationsPage() {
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
  const { access, run, bookingModal } = useNotificationActions({
    onBooked: (id) => void markAsActioned(id),
    onOrderChanged: () => void refresh(),
  });

  const [status, setStatus] = React.useState<Status>("all");
  const [kind, setKind] = React.useState<NotificationKind | "all">("all");
  const [query, setQuery] = React.useState("");
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [refreshing, setRefreshing] = React.useState(false);

  const pendingCount = notifications.filter((n) => !n.isActioned).length;
  const statuses: Array<{ key: Status; label: string; count: number }> = [
    { key: "all", label: "All", count: notifications.length },
    { key: "unread", label: "Unread", count: unreadCount },
    { key: "pending", label: "Pending", count: pendingCount },
    { key: "done", label: "Done", count: notifications.length - pendingCount },
  ];
  const kinds = [...new Set(notifications.map(getNotificationKind))];

  const needle = query.trim().toLowerCase();
  const visible = notifications.filter(
    (n) =>
      (status === "all" ||
        (status === "unread" ? !n.isRead : status === "pending" ? !n.isActioned : n.isActioned)) &&
      (kind === "all" || getNotificationKind(n) === kind) &&
      (!needle ||
        [n.patientName, n.patientUhid, n.patientPhone, n.senderName, n.message].some((value) =>
          value?.toLowerCase().includes(needle)
        ))
  );
  // Looked up in the whole list: reading an item must not take it off the screen.
  const selected = notifications.find((n) => n.id === selectedId) ?? null;

  const handleRefresh = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  return (
    <div className="mx-auto w-full max-w-7xl space-y-3.5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white">
            <Bell className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-lg font-bold text-slate-900">Notifications</h1>
            <p className="text-xs text-slate-500">
              {unreadCount} unread · {pendingCount} waiting for action
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={handleRefresh} disabled={refreshing}>
            <RefreshCw className={cn(refreshing && "animate-spin")} />
            Refresh
          </Button>
          {unreadCount > 0 && (
            <Button type="button" variant="outline" size="sm" onClick={() => void markAllAsRead()}>
              <CheckCheck />
              Mark all read
            </Button>
          )}
        </div>
      </header>

      <div className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-white p-2.5 lg:flex-row lg:items-center">
        <div className="flex gap-1 overflow-x-auto">
          {statuses.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setStatus(s.key)}
              aria-pressed={status === s.key}
              className={cn(
                "flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                status === s.key ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
              )}
            >
              {s.label}
              <span className={cn("text-[10px]", status === s.key ? "text-white/70" : "text-slate-400")}>
                {s.count}
              </span>
            </button>
          ))}
        </div>
        <label className="relative lg:ml-auto lg:w-72">
          <span className="sr-only">Search notifications</span>
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search patient, MRD, phone, message"
            className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 text-[13px] outline-none focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-500/20"
          />
        </label>
      </div>

      {kinds.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto" role="group" aria-label="Filter by type">
          {(["all", ...kinds] as const).map((k) => {
            const Icon = k === "all" ? null : KIND_STYLES[k].icon;
            return (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                aria-pressed={kind === k}
                className={cn(
                  "flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                  kind === k
                    ? "border-blue-600 bg-blue-50 text-blue-700"
                    : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                )}
              >
                {Icon && <Icon className="h-3.5 w-3.5" />}
                {k === "all" ? "All types" : NOTIFICATION_KIND_LABELS[k]}
              </button>
            );
          })}
        </div>
      )}

      <div className="grid overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs lg:h-[calc(100vh-17rem)] lg:min-h-[480px] lg:grid-cols-[minmax(300px,400px)_1fr]">
        <div
          className={cn(
            "min-h-0 overflow-y-auto lg:block lg:border-r lg:border-slate-200",
            selected && "hidden"
          )}
        >
          <NotificationList
            items={visible}
            selectedId={selectedId}
            loading={loading}
            hasError={hasError}
            onRetry={() => void refresh()}
            emptyText={notifications.length === 0 ? "No notifications yet" : "Nothing matches"}
            onSelect={(item) => {
              setSelectedId(item.id);
              if (!item.isRead) void markAsRead(item.id);
            }}
          />
        </div>
        <div className={cn("min-h-0 overflow-y-auto lg:block", !selected && "hidden")}>
          {selected ? (
            <>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="flex min-h-11 cursor-pointer items-center gap-1.5 px-4 text-xs font-semibold text-blue-700 lg:hidden"
              >
                <ArrowLeft className="h-4 w-4" />
                All notifications
              </button>
              <div className="mx-auto max-w-2xl">
                <NotificationDetail
                  item={selected}
                  access={access}
                  onAction={(item, action) => void run(item, action)}
                  onMarkDone={(id) => void markAsActioned(id)}
                  onReopen={(id) => void markAsPending(id)}
                />
              </div>
            </>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
              <MousePointerClick className="h-6 w-6 text-slate-300" />
              <p className="text-[13px] font-semibold text-slate-700">Select a notification</p>
              <p className="max-w-xs text-xs text-slate-500">
                See why you got it and book, bill or open the record from here.
              </p>
            </div>
          )}
        </div>
      </div>

      {bookingModal}
    </div>
  );
}
