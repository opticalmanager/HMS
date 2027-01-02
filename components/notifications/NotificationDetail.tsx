"use client";

import * as React from "react";
import {
  CalendarClock,
  CalendarPlus,
  Check,
  CheckCheck,
  ChevronRight,
  ExternalLink,
  FileText,
  HeartPulse,
  Phone,
  Receipt,
  RotateCcw,
  Stethoscope,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { StaffNotificationItem } from "@/hooks/useStaffNotifications";
import {
  NOTIFICATION_KIND_LABELS,
  describeNotificationReason,
  getNotificationActions,
  getNotificationKind,
  type NotificationAccess,
  type NotificationAction,
  type NotificationActionId,
} from "@/lib/notifications/presentation";
import { isTestOrderNotification, type TestOrderView } from "@/lib/opd/test-orders";
import { isTherapyOrderNotification, type TherapyOrderView } from "@/lib/opd/therapy-plan";
import { cn } from "@/lib/utils";
import { KindIcon } from "./visuals";

const ACTION_ICONS: Record<NotificationActionId, LucideIcon> = {
  bill_tests: Receipt,
  create_bill: Receipt,
  book_appointment: CalendarPlus,
  book_therapy: HeartPulse,
  open_opd: Stethoscope,
  open_chart: FileText,
  open_source: ExternalLink,
};

function testState({ status, isWithdrawn }: TestOrderView) {
  if (isWithdrawn) return { text: "Billed, no longer needed", tone: "bg-rose-50 text-rose-700" };
  if (status === "BILLED") return { text: "Billed", tone: "bg-emerald-50 text-emerald-700" };
  if (status === "CANCELLED") return { text: "Cancelled", tone: "bg-slate-100 text-slate-500" };
  return { text: "To bill", tone: "bg-amber-50 text-amber-800" };
}

function therapyStates({ isWithdrawn, isBilled, sessions, booked }: TherapyOrderView) {
  const done = "bg-emerald-50 text-emerald-700";
  const open = "bg-amber-50 text-amber-800";
  if (isWithdrawn) {
    return isBilled || booked > 0
      ? [
          {
            text: `${[isBilled && "Billed", booked > 0 && "booked"].filter(Boolean).join(" and ")}, no longer needed`,
            tone: "bg-rose-50 text-rose-700",
          },
        ]
      : [{ text: "Cancelled", tone: "bg-slate-100 text-slate-500" }];
  }
  return [
    isBilled ? { text: "Billed", tone: done } : { text: "To bill", tone: open },
    booked === 0
      ? { text: "To book", tone: open }
      : {
          text: sessions > 0 ? `${booked} of ${sessions} booked` : `${booked} booked`,
          tone: booked >= sessions ? done : open,
        },
  ];
}

function MessageText({ message }: { message: string }) {
  return message.split(/(@[A-Za-z0-9._-]+(?:\s+[A-Za-z0-9._-]+)?)/g).map((part, i) =>
    part.startsWith("@") ? (
      <span key={i} className="rounded bg-indigo-50 px-1 font-semibold text-indigo-700">
        {part}
      </span>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
      {children}
    </h3>
  );
}

interface NotificationDetailProps {
  item: StaffNotificationItem;
  access: NotificationAccess;
  onAction: (item: StaffNotificationItem, action: NotificationAction) => void;
  onMarkDone: (id: string) => void;
  onReopen: (id: string) => void;
}

export function NotificationDetail({
  item,
  access,
  onAction,
  onMarkDone,
  onReopen,
}: NotificationDetailProps) {
  const kind = getNotificationKind(item);
  const actions = getNotificationActions(item, access);
  const meta = item.metadataJson;
  const isTestOrder = isTestOrderNotification(meta);
  const isTherapyOrder = isTherapyOrderNotification(meta);
  const therapies = isTherapyOrder ? [] : (item.visit?.therapies ?? []);
  const visitFacts = [
    meta?.doctorName && { icon: Stethoscope, text: meta.doctorName },
    (meta?.appointmentDate || meta?.timeSlot) && {
      icon: CalendarClock,
      text: [meta.appointmentDate, meta.timeSlot].filter(Boolean).join(" · "),
    },
  ].filter(Boolean) as Array<{ icon: LucideIcon; text: string }>;

  return (
    <article className="space-y-4 p-4" aria-label={NOTIFICATION_KIND_LABELS[kind]}>
      <header className="flex items-start gap-3">
        <KindIcon kind={kind} className="h-10 w-10" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h2 className="text-[15px] font-bold text-slate-900">
              {NOTIFICATION_KIND_LABELS[kind]}
            </h2>
            {item.isActioned && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-inset ring-emerald-200">
                <Check className="h-2.5 w-2.5" />
                Done
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">{describeNotificationReason(item)}</p>
        </div>
      </header>

      <div className="rounded-xl border border-slate-200 bg-white p-3.5">
        <div className="mb-1.5 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500">
          <span className="font-bold text-slate-800">{item.senderName}</span>
          <span className="capitalize">{item.senderRole.replace(/_/g, " ")}</span>
          <time dateTime={item.createdAt} className="ml-auto">
            {new Date(item.createdAt).toLocaleString("en-IN", {
              day: "2-digit",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </time>
        </div>
        <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-slate-800">
          <MessageText message={item.message} />
        </p>
        {meta?.extraNote && <p className="mt-1.5 text-xs text-indigo-700">{meta.extraNote}</p>}
      </div>

      {(item.patientName || visitFacts.length > 0) && (
        <section>
          <SectionTitle>Patient and visit</SectionTitle>
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            {item.patientName && (
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-blue-600 ring-1 ring-slate-200">
                  <UserRound className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-bold text-slate-900">
                    {item.patientName}
                  </div>
                  <div className="flex flex-wrap gap-x-2.5 text-[11px] text-slate-500">
                    {item.patientUhid && <span className="font-mono">{item.patientUhid}</span>}
                    {item.patientPhone && (
                      <a
                        href={`tel:${item.patientPhone}`}
                        className="inline-flex items-center gap-1 hover:text-blue-700"
                      >
                        <Phone className="h-3 w-3" />
                        {item.patientPhone}
                      </a>
                    )}
                  </div>
                </div>
                {meta?.tokenNumber != null && (
                  <span className="rounded-lg bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-800 ring-1 ring-inset ring-amber-200">
                    Token #{meta.tokenNumber}
                  </span>
                )}
              </div>
            )}
            {visitFacts.length > 0 && (
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                {visitFacts.map(({ icon: Icon, text }) => (
                  <span key={text} className="inline-flex items-center gap-1.5">
                    <Icon className="h-3.5 w-3.5 text-slate-400" />
                    {text}
                  </span>
                ))}
                {meta?.department && <span className="text-slate-500">{meta.department}</span>}
              </div>
            )}
          </div>
        </section>
      )}

      {item.tests && item.tests.length > 0 && (
        <section>
          <SectionTitle>Tests</SectionTitle>
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
            {item.tests.map((test) => {
              const state = testState(test);
              return (
                <li key={test.id} className="flex items-center justify-between gap-3 px-3.5 py-2">
                  <span
                    className={cn(
                      "text-[13px] font-semibold text-slate-800",
                      test.status === "CANCELLED" && "line-through text-slate-400"
                    )}
                  >
                    {test.name}
                  </span>
                  <span
                    className={cn("shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold", state.tone)}
                  >
                    {state.text}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {item.therapyOrders && item.therapyOrders.length > 0 && (
        <section>
          <SectionTitle>Therapies</SectionTitle>
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
            {item.therapyOrders.map((order) => (
              <li
                key={order.id}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3.5 py-2"
              >
                <div className="min-w-0">
                  <div
                    className={cn(
                      "text-[13px] font-semibold text-slate-800",
                      order.isWithdrawn && "line-through text-slate-400"
                    )}
                  >
                    {order.name}
                  </div>
                  {order.details && (
                    <div className="text-[11px] text-slate-500">{order.details}</div>
                  )}
                </div>
                <div className="flex flex-wrap gap-1">
                  {therapyStates(order).map((state) => (
                    <span
                      key={state.text}
                      className={cn("rounded-md px-2 py-0.5 text-[11px] font-semibold", state.tone)}
                    >
                      {state.text}
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {therapies.length > 0 && (
        <section>
          <SectionTitle>Prescribed therapies</SectionTitle>
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
            {therapies.map((therapy, i) => (
              <li key={`${therapy.name}-${i}`} className="px-3.5 py-2">
                <div className="text-[13px] font-semibold text-slate-800">{therapy.name}</div>
                {(therapy.frequency || therapy.duration) && (
                  <div className="text-[11px] text-slate-500">
                    {[therapy.frequency, therapy.duration].filter(Boolean).join(" · ")}
                  </div>
                )}
              </li>
            ))}
          </ul>
          {!item.visit?.isPrescriptionSigned && (
            <p className="mt-1.5 text-[11px] font-medium text-amber-700">
              The doctor has not signed this prescription yet. Confirm before booking.
            </p>
          )}
        </section>
      )}

      <section>
        <SectionTitle>Next steps</SectionTitle>
        {actions.length > 0 ? (
          <div className="grid grid-cols-2 gap-1.5">
            {actions.map((action, i) => {
              const Icon = ACTION_ICONS[action.id];
              return (
                <button
                  key={action.id}
                  type="button"
                  onClick={() => onAction(item, action)}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 py-2 text-left text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50",
                    i === 0
                      ? "col-span-2 border-blue-600 bg-blue-600 text-white hover:bg-blue-700"
                      : "border-slate-200 bg-white text-slate-800 hover:border-blue-300 hover:bg-blue-50/50"
                  )}
                >
                  <Icon className={cn("h-4 w-4 shrink-0", i > 0 && "text-blue-600")} />
                  <span className="flex-1">{action.label}</span>
                  {i === 0 && <ChevronRight className="h-4 w-4 shrink-0 opacity-60" />}
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            Your role has no further actions for this notification.
          </p>
        )}
      </section>

      <div className="flex justify-end border-t border-slate-100 pt-3">
        {!item.isActioned ? (
          <Button type="button" variant="outline" size="sm" onClick={() => onMarkDone(item.id)}>
            <CheckCheck />
            Mark done
          </Button>
        ) : (
          // Test orders are closed by billing them, so they are not reopened by hand.
          !isTestOrder && (
            <Button type="button" variant="ghost" size="sm" onClick={() => onReopen(item.id)}>
              <RotateCcw />
              Reopen
            </Button>
          )
        )}
      </div>
    </article>
  );
}
