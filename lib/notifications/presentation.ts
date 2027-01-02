import type { StaffNotificationMetadata } from "@/db/schema/notifications";
import { isTestOrderNotification, type TestOrderView } from "@/lib/opd/test-orders";
import {
  canBillTherapy,
  canBookTherapy,
  isTherapyOrderNotification,
  type TherapyOrderView,
} from "@/lib/opd/therapy-plan";
import { getPageKeyForPath } from "@/lib/staff-access";

export interface NotificationTherapy {
  name: string;
  frequency: string | null;
  duration: string | null;
}

export interface NotificationVisit {
  doctorId: string | null;
  therapies: NotificationTherapy[];
  isPrescriptionSigned: boolean;
}

/** The parts of a notification that decide what it is and what can be done about it. */
export interface NotificationSubject {
  message: string;
  sourcePage: string;
  sourcePath: string;
  senderName: string;
  patientId?: string | null;
  patientName?: string | null;
  appointmentId?: string | null;
  metadataJson?: Pick<StaffNotificationMetadata, "kind"> | null;
  tests?: TestOrderView[];
  therapyOrders?: TherapyOrderView[];
  visit?: NotificationVisit;
}

export type NotificationKind =
  | "test_order"
  | "therapy"
  | "arrival"
  | "cabin_call"
  | "appointment"
  | "billing"
  | "consultation"
  | "mention";

export const NOTIFICATION_KIND_LABELS: Record<NotificationKind, string> = {
  test_order: "Test order",
  therapy: "Therapy",
  arrival: "Patient arrived",
  cabin_call: "Call to cabin",
  appointment: "Appointment",
  billing: "Billing",
  consultation: "Consultation",
  mention: "Mention",
};

export function getNotificationKind(item: NotificationSubject): NotificationKind {
  if (isTestOrderNotification(item.metadataJson)) return "test_order";
  if (isTherapyOrderNotification(item.metadataJson)) return "therapy";
  // The two system messages of the appointment queue are recognised by how they begin.
  if (item.sourcePage === "Appointments" && item.message.startsWith("Patient Arrived:")) {
    return "arrival";
  }
  if (item.sourcePage === "OPD Clinical" && item.message.startsWith("Call to Cabin:")) {
    return "cabin_call";
  }
  if (item.visit?.therapies.length) return "therapy";
  if (item.sourcePage === "Appointments") return "appointment";
  if (item.sourcePage.startsWith("Billing")) return "billing";
  if (item.sourcePage.startsWith("OPD")) return "consultation";
  return "mention";
}

/** Why this reached the reader, in one sentence. */
export function describeNotificationReason(item: NotificationSubject): string {
  switch (getNotificationKind(item)) {
    case "test_order":
      return `${item.senderName} ordered or changed tests that the front desk has to bill.`;
    case "arrival":
      return "A patient has checked in and is ready to be seen.";
    case "cabin_call":
      return "The doctor is calling this patient in. Please direct them to the cabin.";
    case "therapy":
      if (isTherapyOrderNotification(item.metadataJson)) {
        return `${item.senderName} prescribed or changed therapies that the front desk has to bill and book.`;
      }
      return `${item.senderName} tagged you about a visit with prescribed therapies.`;
    default:
      return `${item.senderName} tagged you from ${item.sourcePage}.`;
  }
}

export interface NotificationAccess {
  role: string | null;
  allowedPages: string[] | null;
  controls: { canManageAppointments?: boolean; canIssueInvoices?: boolean };
}

export type NotificationActionId =
  | "bill_tests"
  | "book_appointment"
  | "book_therapy"
  | "create_bill"
  | "open_opd"
  | "open_chart"
  | "open_source";

export interface NotificationAction {
  id: NotificationActionId;
  label: string;
  /** Left out for bookings, which open on the current screen. */
  href?: string;
}

/** Notification links are written by clients, so only paths inside this app are followed. */
export const isInternalPath = (path: string) => /^\/(?![/\\])[^\\\s]*$/.test(path);

function withQuery(path: string, params: Record<string, string | null | undefined>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const text = query.toString();
  return text ? `${path}?${text}` : path;
}

/** The next steps this person may take, the most useful one first. */
export function getNotificationActions(
  item: NotificationSubject,
  access: NotificationAccess
): NotificationAction[] {
  if (!access.role) return [];
  const isOwner = access.role === "owner";
  const canOpen = (page: string) => isOwner || (access.allowedPages ?? []).includes(page);
  const canBook =
    Boolean(item.patientId) &&
    canOpen("appointments") &&
    (isOwner || access.controls.canManageAppointments !== false);
  const canBill =
    canOpen("billing") && (isOwner || access.controls.canIssueInvoices !== false);
  const kind = getNotificationKind(item);

  const sourcePage = isInternalPath(item.sourcePath)
    ? getPageKeyForPath(item.sourcePath.split("?")[0])
    : null;
  // The source of an order is its bill, which has a button of its own.
  const isTherapyOrder = isTherapyOrderNotification(item.metadataJson);
  const therapyOrders = item.therapyOrders ?? [];
  const source: NotificationAction | null =
    kind !== "test_order" && !isTherapyOrder && sourcePage && canOpen(sourcePage)
      ? { id: "open_source", label: `Open ${item.sourcePage}`, href: item.sourcePath }
      : null;

  const billTests: NotificationAction | null =
    kind === "test_order" &&
    canBill &&
    item.tests?.some((test) => test.status === "ORDERED") &&
    isInternalPath(item.sourcePath)
      ? { id: "bill_tests", label: "Bill tests", href: item.sourcePath }
      : null;
  const billTherapies: NotificationAction | null =
    isTherapyOrder && canBill && therapyOrders.some(canBillTherapy) && isInternalPath(item.sourcePath)
      ? { id: "create_bill", label: "Create bill", href: item.sourcePath }
      : null;
  const createBill: NotificationAction | null = isTherapyOrder
    ? billTherapies
    : kind !== "test_order" && canBill && item.patientId
      ? {
          id: "create_bill",
          label: "Create bill",
          href: withQuery("/billing", {
            patientId: item.patientId,
            appointmentId: item.appointmentId,
            doctorId: item.visit?.doctorId,
          }),
        }
      : null;
  const bookAppointment: NotificationAction | null = canBook
    ? { id: "book_appointment", label: "Book appointment" }
    : null;
  const bookTherapy: NotificationAction | null = canBook &&
    (!isTherapyOrder || therapyOrders.some(canBookTherapy))
    ? { id: "book_therapy", label: "Book therapy" }
    : null;
  const openOpd: NotificationAction | null =
    canOpen("opd") && item.patientId
      ? {
          id: "open_opd",
          label: "Open in OPD",
          href: withQuery("/opd", {
            patientId: item.patientId,
            appointmentId: item.appointmentId,
          }),
        }
      : null;
  const openChart: NotificationAction | null =
    canOpen("patients") && item.patientId
      ? { id: "open_chart", label: "Patient chart", href: `/patients/${item.patientId}` }
      : null;

  const first: Record<NotificationKind, Array<NotificationAction | null>> = {
    test_order: [billTests],
    therapy: [bookTherapy, billTherapies, source],
    arrival: [openOpd],
    cabin_call: [source],
    appointment: [source, bookAppointment],
    billing: [createBill, source],
    consultation: [openOpd],
    mention: [source],
  };
  const all = [
    ...first[kind],
    bookAppointment,
    bookTherapy,
    createBill,
    openOpd,
    openChart,
    source,
  ];

  const seen = new Set<string>();
  return all.filter((action): action is NotificationAction => {
    if (!action) return false;
    // A source link that leads to a module already offered would be the same button twice.
    const target = action.href?.split("?")[0];
    const isRepeatedSource =
      action.id === "open_source" && (target === "/opd" || target === "/billing") &&
      all.some((other) => other && other.id !== "open_source" && other.href?.split("?")[0] === target);
    if (seen.has(action.id) || isRepeatedSource) return false;
    seen.add(action.id);
    return true;
  });
}
