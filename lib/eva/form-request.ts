/**
 * A built-in form that EVA opens with the spoken values already in it. A person checks it
 * and presses its own Save button. Values that were not spoken stay empty.
 */
export type EvaFormRequest =
  | {
      form: "register_patient";
      fullName?: string;
      phone?: string;
      age?: string;
      gender?: "male" | "female" | "other";
      city?: string;
      allergies?: string[];
      chronicConditions?: string[];
    }
  | {
      form: "edit_patient";
      patientId: string;
      phone?: string;
      city?: string;
      address?: string;
      allergies?: string[];
      chronicConditions?: string[];
    }
  | {
      form: "book_appointment";
      /** Left out for somebody who is not registered yet. The form then registers them. */
      patientId?: string;
      patientName?: string;
      phone?: string;
      age?: string;
      gender?: "male" | "female" | "other";
      doctorId?: string;
      date?: string;
      timeSlot?: string;
      chiefComplaints?: string;
    }
  | { form: "edit_appointment"; appointmentId: string; date?: string; timeSlot?: string }
  | {
      form: "block_time";
      doctorId?: string;
      startDate?: string;
      endDate?: string;
      startTime?: string;
      endTime?: string;
      isFullDay?: boolean;
      reason?: string;
    }
  | {
      form: "new_enquiry";
      patientName?: string;
      phone?: string;
      chiefComplaint?: string;
      preferredDate?: string;
      channel?: string;
    };

/** Whether two requests are for the same record, so that one form is not opened twice. */
export function isSameEvaForm(a: EvaFormRequest, b: EvaFormRequest): boolean {
  const target = (r: EvaFormRequest) =>
    "appointmentId" in r
      ? r.appointmentId
      : r.form === "book_appointment"
      ? r.patientId ?? r.patientName
      : r.form === "edit_patient"
      ? r.patientId
      : r.form === "register_patient"
      ? r.fullName
      : r.form === "new_enquiry"
      ? r.patientName
      : r.form === "block_time"
      ? `${r.doctorId} ${r.startDate}`
      : undefined;
  return a.form === b.form && target(a) === target(b);
}

export const EVA_FORM_LABELS: Record<EvaFormRequest["form"], string> = {
  register_patient: "patient registration",
  edit_patient: "patient details",
  book_appointment: "appointment booking",
  edit_appointment: "appointment changes",
  block_time: "blocked time",
  new_enquiry: "new enquiry",
};
