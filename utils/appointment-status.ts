import type { AppointmentStatus } from "@/types/hms";

/**
 * Single source of truth for appointment status colours & labels.
 * Keeps the queue cards, calendar blocks, matrix strips and day/week/month
 * views visually consistent (never colour-only: every surface also shows a label).
 */
export interface AppointmentStatusMeta {
  label: string;
  /** Solid dot / accent-bar colour. */
  dot: string;
  /** Compact pill (bg + text + border). */
  chip: string;
  /** Calendar block surface (bg + border + text + hover). */
  block: string;
}

export const APPOINTMENT_STATUS_META: Record<AppointmentStatus, AppointmentStatusMeta> = {
  pending_approval: {
    label: "Pending Approval",
    dot: "bg-amber-400",
    chip: "border-amber-200 bg-amber-50 text-amber-700",
    block: "border-amber-300 bg-amber-50/80 text-amber-900 hover:bg-amber-50",
  },
  scheduled: {
    label: "Scheduled",
    dot: "bg-slate-400",
    chip: "border-slate-200 bg-slate-50 text-slate-700",
    block: "border-slate-200 bg-white text-slate-800 hover:border-blue-300 hover:bg-blue-50/40",
  },
  arrived: {
    label: "Arrived",
    dot: "bg-amber-500",
    chip: "border-amber-200 bg-amber-50 text-amber-700",
    block: "border-amber-300 bg-amber-50/80 text-amber-900 hover:bg-amber-50",
  },
  in_consultation: {
    label: "In Consultation",
    dot: "bg-blue-600",
    chip: "border-blue-200 bg-blue-50 text-blue-700",
    block: "border-blue-300 bg-blue-50/80 text-blue-900 hover:bg-blue-50",
  },
  completed: {
    label: "Completed",
    dot: "bg-emerald-600",
    chip: "border-emerald-200 bg-emerald-50 text-emerald-700",
    block: "border-emerald-300 bg-emerald-50/70 text-emerald-900 hover:bg-emerald-50",
  },
  cancelled: {
    label: "Cancelled",
    dot: "bg-rose-500",
    chip: "border-rose-200 bg-rose-50 text-rose-700",
    block: "border-rose-200 bg-rose-50/60 text-rose-800 hover:bg-rose-50",
  },
  no_show: {
    label: "No Show",
    dot: "bg-rose-500",
    chip: "border-rose-200 bg-rose-50 text-rose-700",
    block: "border-rose-200 bg-rose-50/60 text-rose-800 hover:bg-rose-50",
  },
};

export function getAppointmentStatusMeta(status?: string | null): AppointmentStatusMeta {
  if (status && status in APPOINTMENT_STATUS_META) {
    return APPOINTMENT_STATUS_META[status as AppointmentStatus];
  }
  return APPOINTMENT_STATUS_META.scheduled;
}
