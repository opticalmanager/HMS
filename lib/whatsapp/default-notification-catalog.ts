import type { NotificationCategory } from "@/db/schema/notifications";

export interface DefaultNotificationTemplateDef {
  templateKey: string;
  category: NotificationCategory;
  label: string;
  description: string;
  recipientType: "PATIENT" | "DOCTOR" | "STAFF";
  metaTemplateName: string;
  language: string;
  headerText: string | null;
  bodyTemplate: string;
  footerText: string | null;
  availableVariables: string[];
  sampleValues: Record<string, string>;
}

export interface DefaultNotificationTriggerDef {
  eventType: string;
  category: NotificationCategory;
  label: string;
  description: string;
  defaultEnabled: boolean;
  isCore: boolean;
  recipientRole: "PATIENT" | "DOCTOR" | "BOTH";
  delayMinutes: number;
  respectQuietHours: boolean;
  templateKey: string;
}

export const NOTIFICATION_CATEGORY_LABELS: Record<NotificationCategory, string> = {
  APPOINTMENT: "Appointments & Visits",
  DOCTOR_ALERT: "Doctor Alerts",
  CLINICAL_RX: "Clinical & Prescriptions",
  BILLING: "Billing & Payments",
  REMINDER_FOLLOWUP: "Reminders & Follow-ups",
  WAITLIST_ENQUIRY: "Waitlist & Enquiries",
};

export const DEFAULT_NOTIFICATION_TEMPLATES: DefaultNotificationTemplateDef[] = [
  {
    templateKey: "appointment.confirmed",
    category: "APPOINTMENT",
    label: "Appointment Booked / Confirmed",
    description:
      "Sent immediately to the patient when a consultancy, service follow-up, or walk-in appointment is booked and confirmed.",
    recipientType: "PATIENT",
    metaTemplateName: "appointment_confirmed",
    language: "en",
    headerText: "Appointment Confirmed",
    bodyTemplate: [
      "Hello {{patientName}},",
      "",
      "Your appointment at *{{branchName}}* is *Confirmed*.",
      "• *Doctor:* {{doctorName}}",
      "• *Date:* {{date}}",
      "• *Time:* {{time}}",
      "• *Department:* {{department}}",
      "{{branchAddressLine}}",
      "{{mapsLinkLine}}",
      "{{formLinkLine}}",
      "",
      "Please arrive 10 minutes before your slot. Reply here if you need any assistance.",
    ].join("\n"),
    footerText: "Powered by Clinic Care Desk",
    availableVariables: [
      "patientName",
      "doctorName",
      "branchName",
      "date",
      "time",
      "tokenNumber",
      "department",
      "branchAddress",
      "mapsLink",
      "formLink",
    ],
    sampleValues: {
      patientName: "Aarav Sharma",
      doctorName: "Dr. Rajeev Prasad",
      branchName: "Visual Eyez — Noida",
      date: "16/12/2026",
      time: "10:30 AM",
      tokenNumber: "#14",
      department: "Orthoptics / BV",
      branchAddress: "Sector 18, Noida",
      mapsLink: "https://maps.google.com/?q=Visual+Eyez+Noida",
      formLink: "https://portal.clinic.in/pre-visit/demo",
    },
  },
  {
    templateKey: "appointment.pending_approval",
    category: "APPOINTMENT",
    label: "Appointment Awaiting Doctor Approval",
    description:
      "Sent when a booking requires practitioner approval before final slot confirmation.",
    recipientType: "PATIENT",
    metaTemplateName: "appointment_pending_approval",
    language: "en",
    headerText: "Appointment Request Received",
    bodyTemplate: [
      "Hello {{patientName}},",
      "",
      "We have received your appointment request at *{{branchName}}* and it is awaiting doctor approval.",
      "• *Doctor:* {{doctorName}}",
      "• *Requested Date:* {{date}}",
      "• *Requested Slot:* {{time}}",
      "• *Service:* {{department}}",
      "",
      "We will confirm your slot via WhatsApp as soon as the doctor reviews it.",
    ].join("\n"),
    footerText: null,
    availableVariables: [
      "patientName",
      "doctorName",
      "branchName",
      "date",
      "time",
      "department",
    ],
    sampleValues: {
      patientName: "Aarav Sharma",
      doctorName: "Dr. Rajeev Prasad",
      branchName: "Visual Eyez — Noida",
      date: "16/12/2026",
      time: "11:00 AM",
      department: "Myopia Control",
    },
  },
  {
    templateKey: "appointment.approval_rejected",
    category: "APPOINTMENT",
    label: "Appointment Request Declined",
    description:
      "Sent to the patient if a requested appointment slot could not be approved by the practitioner.",
    recipientType: "PATIENT",
    metaTemplateName: "appointment_approval_rejected",
    language: "en",
    headerText: "Appointment Update",
    bodyTemplate: [
      "Hello {{patientName}},",
      "",
      "Your appointment request with {{doctorName}} on *{{date}}* ({{time}}) at *{{branchName}}* could not be approved.",
      "{{reasonLine}}",
      "",
      "Please reply here or call our reception desk to choose an alternate slot.",
    ].join("\n"),
    footerText: null,
    availableVariables: [
      "patientName",
      "doctorName",
      "branchName",
      "date",
      "time",
      "reason",
    ],
    sampleValues: {
      patientName: "Aarav Sharma",
      doctorName: "Dr. Rajeev Prasad",
      branchName: "Visual Eyez — Noida",
      date: "16/12/2026",
      time: "11:00 AM",
      reason: "Doctor in emergency OT",
    },
  },
  {
    templateKey: "appointment.rescheduled",
    category: "APPOINTMENT",
    label: "Appointment Updated / Rescheduled",
    description:
      "Sent automatically whenever an appointment date, time slot, or doctor is updated or rescheduled.",
    recipientType: "PATIENT",
    metaTemplateName: "appointment_rescheduled",
    language: "en",
    headerText: "Appointment Rescheduled",
    bodyTemplate: [
      "Hello {{patientName}},",
      "",
      "Your appointment at *{{branchName}}* has been *Rescheduled*.",
      "• *Doctor:* {{doctorName}}",
      "• *New Date:* {{date}}",
      "• *New Time:* {{time}}",
      "{{branchAddressLine}}",
      "",
      "Reply here if you need any further changes.",
    ].join("\n"),
    footerText: null,
    availableVariables: [
      "patientName",
      "doctorName",
      "branchName",
      "date",
      "time",
      "tokenNumber",
      "branchAddress",
    ],
    sampleValues: {
      patientName: "Aarav Sharma",
      doctorName: "Dr. Rajeev Prasad",
      branchName: "Visual Eyez — Noida",
      date: "17/12/2026",
      time: "04:00 PM",
      tokenNumber: "#06",
      branchAddress: "Sector 18, Noida",
    },
  },
  {
    templateKey: "appointment.cancelled",
    category: "APPOINTMENT",
    label: "Appointment Cancelled",
    description:
      "Sent when an appointment is cancelled from the desk, calendar, or patient request.",
    recipientType: "PATIENT",
    metaTemplateName: "appointment_cancelled",
    language: "en",
    headerText: "Appointment Cancelled",
    bodyTemplate: [
      "Hello {{patientName}},",
      "",
      "Your appointment with {{doctorName}} on *{{date}}* ({{time}}) at *{{branchName}}* has been *Cancelled*.",
      "{{reasonLine}}",
      "",
      "Reply here anytime if you would like to book a new appointment.",
    ].join("\n"),
    footerText: null,
    availableVariables: [
      "patientName",
      "doctorName",
      "branchName",
      "date",
      "time",
      "reason",
    ],
    sampleValues: {
      patientName: "Aarav Sharma",
      doctorName: "Dr. Rajeev Prasad",
      branchName: "Visual Eyez — Noida",
      date: "16/12/2026",
      time: "10:30 AM",
      reason: "Patient requested cancellation",
    },
  },
  {
    templateKey: "appointment.patient_arrived",
    category: "APPOINTMENT",
    label: "Patient Checked In (Queue Token)",
    description:
      "Sent to the patient (and/or doctor) when reception marks the patient as arrived/checked in.",
    recipientType: "PATIENT",
    metaTemplateName: "patient_checked_in",
    language: "en",
    headerText: "Checked In",
    bodyTemplate: [
      "Hello {{patientName}},",
      "",
      "You are checked in at *{{branchName}}* for your consultation with {{doctorName}}.",
      "• *Slot:* {{time}}",
      "",
      "Our team will call you into the cabin shortly.",
    ].join("\n"),
    footerText: null,
    availableVariables: [
      "patientName",
      "doctorName",
      "branchName",
      "tokenNumber",
      "time",
      "date",
    ],
    sampleValues: {
      patientName: "Aarav Sharma",
      doctorName: "Dr. Rajeev Prasad",
      branchName: "Visual Eyez — Noida",
      tokenNumber: "#14",
      time: "10:30 AM",
      date: "16/12/2026",
    },
  },
  {
    templateKey: "appointment.reschedule_needed",
    category: "APPOINTMENT",
    label: "Slot Blocked — Reschedule Required",
    description:
      "Sent to affected patients when a doctor blocks a time slot or declares emergency unavailability.",
    recipientType: "PATIENT",
    metaTemplateName: "appointment_reschedule_needed",
    language: "en",
    headerText: "Schedule Change Notice",
    bodyTemplate: [
      "Hello {{patientName}},",
      "",
      "Your appointment slot requires rescheduling due to an updated clinic schedule.",
      "• *Doctor:* {{doctorName}}",
      "• *Date:* {{date}}",
      "• *Time:* {{time}}",
      "• *Clinic:* {{branchName}}",
      "",
      "Please reply here so our desk can assist you with the best available slot.",
    ].join("\n"),
    footerText: null,
    availableVariables: ["patientName", "doctorName", "branchName", "date", "time"],
    sampleValues: {
      patientName: "Aarav Sharma",
      doctorName: "Dr. Rajeev Prasad",
      branchName: "Visual Eyez — Noida",
      date: "16/12/2026",
      time: "03:00 PM",
    },
  },
  {
    templateKey: "appointment.doctor_notified",
    category: "DOCTOR_ALERT",
    label: "Doctor Alert: New Appointment / Walk-In",
    description:
      "Sent to the consulting doctor's WhatsApp when a new appointment or walk-in patient is assigned.",
    recipientType: "DOCTOR",
    metaTemplateName: "doctor_appointment_scheduled",
    language: "en",
    headerText: "New Patient Scheduled",
    bodyTemplate: [
      "*New Appointment Scheduled*",
      "• *Patient:* {{patientName}}",
      "• *Date:* {{date}}",
      "• *Time:* {{time}}",
      "• *Token:* {{tokenNumber}}",
      "• *Service:* {{department}}",
      "{{chiefComplaintsLine}}",
    ].join("\n"),
    footerText: null,
    availableVariables: [
      "doctorName",
      "patientName",
      "branchName",
      "date",
      "time",
      "tokenNumber",
      "department",
      "chiefComplaints",
    ],
    sampleValues: {
      doctorName: "Dr. Rajeev Prasad",
      patientName: "Aarav Sharma",
      branchName: "Visual Eyez — Noida",
      date: "16/12/2026",
      time: "10:30 AM",
      tokenNumber: "#14",
      department: "Orthoptics / BV",
      chiefComplaints: "Blurred near vision since 2 weeks",
    },
  },
  {
    templateKey: "appointment.doctor_rescheduled",
    category: "DOCTOR_ALERT",
    label: "Doctor Alert: Appointment Rescheduled",
    description:
      "Sent to the consulting doctor's WhatsApp whenever an appointment's date, time slot, or doctor is changed.",
    recipientType: "DOCTOR",
    metaTemplateName: "doctor_appointment_rescheduled",
    language: "en",
    headerText: "Appointment Rescheduled",
    bodyTemplate: [
      "*Appointment Rescheduled*",
      "• *Patient:* {{patientName}}",
      "• *New Date:* {{date}}",
      "• *New Time:* {{time}}",
      "• *Token:* {{tokenNumber}}",
      "• *Branch:* {{branchName}}",
      "{{reasonLine}}",
    ].join("\n"),
    footerText: null,
    availableVariables: [
      "doctorName",
      "patientName",
      "branchName",
      "date",
      "time",
      "tokenNumber",
      "reason",
    ],
    sampleValues: {
      doctorName: "Dr. Rajeev Prasad",
      patientName: "Aarav Sharma",
      branchName: "Visual Eyez — Noida",
      date: "17/12/2026",
      time: "04:00 PM",
      tokenNumber: "#06",
      reason: "Patient requested slot change",
    },
  },
  {
    templateKey: "appointment.doctor_cancelled",
    category: "DOCTOR_ALERT",
    label: "Doctor Alert: Appointment Cancelled",
    description:
      "Sent to the consulting doctor's WhatsApp whenever a scheduled appointment is cancelled.",
    recipientType: "DOCTOR",
    metaTemplateName: "doctor_appointment_cancelled",
    language: "en",
    headerText: "Appointment Cancelled",
    bodyTemplate: [
      "*Appointment Cancelled*",
      "• *Patient:* {{patientName}}",
      "• *Date:* {{date}}",
      "• *Time:* {{time}}",
      "• *Branch:* {{branchName}}",
      "{{reasonLine}}",
    ].join("\n"),
    footerText: null,
    availableVariables: [
      "doctorName",
      "patientName",
      "branchName",
      "date",
      "time",
      "reason",
    ],
    sampleValues: {
      doctorName: "Dr. Rajeev Prasad",
      patientName: "Aarav Sharma",
      branchName: "Visual Eyez — Noida",
      date: "16/12/2026",
      time: "10:30 AM",
      reason: "Patient unavailable",
    },
  },
  {
    templateKey: "prescription.approved",
    category: "CLINICAL_RX",
    label: "Digital Prescription Ready",
    description:
      "Sent to the patient when a doctor finalizes and approves a digital prescription / OPD summary.",
    recipientType: "PATIENT",
    metaTemplateName: "prescription_approved",
    language: "en",
    headerText: "Digital Prescription Ready",
    bodyTemplate: [
      "Hello {{patientName}},",
      "",
      "Your digital prescription from *{{doctorName}}* at *{{branchName}}* is ready.",
      "{{documentSummaryLine}}",
      "{{pdfUrlLine}}",
      "",
      "Please follow the prescribed dosage carefully and reply here if you have any questions.",
    ].join("\n"),
    footerText: null,
    availableVariables: [
      "patientName",
      "doctorName",
      "branchName",
      "date",
      "documentSummary",
      "pdfUrl",
    ],
    sampleValues: {
      patientName: "Aarav Sharma",
      doctorName: "Dr. Rajeev Prasad",
      branchName: "Visual Eyez — Noida",
      date: "16/12/2026",
      documentSummary: "OPD Rx #RX-2026-0192 (2 medications)",
      pdfUrl: "https://portal.clinic.in/rx/RX-2026-0192.pdf",
    },
  },
  {
    templateKey: "invoice.issued",
    category: "BILLING",
    label: "Tax Invoice Issued",
    description:
      "Sent when a clinic tax invoice / bill is issued from Billing or OPD Checkout.",
    recipientType: "PATIENT",
    metaTemplateName: "invoice_issued",
    language: "en",
    headerText: "Invoice Issued",
    bodyTemplate: [
      "Hello {{patientName}},",
      "",
      "*Invoice Issued* — {{branchName}}",
      "• *Bill No:* {{invoiceNumber}}",
      "• *Amount:* ₹{{amount}}",
      "{{receiptUrlLine}}",
      "",
      "Thank you for choosing us.",
    ].join("\n"),
    footerText: null,
    availableVariables: ["patientName", "branchName", "invoiceNumber", "amount", "date", "receiptUrl"],
    sampleValues: {
      patientName: "Aarav Sharma",
      branchName: "Visual Eyez — Noida",
      invoiceNumber: "INV-2026-02514",
      amount: "1,500.00",
      date: "16/12/2026",
    },
  },
  {
    templateKey: "payment.received",
    category: "BILLING",
    label: "Payment Receipt / Settlement",
    description:
      "Sent when a full or partial payment is recorded against an invoice.",
    recipientType: "PATIENT",
    metaTemplateName: "payment_received",
    language: "en",
    headerText: "Payment Receipt",
    bodyTemplate: [
      "Hello {{patientName}},",
      "",
      "*Payment Received* — {{branchName}}",
      "• *Bill No:* {{invoiceNumber}}",
      "• *Amount Paid:* ₹{{amount}}",
      "{{receiptUrlLine}}",
      "",
      "Thank you for your payment.",
    ].join("\n"),
    footerText: null,
    availableVariables: ["patientName", "branchName", "invoiceNumber", "amount", "date", "receiptUrl"],
    sampleValues: {
      patientName: "Aarav Sharma",
      branchName: "Visual Eyez — Noida",
      invoiceNumber: "INV-2026-02514",
      amount: "1,500.00",
      date: "16/12/2026",
    },
  },
  {
    templateKey: "invoice.voided",
    category: "BILLING",
    label: "Invoice Voided / Cancelled",
    description:
      "Sent if an issued invoice is voided or reversed by the billing desk.",
    recipientType: "PATIENT",
    metaTemplateName: "invoice_voided",
    language: "en",
    headerText: "Invoice Update",
    bodyTemplate: [
      "Hello {{patientName}},",
      "",
      "*Invoice Voided* — {{branchName}}",
      "• *Reference:* {{invoiceNumber}}",
      "",
      "Please contact our billing desk if you have any questions.",
    ].join("\n"),
    footerText: null,
    availableVariables: ["patientName", "branchName", "invoiceNumber"],
    sampleValues: {
      patientName: "Aarav Sharma",
      branchName: "Visual Eyez — Noida",
      invoiceNumber: "INV-2026-02514",
    },
  },
  {
    templateKey: "appointment.reminder_48h",
    category: "REMINDER_FOLLOWUP",
    label: "48-Hour / 24-Hour Advance Reminder",
    description:
      "Automated reminder sent ahead of an upcoming scheduled consultation or follow-up session.",
    recipientType: "PATIENT",
    metaTemplateName: "appointment_reminder_48h",
    language: "en",
    headerText: "Upcoming Appointment Reminder",
    bodyTemplate: [
      "Hello {{patientName}},",
      "",
      "Friendly reminder for your *upcoming* appointment at *{{branchName}}*:",
      "• *Doctor:* {{doctorName}}",
      "• *Date:* {{date}}",
      "• *Time:* {{time}}",
      "{{branchAddressLine}}",
      "{{mapsLinkLine}}",
      "",
      "Please reply if you need to reschedule.",
    ].join("\n"),
    footerText: null,
    availableVariables: [
      "patientName",
      "doctorName",
      "branchName",
      "date",
      "time",
      "tokenNumber",
      "branchAddress",
      "mapsLink",
    ],
    sampleValues: {
      patientName: "Aarav Sharma",
      doctorName: "Dr. Rajeev Prasad",
      branchName: "Visual Eyez — Noida",
      date: "17/12/2026",
      time: "10:30 AM",
      tokenNumber: "#14",
      branchAddress: "Sector 18, Noida",
      mapsLink: "https://maps.google.com/?q=Visual+Eyez+Noida",
    },
  },
  {
    templateKey: "appointment.reminder_2h",
    category: "REMINDER_FOLLOWUP",
    label: "2-Hour Same-Day Reminder",
    description:
      "Automated reminder sent 2 hours before the patient's scheduled slot.",
    recipientType: "PATIENT",
    metaTemplateName: "appointment_reminder_2h",
    language: "en",
    headerText: "Appointment in 2 Hours",
    bodyTemplate: [
      "Hello {{patientName}},",
      "",
      "Friendly reminder for your appointment *in 2 hours* at *{{branchName}}*:",
      "• *Doctor:* {{doctorName}}",
      "• *Date:* {{date}}",
      "• *Time:* {{time}}",
      "{{branchAddressLine}}",
      "",
      "Please reply if you are running late.",
    ].join("\n"),
    footerText: null,
    availableVariables: [
      "patientName",
      "doctorName",
      "branchName",
      "date",
      "time",
      "tokenNumber",
      "branchAddress",
    ],
    sampleValues: {
      patientName: "Aarav Sharma",
      doctorName: "Dr. Rajeev Prasad",
      branchName: "Visual Eyez — Noida",
      date: "16/12/2026",
      time: "04:00 PM",
      tokenNumber: "#14",
      branchAddress: "Sector 18, Noida",
    },
  },
  {
    templateKey: "appointment.pre_visit_form_sent",
    category: "REMINDER_FOLLOWUP",
    label: "Pre-Visit Clinical Intake Link",
    description:
      "Sent ahead of the visit so patients can fill chief complaints, glasses history, or allergies online.",
    recipientType: "PATIENT",
    metaTemplateName: "pre_visit_form",
    language: "en",
    headerText: "Pre-Visit Form",
    bodyTemplate: [
      "Hello {{patientName}},",
      "",
      "To save waiting time at *{{branchName}}* before your visit with {{doctorName}} on *{{date}}* ({{time}}), please complete your pre-visit form:",
      "{{formLinkLine}}",
      "",
      "Thank you!",
    ].join("\n"),
    footerText: null,
    availableVariables: ["patientName", "doctorName", "branchName", "date", "time", "formLink"],
    sampleValues: {
      patientName: "Aarav Sharma",
      doctorName: "Dr. Rajeev Prasad",
      branchName: "Visual Eyez — Noida",
      date: "16/12/2026",
      time: "10:30 AM",
      formLink: "https://portal.clinic.in/pre-visit/demo",
    },
  },
  {
    templateKey: "appointment.post_visit_thank_you",
    category: "REMINDER_FOLLOWUP",
    label: "Post-Visit Thank You & Feedback",
    description:
      "Sent after consultation completion to thank the patient and invite care feedback.",
    recipientType: "PATIENT",
    metaTemplateName: "post_visit_thank_you",
    language: "en",
    headerText: "Thank You for Visiting",
    bodyTemplate: [
      "Hello {{patientName}},",
      "",
      "Thank you for visiting *{{branchName}}* for your consultation with {{doctorName}}.",
      "We wish you a speedy recovery. Reply here if you have any follow-up questions or feedback.",
    ].join("\n"),
    footerText: null,
    availableVariables: ["patientName", "doctorName", "branchName"],
    sampleValues: {
      patientName: "Aarav Sharma",
      doctorName: "Dr. Rajeev Prasad",
      branchName: "Visual Eyez — Noida",
    },
  },
  {
    templateKey: "appointment.no_show_reschedule_offer",
    category: "REMINDER_FOLLOWUP",
    label: "Missed Visit / No-Show Reschedule Offer",
    description:
      "Sent when a patient misses a scheduled appointment to offer quick rebooking.",
    recipientType: "PATIENT",
    metaTemplateName: "no_show_reschedule",
    language: "en",
    headerText: "Missed Appointment",
    bodyTemplate: [
      "Hello {{patientName}},",
      "",
      "We missed you for your appointment with {{doctorName}} on *{{date}}* ({{time}}) at *{{branchName}}*.",
      "Would you like us to reschedule your visit? Simply reply with your preferred day/time.",
    ].join("\n"),
    footerText: null,
    availableVariables: ["patientName", "doctorName", "branchName", "date", "time"],
    sampleValues: {
      patientName: "Aarav Sharma",
      doctorName: "Dr. Rajeev Prasad",
      branchName: "Visual Eyez — Noida",
      date: "16/12/2026",
      time: "10:30 AM",
    },
  },
  {
    templateKey: "waitlist.joined",
    category: "WAITLIST_ENQUIRY",
    label: "Priority Waitlist Confirmation",
    description:
      "Sent when a patient is added to the priority waitlist for an earlier slot.",
    recipientType: "PATIENT",
    metaTemplateName: "waitlist_joined",
    language: "en",
    headerText: "Added to Priority Waitlist",
    bodyTemplate: [
      "Hello {{patientName}},",
      "",
      "You have been added to our priority waitlist.",
      "• *Clinic:* {{branchName}}",
      "• *Doctor:* {{doctorName}}",
      "• *Preferred Date:* {{date}}",
      "",
      "We will message you immediately if an earlier slot opens up.",
    ].join("\n"),
    footerText: null,
    availableVariables: ["patientName", "branchName", "doctorName", "date"],
    sampleValues: {
      patientName: "Aarav Sharma",
      branchName: "Visual Eyez — Noida",
      doctorName: "Dr. Rajeev Prasad",
      date: "16/12/2026",
    },
  },
  {
    templateKey: "waitlist.slot_offered",
    category: "WAITLIST_ENQUIRY",
    label: "Waitlist Slot Available Offer",
    description:
      "Sent automatically when a cancelled slot opens up for a waitlisted patient.",
    recipientType: "PATIENT",
    metaTemplateName: "waitlist_slot_offered",
    language: "en",
    headerText: "Earlier Slot Available",
    bodyTemplate: [
      "Hello {{patientName}},",
      "",
      "An earlier appointment slot is now available for you!",
      "• *Clinic:* {{branchName}}",
      "• *Doctor:* {{doctorName}}",
      "• *Date:* {{date}}",
      "• *Slot:* {{time}}",
      "",
      "Reply here to confirm or request another slot.",
    ].join("\n"),
    footerText: null,
    availableVariables: ["patientName", "branchName", "doctorName", "date", "time"],
    sampleValues: {
      patientName: "Aarav Sharma",
      branchName: "Visual Eyez — Noida",
      doctorName: "Dr. Rajeev Prasad",
      date: "16/12/2026",
      time: "11:15 AM",
    },
  },
  {
    templateKey: "enquiry.booking_link_sent",
    category: "WAITLIST_ENQUIRY",
    label: "Enquiry Quick Booking Link",
    description:
      "Sent to new enquiries with a direct appointment booking link.",
    recipientType: "PATIENT",
    metaTemplateName: "enquiry_booking_link",
    language: "en",
    headerText: "Book Your Visit",
    bodyTemplate: [
      "Hello {{patientName}},",
      "",
      "Thank you for contacting *{{branchName}}*.",
      "Here is your quick appointment booking link:",
      "{{formLinkLine}}",
    ].join("\n"),
    footerText: null,
    availableVariables: ["patientName", "branchName", "formLink"],
    sampleValues: {
      patientName: "Aarav Sharma",
      branchName: "Visual Eyez — Noida",
      formLink: "https://portal.clinic.in/book",
    },
  },
  {
    templateKey: "enquiry.after_hours_auto_reply",
    category: "WAITLIST_ENQUIRY",
    label: "After-Hours Enquiry Auto-Reply",
    description:
      "Sent automatically when a patient messages outside configured clinic operating hours.",
    recipientType: "PATIENT",
    metaTemplateName: "after_hours_auto_reply",
    language: "en",
    headerText: "Clinic Hours Notice",
    bodyTemplate: [
      "Hello {{patientName}},",
      "",
      "Thank you for contacting *{{branchName}}*.",
      "Our clinic is currently closed, and our team will respond first thing in the morning.",
    ].join("\n"),
    footerText: null,
    availableVariables: ["patientName", "branchName"],
    sampleValues: {
      patientName: "Aarav Sharma",
      branchName: "Visual Eyez — Noida",
    },
  },
];

export const DEFAULT_NOTIFICATION_TRIGGERS: DefaultNotificationTriggerDef[] = [
  {
    eventType: "appointment.confirmed",
    category: "APPOINTMENT",
    label: "When Appointment is Booked / Confirmed",
    description:
      "Always sends instant WhatsApp confirmation with doctor, date, time, token, and clinic location to the patient.",
    defaultEnabled: true,
    isCore: true,
    recipientRole: "PATIENT",
    delayMinutes: 0,
    respectQuietHours: false,
    templateKey: "appointment.confirmed",
  },
  {
    eventType: "appointment.doctor_notified",
    category: "DOCTOR_ALERT",
    label: "When Appointment / Walk-In is Assigned to Doctor",
    description:
      "Alerts the consulting doctor on WhatsApp with patient name, slot time, token, and chief complaints.",
    defaultEnabled: true,
    isCore: true,
    recipientRole: "DOCTOR",
    delayMinutes: 0,
    respectQuietHours: false,
    templateKey: "appointment.doctor_notified",
  },
  {
    eventType: "appointment.doctor_rescheduled",
    category: "DOCTOR_ALERT",
    label: "When Appointment is Rescheduled (Doctor Alert)",
    description:
      "Alerts the consulting doctor on WhatsApp whenever an appointment date, time slot, or doctor is changed.",
    defaultEnabled: true,
    isCore: false,
    recipientRole: "DOCTOR",
    delayMinutes: 0,
    respectQuietHours: false,
    templateKey: "appointment.doctor_rescheduled",
  },
  {
    eventType: "appointment.doctor_cancelled",
    category: "DOCTOR_ALERT",
    label: "When Appointment is Cancelled (Doctor Alert)",
    description:
      "Alerts the consulting doctor on WhatsApp whenever a scheduled appointment is cancelled.",
    defaultEnabled: true,
    isCore: false,
    recipientRole: "DOCTOR",
    delayMinutes: 0,
    respectQuietHours: false,
    templateKey: "appointment.doctor_cancelled",
  },
  {
    eventType: "appointment.rescheduled",
    category: "APPOINTMENT",
    label: "When Appointment is Updated / Rescheduled",
    description:
      "Notifies the patient whenever their appointment date, time slot, or doctor is changed.",
    defaultEnabled: true,
    isCore: false,
    recipientRole: "PATIENT",
    delayMinutes: 0,
    respectQuietHours: false,
    templateKey: "appointment.rescheduled",
  },
  {
    eventType: "appointment.cancelled",
    category: "APPOINTMENT",
    label: "When Appointment is Cancelled",
    description:
      "Notifies the patient immediately when an appointment is cancelled with optional reason.",
    defaultEnabled: true,
    isCore: false,
    recipientRole: "PATIENT",
    delayMinutes: 0,
    respectQuietHours: false,
    templateKey: "appointment.cancelled",
  },
  {
    eventType: "appointment.patient_arrived",
    category: "APPOINTMENT",
    label: "When Patient Checks In at Reception",
    description:
      "Sends queue token confirmation to the patient and arrival alert to the doctor.",
    defaultEnabled: true,
    isCore: false,
    recipientRole: "BOTH",
    delayMinutes: 0,
    respectQuietHours: false,
    templateKey: "appointment.patient_arrived",
  },
  {
    eventType: "appointment.pending_approval",
    category: "APPOINTMENT",
    label: "When Appointment Awaits Doctor Approval",
    description:
      "Acknowledges booking requests that require practitioner approval before confirmation.",
    defaultEnabled: true,
    isCore: false,
    recipientRole: "PATIENT",
    delayMinutes: 0,
    respectQuietHours: false,
    templateKey: "appointment.pending_approval",
  },
  {
    eventType: "appointment.approval_rejected",
    category: "APPOINTMENT",
    label: "When Appointment Request is Declined",
    description:
      "Informs the patient if a requested slot is declined so they can pick an alternate time.",
    defaultEnabled: true,
    isCore: false,
    recipientRole: "PATIENT",
    delayMinutes: 0,
    respectQuietHours: false,
    templateKey: "appointment.approval_rejected",
  },
  {
    eventType: "appointment.reschedule_needed",
    category: "DOCTOR_ALERT",
    label: "When Doctor Blocks Slot (Affected Patients)",
    description:
      "Notifies impacted patients when a doctor blocks clinic hours or marks emergency unavailability.",
    defaultEnabled: true,
    isCore: false,
    recipientRole: "PATIENT",
    delayMinutes: 0,
    respectQuietHours: false,
    templateKey: "appointment.reschedule_needed",
  },
  {
    eventType: "prescription.approved",
    category: "CLINICAL_RX",
    label: "When Digital Prescription is Approved",
    description:
      "Sends the finalized digital Rx / OPD summary notification to the patient after doctor sign-off.",
    defaultEnabled: true,
    isCore: false,
    recipientRole: "PATIENT",
    delayMinutes: 0,
    respectQuietHours: false,
    templateKey: "prescription.approved",
  },
  {
    eventType: "invoice.issued",
    category: "BILLING",
    label: "When Tax Invoice / Bill is Issued",
    description:
      "Sends invoice reference and billed total to the patient upon invoice generation.",
    defaultEnabled: true,
    isCore: false,
    recipientRole: "PATIENT",
    delayMinutes: 0,
    respectQuietHours: false,
    templateKey: "invoice.issued",
  },
  {
    eventType: "payment.received",
    category: "BILLING",
    label: "When Payment is Recorded (Receipt)",
    description:
      "Sends an instant WhatsApp payment receipt whenever full or partial payment is collected.",
    defaultEnabled: true,
    isCore: false,
    recipientRole: "PATIENT",
    delayMinutes: 0,
    respectQuietHours: false,
    templateKey: "payment.received",
  },
  {
    eventType: "invoice.voided",
    category: "BILLING",
    label: "When Invoice is Voided",
    description:
      "Informs the patient if an issued invoice is voided or reversed by billing staff.",
    defaultEnabled: false,
    isCore: false,
    recipientRole: "PATIENT",
    delayMinutes: 0,
    respectQuietHours: false,
    templateKey: "invoice.voided",
  },
  {
    eventType: "appointment.reminder_48h",
    category: "REMINDER_FOLLOWUP",
    label: "Advance Appointment Reminder (24h–48h Before)",
    description:
      "Automated reminder before scheduled appointments to reduce no-shows.",
    defaultEnabled: true,
    isCore: false,
    recipientRole: "PATIENT",
    delayMinutes: 0,
    respectQuietHours: true,
    templateKey: "appointment.reminder_48h",
  },
  {
    eventType: "appointment.reminder_2h",
    category: "REMINDER_FOLLOWUP",
    label: "Same-Day Appointment Reminder (2h Before)",
    description:
      "Sends a 2-hour heads-up reminder with clinic directions and token number.",
    defaultEnabled: true,
    isCore: false,
    recipientRole: "PATIENT",
    delayMinutes: 0,
    respectQuietHours: true,
    templateKey: "appointment.reminder_2h",
  },
  {
    eventType: "appointment.pre_visit_form_sent",
    category: "REMINDER_FOLLOWUP",
    label: "Pre-Visit Clinical Intake Form",
    description:
      "Shares the digital pre-visit intake link so patients can submit history before arriving.",
    defaultEnabled: true,
    isCore: false,
    recipientRole: "PATIENT",
    delayMinutes: 0,
    respectQuietHours: true,
    templateKey: "appointment.pre_visit_form_sent",
  },
  {
    eventType: "appointment.post_visit_thank_you",
    category: "REMINDER_FOLLOWUP",
    label: "Post-Visit Thank You & Feedback",
    description:
      "Sends a warm follow-up thank you message after consultation completion.",
    defaultEnabled: true,
    isCore: false,
    recipientRole: "PATIENT",
    delayMinutes: 30,
    respectQuietHours: true,
    templateKey: "appointment.post_visit_thank_you",
  },
  {
    eventType: "appointment.no_show_reschedule_offer",
    category: "REMINDER_FOLLOWUP",
    label: "Missed Appointment / No-Show Follow-Up",
    description:
      "Automatically reaches out to no-show patients offering a convenient reschedule.",
    defaultEnabled: false,
    isCore: false,
    recipientRole: "PATIENT",
    delayMinutes: 60,
    respectQuietHours: true,
    templateKey: "appointment.no_show_reschedule_offer",
  },
  {
    eventType: "waitlist.joined",
    category: "WAITLIST_ENQUIRY",
    label: "When Patient Joins Priority Waitlist",
    description:
      "Confirms waitlist registration when preferred doctor slots are currently full.",
    defaultEnabled: true,
    isCore: false,
    recipientRole: "PATIENT",
    delayMinutes: 0,
    respectQuietHours: false,
    templateKey: "waitlist.joined",
  },
  {
    eventType: "waitlist.slot_offered",
    category: "WAITLIST_ENQUIRY",
    label: "When Cancelled Slot Opens for Waitlist",
    description:
      "Offers newly freed appointment slots to waitlisted patients automatically.",
    defaultEnabled: true,
    isCore: false,
    recipientRole: "PATIENT",
    delayMinutes: 0,
    respectQuietHours: true,
    templateKey: "waitlist.slot_offered",
  },
  {
    eventType: "enquiry.booking_link_sent",
    category: "WAITLIST_ENQUIRY",
    label: "When Quick Booking Link is Sent to Enquiry",
    description:
      "Sends a self-service booking link to new WhatsApp or phone enquiries.",
    defaultEnabled: true,
    isCore: false,
    recipientRole: "PATIENT",
    delayMinutes: 0,
    respectQuietHours: false,
    templateKey: "enquiry.booking_link_sent",
  },
  {
    eventType: "enquiry.after_hours_auto_reply",
    category: "WAITLIST_ENQUIRY",
    label: "After-Hours Enquiry Auto-Reply",
    description:
      "Automatically replies to messages received outside clinic operating hours.",
    defaultEnabled: true,
    isCore: false,
    recipientRole: "PATIENT",
    delayMinutes: 0,
    respectQuietHours: false,
    templateKey: "enquiry.after_hours_auto_reply",
  },
];

export function renderNotificationTemplate(
  templateText: string,
  variables: Record<string, string | undefined | null>
): string {
  const enriched: Record<string, string> = {};
  for (const [k, v] of Object.entries(variables)) {
    enriched[k] = typeof v === "string" ? v.trim() : "";
  }

  enriched.branchAddressLine = enriched.branchAddress
    ? `• *Location:* ${enriched.branchAddress}`
    : "";
  enriched.mapsLinkLine = enriched.mapsLink
    ? `• *Directions:* ${enriched.mapsLink}`
    : "";
  enriched.formLinkLine = enriched.formLink
    ? `• *Pre-Visit Form:* ${enriched.formLink}`
    : "";
  enriched.reasonLine = enriched.reason ? `• *Reason:* ${enriched.reason}` : "";
  enriched.chiefComplaintsLine = enriched.chiefComplaints
    ? `• *Chief Complaint:* ${enriched.chiefComplaints}`
    : "";
  enriched.documentSummaryLine = enriched.documentSummary
    ? `• *Summary:* ${enriched.documentSummary}`
    : "";
  enriched.pdfUrlLine = enriched.pdfUrl
    ? `• *Download:* ${enriched.pdfUrl}`
    : "";
  enriched.receiptUrlLine = enriched.receiptUrl
    ? `• *View Invoice:* ${enriched.receiptUrl}`
    : "";

  const replaced = templateText.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key) => {
    return enriched[key] ?? "";
  });

  // Collapse 3+ consecutive newlines caused by empty optional lines while keeping intentional paragraph breaks
  return replaced
    .split("\n")
    .filter((line, idx, arr) => {
      // Drop lines that were solely an optional placeholder that became empty
      if (line.trim() === "") {
        return idx > 0 && idx < arr.length - 1 && arr[idx - 1].trim() !== "";
      }
      return true;
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
