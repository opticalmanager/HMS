"use client";

import type { Appointment } from "@/types/hms";
import { AppointmentMatrixGrid } from "@/components/appointments/AppointmentMatrixGrid";

interface AppointmentMonthViewProps {
  year: number;
  month: number;
  selectedDate: string;
  appointments: Appointment[];
  selectedDoctorId?: string;
  onSelectDate: (dateStr: string) => void;
  onSelectAppointment: (apt: Appointment) => void;
}

/**
 * Month view renders the same month matrix as the Matrix view — one shared grid
 * so status colours, the legend, the status-distribution bar and keyboard
 * navigation can never diverge between the two view modes.
 */
export function AppointmentMonthView(props: AppointmentMonthViewProps) {
  return <AppointmentMatrixGrid {...props} />;
}
