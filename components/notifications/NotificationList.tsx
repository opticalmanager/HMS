"use client";

import * as React from "react";
import { Check, Inbox } from "lucide-react";
import type { StaffNotificationItem } from "@/hooks/useStaffNotifications";
import {
  NOTIFICATION_KIND_LABELS,
  getNotificationKind,
} from "@/lib/notifications/presentation";
import { cn } from "@/lib/utils";
import { KindIcon, formatRelativeTime, groupByDay } from "./visuals";

interface NotificationListProps {
  items: StaffNotificationItem[];
  selectedId?: string | null;
  onSelect: (item: StaffNotificationItem) => void;
  loading: boolean;
  hasError: boolean;
  onRetry: () => void;
  emptyText: string;
}

export function NotificationList({
  items,
  selectedId,
  onSelect,
  loading,
  hasError,
  onRetry,
  emptyText,
}: NotificationListProps) {
  if (loading && items.length === 0) {
    return (
      <div className="space-y-2 p-3" aria-busy="true" aria-label="Loading notifications">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-[68px] animate-pulse rounded-xl bg-slate-100" />
        ))}
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="px-6 py-12 text-center">
        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100">
          <Inbox className="h-5 w-5 text-slate-400" />
        </div>
        <p className="text-[13px] font-semibold text-slate-800">
          {hasError ? "Notifications could not be loaded" : emptyText}
        </p>
        {hasError ? (
          <button
            type="button"
            onClick={onRetry}
            className="mt-2 cursor-pointer text-xs font-semibold text-blue-700 hover:underline"
          >
            Try again
          </button>
        ) : (
          <p className="mt-1 text-xs text-slate-500">
            Test orders and @mentions of you appear here.
          </p>
        )}
      </div>
    );
  }

  return (
    <div>
      {hasError && (
        <p className="border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-[11px] text-amber-800">
          Could not refresh. Showing what was loaded last.
        </p>
      )}
      {groupByDay(items).map((group) => (
        <section key={group.label} aria-label={group.label}>
          <h3 className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50/95 px-4 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 backdrop-blur">
            {group.label}
          </h3>
          <ul className="divide-y divide-slate-100">
            {group.items.map((item) => {
              const kind = getNotificationKind(item);
              const selected = item.id === selectedId;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(item)}
                    aria-current={selected ? "true" : undefined}
                    className={cn(
                      "relative flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500/50",
                      selected ? "bg-blue-50" : "hover:bg-slate-50",
                      !item.isRead && !selected && "bg-blue-50/40"
                    )}
                  >
                    {selected && (
                      <span className="absolute inset-y-0 left-0 w-[3px] bg-blue-600" />
                    )}
                    <KindIcon kind={kind} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            "truncate text-[13px] text-slate-900",
                            item.isRead ? "font-semibold" : "font-bold"
                          )}
                        >
                          {item.patientName || item.senderName}
                        </span>
                        <span className="shrink-0 text-[11px] text-slate-400">
                          {formatRelativeTime(item.createdAt)}
                        </span>
                      </span>
                      <span className="mt-0.5 line-clamp-2 text-xs leading-snug text-slate-600">
                        {item.message}
                      </span>
                      <span className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500">
                        <span className="font-semibold">{NOTIFICATION_KIND_LABELS[kind]}</span>
                        <span aria-hidden>·</span>
                        <span className="truncate">{item.senderName}</span>
                        {item.isActioned && (
                          <span className="ml-auto inline-flex shrink-0 items-center gap-0.5 font-semibold text-emerald-700">
                            <Check className="h-3 w-3" />
                            Done
                          </span>
                        )}
                      </span>
                    </span>
                    {!item.isRead && (
                      <span
                        className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-blue-600"
                        aria-label="Unread"
                      />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
