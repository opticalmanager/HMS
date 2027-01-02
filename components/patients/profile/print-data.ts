import type { MockPrintData } from "@/components/print/PrintoutEngine";
import {
  formatWorkupKey,
  formatWorkupValue,
  type PatientAppointmentRecord,
  type PatientInvoiceRecord,
  type PatientPrescriptionRecord,
  type PatientWorkupRecord,
} from "@/components/patients/PatientDocumentModal";
import { readSwrCache } from "@/lib/client-swr";
import { WORKUP_INTERNAL_KEYS } from "@/lib/opd-workup-format";
import { OPD_WORKUP_META } from "@/lib/validations/opd-workup";
import type { Appointment } from "@/types/hms";
import type { PatientRow } from "@/utils/patient-mapper";

/** What the prescription and case paper printouts show. */
export function buildClinicalPrintData(
  patient: PatientRow,
  targetWorkup?: PatientWorkupRecord,
  targetRx?: PatientPrescriptionRecord,
  targetAppt?: PatientAppointmentRecord
): Partial<MockPrintData> {
  const workupJson = (targetWorkup?.workupDataJson || {}) as Record<string, unknown>;
  const excludedWorkupKeys = new Set([
    ...WORKUP_INTERNAL_KEYS,
    "clinicalSummary",
    "therapies",
  ]);

  const clinicalFindings = Object.entries(workupJson)
    .filter(
      ([k, v]) =>
        !excludedWorkupKeys.has(k) &&
        v !== null &&
        v !== undefined &&
        String(v).trim() !== ""
    )
    .map(([k, v]) => ({
      label: formatWorkupKey(k),
      value: formatWorkupValue(v),
    }))
    .filter((f) => f.value && f.value !== "—");

  const rawTherapies = Array.isArray(workupJson.therapies)
    ? (workupJson.therapies as Array<{
        therapyName?: string;
        frequency?: string;
        duration?: string;
        instructions?: string;
      }>)
    : [];

  const therapies = rawTherapies
    .filter((t) => Boolean(t?.therapyName?.trim()))
    .map((t) => ({
      therapyName: String(t.therapyName),
      frequency: t.frequency || undefined,
      duration: t.duration || undefined,
      instructions: t.instructions || undefined,
    }));

  const diagFromWorkup = (targetWorkup?.diagnoses || [])
    .map((d) => (d.icdCode ? `[${d.icdCode}] ${d.description}` : d.description))
    .filter(Boolean)
    .join(", ");

  const rawSummary =
    targetWorkup?.historyOfPresentIllness?.trim() ||
    (typeof workupJson.clinicalSummary === "string" ? workupJson.clinicalSummary.trim() : "") ||
    targetWorkup?.physicalExamination?.trim() ||
    "";

  const bp =
    targetWorkup?.systolicBp && targetWorkup?.diastolicBp
      ? `${targetWorkup.systolicBp}/${targetWorkup.diastolicBp}`
      : targetWorkup?.systolicBp
      ? `${targetWorkup.systolicBp}`
      : undefined;

  const hasAnyVital = Boolean(
    bp ||
      targetWorkup?.pulseRate ||
      targetWorkup?.temperature ||
      targetWorkup?.respiratoryRate ||
      targetWorkup?.spo2 ||
      targetWorkup?.weightKg
  );

  const complaints =
    targetWorkup?.chiefComplaints && targetWorkup.chiefComplaints.length > 0
      ? targetWorkup.chiefComplaints
      : targetRx?.chiefComplaint
      ? [targetRx.chiefComplaint]
      : targetAppt?.chiefComplaints
      ? [targetAppt.chiefComplaints]
      : [];

  const adviceLines: string[] = [];
  if (targetWorkup?.advice?.trim()) {
    adviceLines.push(targetWorkup.advice.trim());
  }
  if (
    targetWorkup?.physicalExamination?.trim() &&
    targetWorkup.physicalExamination.trim() !== rawSummary
  ) {
    adviceLines.push(`Examination: ${targetWorkup.physicalExamination.trim()}`);
  }
  if (adviceLines.length === 0 && targetAppt?.treatmentPlan?.trim()) {
    adviceLines.push(targetAppt.treatmentPlan.trim());
  }

  const causeLabel = targetWorkup?.workupReason
    ? OPD_WORKUP_META[targetWorkup.workupReason]?.label || targetWorkup.workupReason
    : targetAppt?.department || undefined;

  const clinicBranding = readSwrCache<{ clinicName?: string }>(
    "clinic:branding",
    60 * 60 * 1000
  );

  return {
    patientName: patient.fullName,
    clinicName: clinicBranding?.clinicName || undefined,
    uhid: patient.uhid || "N/A",
    age: patient.age ?? "",
    gender: patient.gender || "",
    dob: patient.dateOfBirth || undefined,
    phone: patient.phoneE164 || patient.phone || "",
    address: patient.address || "",
    bloodGroup: patient.bloodGroup || undefined,
    allergies: (patient.allergies || []).filter(Boolean),
    doctorName:
      targetWorkup?.doctorName ||
      targetRx?.doctorName ||
      targetAppt?.doctorName ||
      "Consulting Doctor",
    date: targetWorkup?.consultationDate
      ? new Date(targetWorkup.consultationDate).toLocaleDateString("en-IN")
      : targetRx?.createdAt
      ? new Date(targetRx.createdAt).toLocaleDateString("en-IN")
      : targetAppt?.appointmentDate || new Date().toLocaleDateString("en-IN"),
    time: targetRx?.createdAt
      ? new Date(targetRx.createdAt).toLocaleTimeString("en-IN", { timeStyle: "short" })
      : targetAppt?.timeSlot || undefined,
    tokenNo: targetAppt?.tokenNumber ? `TKN-${targetAppt.tokenNumber}` : undefined,
    vitals: hasAnyVital
      ? {
          bp,
          pulse: targetWorkup?.pulseRate ? `${targetWorkup.pulseRate} bpm` : undefined,
          temp: targetWorkup?.temperature ? `${targetWorkup.temperature} °F` : undefined,
          respRate: targetWorkup?.respiratoryRate
            ? `${targetWorkup.respiratoryRate}/min`
            : undefined,
          spo2: targetWorkup?.spo2 ? `${targetWorkup.spo2}%` : undefined,
          weight: targetWorkup?.weightKg ? `${targetWorkup.weightKg} kg` : undefined,
        }
      : undefined,
    complaints,
    diagnosis: diagFromWorkup || targetRx?.diagnosis || targetAppt?.diagnosisSummary || "",
    workupSummary: rawSummary || undefined,
    clinicalFindings,
    causeLabel,
    investigations: (targetWorkup?.labInvestigations || []).filter(Boolean),
    therapies,
    medicines: (targetRx?.itemsJson || []).map((item) => ({
      name: item.brandName || item.genericName || "Medicine",
      dosage: item.dosage || "",
      frequency: item.frequency || "",
      duration: item.durationDays && item.durationDays > 0 ? `${item.durationDays} Days` : "",
      instructions: item.instructions || "",
    })),
    advice: adviceLines,
    followUp:
      targetWorkup?.followUpDate ||
      (targetRx?.followUpDate
        ? new Date(targetRx.followUpDate).toLocaleDateString("en-IN")
        : ""),
  };
}

/** What the bill printouts show. */
export function buildInvoicePrintData(
  patient: PatientRow,
  inv: PatientInvoiceRecord,
  doctorName: string | null | undefined
): Partial<MockPrintData> {
  return {
    patientName: patient.fullName,
    uhid: patient.uhid || "N/A",
    age: patient.age ?? "",
    gender: patient.gender || "",
    phone: patient.phoneE164 || patient.phone || "",
    doctorName: doctorName || "Consulting Doctor",
    billNo: inv.invoiceNumber,
    invoiceNo: inv.invoiceNumber,
    date: new Date(inv.createdAt).toLocaleDateString("en-IN"),
    time: new Date(inv.createdAt).toLocaleTimeString("en-IN", { timeStyle: "short" }),
    paidAmount: Number(inv.amountPaid ?? 0),
    balanceDue: Number(inv.balanceDue ?? 0),
    paymentStatus: inv.paymentStatus || inv.status,
    paymentMode: inv.paymentMode || undefined,
    invoiceNotes: inv.notes || undefined,
    billingItems: (inv.items || inv.itemsJson || []).map((item, idx) => {
      const qty = Number(item.quantity ?? item.qty ?? 1);
      const rate = Number(item.unitPrice ?? item.rate ?? 0);
      const discount = Number(item.discount ?? 0);
      // Counter bills store `gstRate`, `taxAmount` and `total`. Older bills use the other names.
      const gstRate = Number(item.gstRate ?? item.taxRate ?? item.taxRatePercent ?? 0);
      const taxable = Number(item.amount ?? Math.max(0, qty * rate - discount));
      const tax = Number(item.taxAmount ?? item.tax ?? 0);
      const amount = Number(item.total ?? item.totalPrice ?? taxable + tax);
      return {
        srNo: idx + 1,
        description: item.description || item.tariffName || item.name || "Service",
        hsn: "",
        qty,
        rate,
        discount,
        gstRate,
        taxable,
        tax,
        amount,
      };
    }),
  };
}

/** A visit in the shape that the appointment slip prints. */
export function toSlipAppointment(patient: PatientRow, apt: PatientAppointmentRecord): Appointment {
  return {
    id: apt.id,
    organizationId: "",
    patientId: patient.id,
    patientName: patient.fullName,
    patientUhid: patient.uhid || "N/A",
    patientPhone: patient.phoneE164 || patient.phone || "",
    doctorId: apt.doctorId,
    doctorName: apt.doctorName || "Consulting Doctor",
    department: apt.department,
    appointmentDate: apt.appointmentDate,
    timeSlot: apt.timeSlot,
    status: (apt.status as Appointment["status"]) || "scheduled",
    priority: (apt.priority as Appointment["priority"]) || "normal",
    tokenNumber: apt.tokenNumber || 1,
    consultationFee: Number(apt.consultationFee || 0),
    isPaid: Boolean(apt.isPaid),
    branchId: apt.branchId || "",
    branchName: apt.branchName || undefined,
    branchCode: apt.branchCode || undefined,
    notes: apt.chiefComplaints || undefined,
    createdAt: apt.appointmentDate,
    updatedAt: apt.appointmentDate,
  };
}
