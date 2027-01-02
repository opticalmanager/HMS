"use client";

import * as React from "react";
import { Check, HeartPulse } from "lucide-react";
import { canBookTherapy, type TherapyOrderView } from "@/lib/opd/therapy-plan";
import { cn } from "@/lib/utils";

interface PrescribedTherapyPickerProps {
  patientId: string;
  /** Chosen first when it still has sessions to book, for example from a notification. */
  preferredId?: string;
  value: TherapyOrderView | null;
  onChange: (order: TherapyOrderView | null) => void;
}

/**
 * The therapies that a doctor prescribed for this patient. Choosing one books the sessions for
 * that plan, so that its progress and bill stay together. Shows nothing when there is none.
 * Give it the patient as `key`, so that the choice never carries over to another patient.
 */
export function PrescribedTherapyPicker({
  patientId,
  preferredId,
  value,
  onChange,
}: PrescribedTherapyPickerProps) {
  const [orders, setOrders] = React.useState<TherapyOrderView[]>([]);
  const onChangeRef = React.useRef(onChange);
  React.useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  React.useEffect(() => {
    let isActive = true;
    const load = async () => {
      try {
        const res = await fetch(
          `/api/crm/therapy-orders?patientId=${encodeURIComponent(patientId)}`,
          { cache: "no-store" }
        );
        const data = await res.json().catch(() => null);
        if (!isActive || !res.ok || !data?.success) return;
        const bookable = (data.orders as TherapyOrderView[]).filter(canBookTherapy);
        setOrders(bookable);
        const open = bookable.filter((order) => order.isOpen);
        const first =
          bookable.find((order) => order.id === preferredId) ?? (open.length === 1 ? open[0] : null);
        if (first) onChangeRef.current(first);
      } catch {
        // Booking still works without the list.
      }
    };
    void load();
    return () => {
      isActive = false;
      onChangeRef.current(null);
    };
  }, [patientId, preferredId]);

  if (orders.length === 0) return null;

  return (
    <fieldset className="rounded-lg border border-violet-200 bg-violet-50/50 p-2.5">
      <legend className="flex items-center gap-1.5 px-1 text-[11px] font-bold text-violet-900">
        <HeartPulse className="h-3.5 w-3.5" />
        Prescribed by the doctor
      </legend>
      <div className="space-y-1.5">
        {orders.map((order) => {
          const isChosen = value?.id === order.id;
          return (
            <button
              key={order.id}
              type="button"
              aria-pressed={isChosen}
              onClick={() => onChange(isChosen ? null : order)}
              className={cn(
                "flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg border px-2.5 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/50",
                isChosen
                  ? "border-violet-500 bg-white"
                  : "border-slate-200 bg-white/70 hover:border-violet-300"
              )}
            >
              <span
                className={cn(
                  "flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                  isChosen ? "border-violet-600 bg-violet-600 text-white" : "border-slate-300"
                )}
              >
                {isChosen && <Check className="h-3 w-3" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 min-w-0">
                  <span className="truncate text-xs font-bold text-slate-900">{order.name}</span>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wide",
                      order.setting === "tele"
                        ? "bg-sky-100 text-sky-800"
                        : "bg-violet-100 text-violet-800"
                    )}
                  >
                    {order.setting === "tele" ? "Tele" : "Clinic"}
                  </span>
                </span>
                {order.details && (
                  <span className="block truncate text-[11px] text-slate-500">{order.details}</span>
                )}
              </span>
              <span className="shrink-0 text-right text-[11px] font-semibold text-slate-600">
                {order.sessions > 0
                  ? `${order.booked} of ${order.sessions} booked`
                  : "No number of sessions given"}
                <span
                  className={cn("block", order.isBilled ? "text-emerald-700" : "text-amber-700")}
                >
                  {order.isBilled ? "Billed" : "Not billed"}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-1.5 text-[11px] text-slate-600">
        {value
          ? "These sessions count towards the chosen therapy."
          : "Choose a therapy, or leave it open to book sessions on their own."}
      </p>
    </fieldset>
  );
}
