import { renderNotificationTemplate } from "@/lib/whatsapp/default-notification-catalog";

export interface CustomTemplateOverride {
  metaTemplateName?: string | null;
  headerText?: string | null;
  bodyTemplate?: string | null;
  footerText?: string | null;
  isActive?: boolean;
}

export interface FormattedNotificationFields {
  recipientName: string;
  templateName: string;
  templateVariables: Record<string, string>;
  messageText: string;
  whatsappText: string;
  message: string;
}

function asText(value: unknown, fallback = ""): string {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || fallback;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return fallback;
}

function formatDateDDMMYYYY(rawDate: unknown): string {
  const s = asText(rawDate);
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!match) return s || "Scheduled Date";
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function formatDoctorDisplayName(rawName: unknown): string {
  const name = asText(rawName, "Doctor");
  if (/^dr\.?\s/i.test(name)) return name;
  return `Dr. ${name}`;
}

function formatTokenDisplay(rawToken: unknown): string {
  const tok = asText(rawToken);
  if (!tok) return "Assigned at Desk";
  return tok.startsWith("#") ? tok : `#${tok}`;
}

function humanizeEventType(eventType: string): string {
  return eventType
    .split(".")
    .map((seg) =>
      seg
        .split("_")
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(" ")
    )
    .join(" — ");
}

function buildLines(lines: Array<string | null | undefined | false>): string {
  return lines.filter((line): line is string => Boolean(line && line.trim().length > 0)).join("\n");
}

/**
 * Builds role-aware, clinical-grade WhatsApp/notification messages and template metadata
 * for every CRM outbox eventType so downstream dispatchers (Hermes/Meta WABA) never fall back
 * to raw event names like `appointment.doctor_notified`.
 */
export function buildNotificationTemplatePayload(
  eventType: string,
  payload: Record<string, unknown>,
  customTemplate?: CustomTemplateOverride | null
): Record<string, unknown> {
  const recipientRole = asText(payload.recipientRole).toUpperCase();
  const isDoctorRecipient = recipientRole === "DOCTOR" || eventType === "appointment.doctor_notified";

  const branchName = asText(payload.branchName) || "Clinic";
  const branchAddress = asText(payload.branchAddress);
  const mapsLink = asText(payload.mapsLink);
  const formLink = asText(payload.formLink);

  const rawPatientName = asText(payload.patientFullName || payload.patientName, "Valued Patient");
  const doctorName = formatDoctorDisplayName(payload.doctorName);
  const dateLabel = formatDateDDMMYYYY(payload.appointmentDate || payload.newDate || payload.date);
  const timeLabel = asText(payload.timeRange || payload.timeSlot, "Scheduled Slot");
  const tokenLabel = formatTokenDisplay(payload.tokenNumber);
  const department = asText(payload.medicalReason || payload.appointmentTypeName || payload.department, "Consultation");
  const chiefComplaints = asText(payload.chiefComplaints);
  const isWalkIn = Boolean(payload.isWalkIn);

  const patientName = rawPatientName;
  const recipientName = isDoctorRecipient
    ? doctorName
    : asText(payload.recipientName) || patientName;

  let templateName = eventType.replace(/\./g, "_");
  let templateVariables: Record<string, string> = {
    recipientName,
    clinicName: branchName,
    patientName,
    doctorName,
    appointmentDate: dateLabel,
    timeSlot: timeLabel,
    ...(isDoctorRecipient ? { tokenNumber: tokenLabel } : {}),
    department,
  };
  let messageText = "";

  switch (eventType) {
    case "appointment.doctor_notified": {
      templateName = "doctor_appointment_scheduled";
      messageText = buildLines([
        isWalkIn ? "*New Walk-In Patient Assigned*" : "*New Appointment Scheduled*",
        `• *Patient:* ${patientName}`,
        `• *Date:* ${dateLabel}`,
        `• *Time:* ${timeLabel}`,
        `• *Token:* ${tokenLabel}`,
        `• *Service:* ${department}`,
        chiefComplaints && `• *Chief Complaint:* ${chiefComplaints}`,
      ]);
      break;
    }

    case "appointment.confirmed": {
      templateName = "appointment_confirmed";
      messageText = buildLines([
        `Hello ${patientName},`,
        "",
        `Your appointment at *${branchName}* is *Confirmed*.`,
        `• *Doctor:* ${doctorName}`,
        `• *Date:* ${dateLabel}`,
        `• *Time:* ${timeLabel}`,
        `• *Department:* ${department}`,
        branchAddress && `• *Location:* ${branchAddress}`,
        mapsLink && `• *Directions:* ${mapsLink}`,
        formLink && `• *Pre-Visit Form:* ${formLink}`,
        "",
        "Please arrive 10 minutes before your slot. Reply here if you need any assistance.",
      ]);
      break;
    }

    case "appointment.pending_approval": {
      templateName = "appointment_pending_approval";
      messageText = buildLines([
        `Hello ${patientName},`,
        "",
        `We have received your appointment request at *${branchName}* and it is awaiting doctor approval.`,
        `• *Doctor:* ${doctorName}`,
        `• *Requested Date:* ${dateLabel}`,
        `• *Requested Slot:* ${timeLabel}`,
        `• *Service:* ${department}`,
        "",
        "We will confirm your slot via WhatsApp as soon as the doctor reviews it.",
      ]);
      break;
    }

    case "appointment.approval_rejected": {
      templateName = "appointment_approval_rejected";
      const reason = asText(payload.reason);
      messageText = buildLines([
        `Hello ${patientName},`,
        "",
        `Your appointment request with ${doctorName} on *${dateLabel}* (${timeLabel}) at *${branchName}* could not be approved.`,
        reason && `• *Reason:* ${reason}`,
        "",
        "Please reply here or call our reception desk to choose an alternate slot.",
      ]);
      break;
    }

    case "appointment.patient_arrived": {
      templateName = isDoctorRecipient ? "doctor_patient_arrived" : "patient_checked_in";
      messageText = isDoctorRecipient
        ? buildLines([
            `Hello ${doctorName},`,
            "",
            `*Patient Checked In at ${branchName}*`,
            `• *Patient:* ${patientName}`,
            `• *Token:* ${tokenLabel}`,
            `• *Slot:* ${timeLabel} (${dateLabel})`,
            `• *Service:* ${department}`,
          ])
        : buildLines([
            `Hello ${patientName},`,
            "",
            `You are checked in at *${branchName}* for your consultation with ${doctorName}.`,
            `• *Slot:* ${timeLabel}`,
            "",
            "Our team will call you into the cabin shortly.",
          ]);
      break;
    }

    case "appointment.rescheduled": {
      templateName = "appointment_rescheduled";
      messageText = buildLines([
        `Hello ${patientName},`,
        "",
        `Your appointment at *${branchName}* has been *Rescheduled*.`,
        `• *Doctor:* ${doctorName}`,
        `• *New Date:* ${dateLabel}`,
        `• *New Time:* ${timeLabel}`,
        branchAddress && `• *Location:* ${branchAddress}`,
        "",
        "Reply here if you need any further changes.",
      ]);
      break;
    }

    case "appointment.reschedule_needed":
    case "appointment.reschedule_approval_requested":
    case "appointment.reschedule_rejected": {
      const heading =
        eventType === "appointment.reschedule_rejected"
          ? "Your reschedule request could not be accommodated."
          : "Your appointment slot requires rescheduling.";
      messageText = buildLines([
        `Hello ${patientName},`,
        "",
        `${heading}`,
        `• *Doctor:* ${doctorName}`,
        `• *Date:* ${dateLabel}`,
        `• *Time:* ${timeLabel}`,
        `• *Clinic:* ${branchName}`,
        "",
        "Please reply here so our desk can assist you with the best available slot.",
      ]);
      break;
    }

    case "appointment.cancelled":
    case "appointment.late_cancellation": {
      templateName = "appointment_cancelled";
      const reason = asText(payload.reason);
      messageText = buildLines([
        `Hello ${patientName},`,
        "",
        `Your appointment with ${doctorName} on *${dateLabel}* (${timeLabel}) at *${branchName}* has been *Cancelled*.`,
        reason && `• *Reason:* ${reason}`,
        "",
        "Reply here anytime if you would like to book a new appointment.",
      ]);
      break;
    }

    case "appointment.reminder_48h":
    case "appointment.reminder_2h": {
      const windowLabel = eventType === "appointment.reminder_2h" ? "in 2 hours" : "upcoming";
      templateName = eventType === "appointment.reminder_2h" ? "appointment_reminder_2h" : "appointment_reminder_48h";
      messageText = buildLines([
        `Hello ${patientName},`,
        "",
        `Friendly reminder for your *${windowLabel}* appointment at *${branchName}*:`,
        `• *Doctor:* ${doctorName}`,
        `• *Date:* ${dateLabel}`,
        `• *Time:* ${timeLabel}`,
        branchAddress && `• *Location:* ${branchAddress}`,
        mapsLink && `• *Directions:* ${mapsLink}`,
        "",
        "Please reply if you need to reschedule.",
      ]);
      break;
    }

    case "appointment.pre_visit_form_sent": {
      templateName = "pre_visit_form";
      messageText = buildLines([
        `Hello ${patientName},`,
        "",
        `To save waiting time at *${branchName}* before your visit with ${doctorName} on *${dateLabel}* (${timeLabel}), please complete your pre-visit form:`,
        formLink && `• *Form Link:* ${formLink}`,
        "",
        "Thank you!",
      ]);
      break;
    }

    case "appointment.consent_form_sent": {
      const formTitle = asText(payload.formShortTitle || payload.formTitle, "Informed Consent Form");
      templateName = "consent_form_link";
      messageText = buildLines([
        `Hello ${patientName},`,
        "",
        `Please review and digitally sign your *${formTitle}* for *${branchName}* using this secure link (no login required):`,
        formLink && `${formLink}`,
        "",
        "Thank you!",
      ]);
      break;
    }

    case "appointment.post_visit_thank_you":
    case "appointment.feedback_survey": {
      templateName = "post_visit_thank_you";
      messageText = buildLines([
        `Hello ${patientName},`,
        "",
        `Thank you for visiting *${branchName}* for your consultation with ${doctorName}.`,
        formLink && `Please share your feedback here: ${formLink}`,
        !formLink && "We wish you a speedy recovery. Reply here if you have any follow-up questions or feedback.",
      ]);
      break;
    }

    case "appointment.no_show_reschedule_offer": {
      templateName = "no_show_reschedule";
      messageText = buildLines([
        `Hello ${patientName},`,
        "",
        `We missed you for your appointment with ${doctorName} on *${dateLabel}* (${timeLabel}) at *${branchName}*.`,
        "Would you like us to reschedule your visit? Simply reply with your preferred day/time.",
      ]);
      break;
    }

    case "invoice.issued":
    case "payment.received":
    case "invoice.voided": {
      const invoiceNumber = asText(payload.invoiceNumber, "Invoice");
      const receiptNumber = asText(payload.receiptNumber);
      const receiptUrl = asText(payload.receiptUrl || payload.invoiceUrl);
      const amount = asText(payload.amountPaid ?? payload.grandTotal ?? payload.amount);
      const statusText =
        eventType === "payment.received"
          ? "Payment Received"
          : eventType === "invoice.voided"
          ? "Invoice Voided"
          : "Invoice Issued";
      templateName = eventType.replace(/\./g, "_");
      templateVariables = {
        ...templateVariables,
        invoiceNumber,
        receiptNumber,
        receiptUrl,
        amount,
      };
      messageText = buildLines([
        `Hello ${patientName},`,
        "",
        `*${statusText}* — ${branchName}`,
        `• *Bill No:* ${invoiceNumber}`,
        receiptNumber && `• *Receipt No:* ${receiptNumber}`,
        amount && `• *Amount:* ₹${amount}`,
        receiptUrl && `• *View Invoice:* ${receiptUrl}`,
        "",
        "Thank you for choosing us.",
      ]);
      break;
    }

    case "prescription.approved": {
      templateName = "prescription_approved";
      messageText = buildLines([
        `Hello ${patientName},`,
        "",
        `Your digital prescription from *${doctorName}* at *${branchName}* is ready.`,
        "Please follow the prescribed dosage carefully and reply here if you have any questions.",
      ]);
      break;
    }

    case "waitlist.joined":
    case "waitlist.slot_offered":
    case "waitlist.offer_expired": {
      const title =
        eventType === "waitlist.slot_offered"
          ? "An earlier appointment slot is now available for you!"
          : eventType === "waitlist.offer_expired"
          ? "Your waitlisted slot offer has expired."
          : "You have been added to our priority waitlist.";
      messageText = buildLines([
        `Hello ${patientName},`,
        "",
        `${title}`,
        `• *Clinic:* ${branchName}`,
        doctorName !== "Dr. Doctor" && `• *Doctor:* ${doctorName}`,
        dateLabel !== "Scheduled Date" && `• *Date:* ${dateLabel}`,
        timeLabel !== "Scheduled Slot" && `• *Slot:* ${timeLabel}`,
        "",
        "Reply here to confirm or request another slot.",
      ]);
      break;
    }

    case "enquiry.after_hours_auto_reply":
    case "enquiry.booking_link_sent": {
      messageText = buildLines([
        `Hello ${patientName},`,
        "",
        `Thank you for contacting *${branchName}*.`,
        eventType === "enquiry.after_hours_auto_reply"
          ? "Our clinic is currently closed, and our team will respond first thing in the morning."
          : "Here is your quick appointment booking link:",
        formLink && `• ${formLink}`,
      ]);
      break;
    }

    case "visit_calendar.published":
    case "visit_calendar.visit_cancelled":
    case "branch.closure_alert":
    case "branch.emergency_closure": {
      const title = humanizeEventType(eventType);
      messageText = buildLines([
        `Hello ${recipientName},`,
        "",
        `*${title}* — ${branchName}`,
        dateLabel !== "Scheduled Date" && `• *Date:* ${dateLabel}`,
        "",
        "Please reply here if you need assistance.",
      ]);
      break;
    }

    default: {
      const title = humanizeEventType(eventType);
      messageText = buildLines([
        `Hello ${recipientName},`,
        "",
        `*${title}* — ${branchName}`,
        dateLabel !== "Scheduled Date" && `• *Date:* ${dateLabel}`,
        timeLabel !== "Scheduled Slot" && `• *Time:* ${timeLabel}`,
        "",
        "Reply here if you have any questions.",
      ]);
      break;
    }
  }

  const existingMessageText = asText(payload.messageText || payload.whatsappText);
  let customRenderedBody = "";
  if (
    !existingMessageText &&
    customTemplate &&
    customTemplate.isActive !== false &&
    typeof customTemplate.bodyTemplate === "string" &&
    customTemplate.bodyTemplate.trim().length > 0
  ) {
    const vars: Record<string, string> = {
      recipientName,
      clinicName: branchName,
      branchName,
      branchAddress,
      patientName,
      doctorName,
      appointmentDate: dateLabel,
      date: dateLabel,
      timeSlot: timeLabel,
      time: timeLabel,
      tokenNumber: isDoctorRecipient ? tokenLabel : "",
      department,
      chiefComplaints,
      reason: asText(payload.reason),
      formLink,
      mapsLink,
      invoiceNumber: asText(payload.invoiceNumber),
      amount: asText(payload.amountPaid ?? payload.grandTotal ?? payload.amount),
      documentSummary: asText(payload.documentSummary),
      pdfUrl: asText(payload.pdfUrl),
      receiptUrl: asText(payload.receiptUrl || payload.invoiceUrl),
    };
    const renderedBody = renderNotificationTemplate(customTemplate.bodyTemplate, vars);
    const renderedHeader = customTemplate.headerText
      ? renderNotificationTemplate(customTemplate.headerText, vars)
      : "";
    const renderedFooter = customTemplate.footerText
      ? renderNotificationTemplate(customTemplate.footerText, vars)
      : "";
    customRenderedBody = [
      renderedHeader ? `*${renderedHeader}*` : "",
      renderedBody,
      renderedFooter ? `_${renderedFooter}_` : "",
    ]
      .filter((s) => s.trim().length > 0)
      .join("\n\n");
  }

  const finalMessageText = existingMessageText || customRenderedBody || messageText;
  const resolvedTemplateName =
    asText(payload.templateName) ||
    (customTemplate?.isActive !== false ? asText(customTemplate?.metaTemplateName) : "") ||
    templateName;

  const eventTitle =
    eventType === "appointment.doctor_notified"
      ? isWalkIn
        ? "New Walk-In Patient Assigned"
        : "New Appointment Scheduled"
      : humanizeEventType(eventType);

  const sanitizedPayload: Record<string, unknown> = isDoctorRecipient
    ? payload
    : Object.fromEntries(Object.entries(payload).filter(([key]) => key !== "tokenNumber"));

  return {
    ...sanitizedPayload,
    // Hermes greets using payload.patientName first; for doctor-targeted events, set it to doctorName
    // while preserving the actual patient's name in patientFullName & message body.
    ...(isDoctorRecipient
      ? {
          patientName: doctorName,
          patientFullName: rawPatientName,
        }
      : {}),
    recipientName: asText(payload.recipientName) || recipientName,
    eventTitle,
    summary: asText(payload.summary) || eventTitle,
    templateName: resolvedTemplateName,
    templateVariables:
      payload.templateVariables && typeof payload.templateVariables === "object"
        ? payload.templateVariables
        : templateVariables,
    messageText: finalMessageText,
    whatsappText: finalMessageText,
    message: asText(payload.message) || finalMessageText,
  };
}
