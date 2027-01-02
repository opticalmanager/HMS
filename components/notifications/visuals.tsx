import * as React from "react";
import {
  AtSign,
  CalendarClock,
  DoorOpen,
  FlaskConical,
  HeartPulse,
  Receipt,
  Stethoscope,
  UserCheck,
  type LucideIcon,
} from "lucide-react";
import type { NotificationKind } from "@/lib/notifications/presentation";
import { cn } from "@/lib/utils";

export const KIND_STYLES: Record<NotificationKind, { icon: LucideIcon; tone: string }> = {
  test_order: { icon: FlaskConical, tone: "bg-amber-50 text-amber-700 ring-amber-200" },
  therapy: { icon: HeartPulse, tone: "bg-violet-50 text-violet-700 ring-violet-200" },
  arrival: { icon: UserCheck, tone: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  cabin_call: { icon: DoorOpen, tone: "bg-rose-50 text-rose-700 ring-rose-200" },
  appointment: { icon: CalendarClock, tone: "bg-blue-50 text-blue-700 ring-blue-200" },
  billing: { icon: Receipt, tone: "bg-indigo-50 text-indigo-700 ring-indigo-200" },
  consultation: { icon: Stethoscope, tone: "bg-teal-50 text-teal-700 ring-teal-200" },
  mention: { icon: AtSign, tone: "bg-slate-100 text-slate-600 ring-slate-200" },
};

export function KindIcon({ kind, className }: { kind: NotificationKind; className?: string }) {
  const { icon: Icon, tone } = KIND_STYLES[kind];
  return (
    <span
      aria-hidden
      className={cn(
        "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset",
        tone,
        className
      )}
    >
      <Icon className="h-4 w-4" />
    </span>
  );
}

export function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return "";
  const minutes = Math.max(0, Math.floor((Date.now() - ts) / 60_000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h ago`;
  return new Date(ts).toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
}

export function groupByDay<T extends { createdAt: string }>(items: T[]) {
  const today = new Date().toDateString();
  const yesterday = new Date(Date.now() - 86_400_000).toDateString();
  const groups: Array<{ label: string; items: T[] }> = [];
  for (const item of items) {
    const day = new Date(item.createdAt).toDateString();
    const label = day === today ? "Today" : day === yesterday ? "Yesterday" : "Earlier";
    const group = groups.find((g) => g.label === label);
    if (group) group.items.push(item);
    else groups.push({ label, items: [item] });
  }
  return groups;
}
