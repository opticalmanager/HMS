"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { StaffNotificationItem } from "@/hooks/useStaffNotifications";
import { useStaffAccess } from "@/hooks/useStaffAccess";
import { invalidateSwrCache } from "@/lib/client-swr";
import type {
  NotificationAccess,
  NotificationAction,
} from "@/lib/notifications/presentation";
import { canBookTherapy, isTherapyOrderNotification } from "@/lib/opd/therapy-plan";
import type { Patient } from "@/types/hms";
import { getLocalDateStr } from "@/utils/appointment-time";
import { mapPatientRowToUi } from "@/utils/patient-mapper";

// The booking form is large, and the bell is on every page.
const AppointmentBookingModal = dynamic(
  () =>
    import("@/components/appointments/AppointmentBookingModal").then(
      (m) => m.AppointmentBookingModal
    ),
  { ssr: false }
);

interface Booking {
  key: number;
  open: boolean;
  patient: Patient;
  item: StaffNotificationItem;
  mode: "CONSULTATION" | "CARE_PLAN";
}

/**
 * Carries out the next step chosen on a notification. Render `bookingModal` somewhere that
 * stays mounted: the booking form shows the token slip after it has closed itself.
 */
export function useNotificationActions({
  onBooked,
  onOrderChanged,
  onLeave,
}: {
  onBooked: (id: string) => void;
  /** Loads the notifications again, because the state of an order has changed. */
  onOrderChanged: () => void;
  /** Called before the screen changes, so that an open panel can close. */
  onLeave?: () => void;
}) {
  const router = useRouter();
  const { role, allowedPages, controls } = useStaffAccess();
  const [booking, setBooking] = React.useState<Booking | null>(null);
  const isLoadingRef = React.useRef(false);

  const access: NotificationAccess = { role, allowedPages, controls };

  const run = async (item: StaffNotificationItem, action: NotificationAction) => {
    if (action.href) {
      onLeave?.();
      router.push(action.href);
      return;
    }
    if (!item.patientId || isLoadingRef.current) return;
    isLoadingRef.current = true;
    try {
      const res = await fetch(`/api/crm/patients/${encodeURIComponent(item.patientId)}`);
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success || !data.patient) {
        throw new Error(data?.error || "The patient could not be loaded.");
      }
      onLeave?.();
      setBooking({
        key: Date.now(),
        open: true,
        patient: mapPatientRowToUi(data.patient),
        item,
        mode: action.id === "book_therapy" ? "CARE_PLAN" : "CONSULTATION",
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The booking form did not open.");
    } finally {
      isLoadingRef.current = false;
    }
  };

  const bookingModal = booking ? (
    <AppointmentBookingModal
      key={booking.key}
      open={booking.open}
      onOpenChange={(open) => setBooking((current) => current && { ...current, open })}
      initialPatient={booking.patient}
      initialDate={getLocalDateStr()}
      initialDoctorId={booking.item.visit?.doctorId ?? undefined}
      initialVisitMode={booking.mode}
      initialCarePlanId={booking.item.therapyOrders?.find(canBookTherapy)?.id}
      onBookSuccess={() => {
        // A therapy order is done when all of it is billed and booked, which the server decides.
        if (isTherapyOrderNotification(booking.item.metadataJson)) onOrderChanged();
        else onBooked(booking.item.id);
        invalidateSwrCache("appts:list:");
        window.dispatchEvent(new Event("hms-appointments-updated"));
      }}
    />
  ) : null;

  return { access, run, bookingModal };
}
