import type { PrintableWorkupForm } from "@/components/print/PrintoutEngine";
import type { OpdPatientRecords } from "@/hooks/useOpdPatientRecords";
import { readSwrCache } from "@/lib/client-swr";
import {
  buildClinicalFindingsForWorkup,
  buildStructuredWorkupSections,
} from "@/lib/opd-workup-format";
import {
  OPD_WORKUP_META,
  OPD_WORKUP_REASONS,
  type AnyOpdWorkupData,
  type CaseSheetData,
  type GeneralOpdData,
  type OpdWorkupReason,
  type RefractionData,
} from "@/lib/validations/opd-workup";
import { testKey } from "@/lib/opd/test-orders";
import { plannedItems } from "@/lib/opd/therapy-plan";
import type { Appointment, Patient } from "@/types/hms";

/** Everything the OPD printouts show for one visit: forms, prescription, bill and vitals. */
export function buildOpdPrintData({
  appointment,
  patient,
  records,
  allergies,
  workups,
  reason,
}: {
  appointment: Appointment;
  patient: Patient | null;
  records: OpdPatientRecords;
  allergies: string[];
  /** The forms as they are on the screen. Null when only the saved ones are known. */
  workups: Record<OpdWorkupReason, AnyOpdWorkupData> | null;
  reason: OpdWorkupReason;
}) {
  // A draft bill is not a bill yet, so it is never printed.
  const latestDbInv = records.invoices.find((inv) => inv.status !== "DRAFT") as
    | {
        invoiceNumber?: string;
        itemsJson?: Array<Record<string, unknown>>;
        amountPaid?: string | number;
        balanceDue?: string | number;
        paymentStatus?: string;
        status?: string;
      }
    | undefined;
  const dbBillingItems = Array.isArray(latestDbInv?.itemsJson)
    ? latestDbInv.itemsJson.map((item, idx) => {
        const qty = Number(item.quantity ?? item.qty ?? 1);
        const rate = Number(item.unitPrice ?? item.rate ?? 0);
        const discount = Number(item.discount ?? 0);
        const tax = Number(item.tax ?? 0);
        return {
          srNo: idx + 1,
          description: String(item.description || item.tariffName || item.name || "Service"),
          hsn: "",
          qty,
          rate,
          discount,
          tax,
          amount: Number(item.totalPrice ?? item.amount ?? qty * rate - discount + tax),
        };
      })
    : undefined;

  const apptConsults = records.consultations.filter(
    (c) => c.appointmentId === appointment.id
  );
  const targetReason = reason;
  const activeConsult =
    (targetReason
      ? apptConsults.find((c) => c.workupReason === targetReason)
      : undefined) ||
    apptConsults[0] ||
    records.consultations[0];

  const ORDERED_PRINT_REASONS: OpdWorkupReason[] = [
    "GENERAL_OPD",
    "CASE_SHEET",
    "REFRACTION",
    ...OPD_WORKUP_REASONS.filter(
      (r) => r !== "GENERAL_OPD" && r !== "CASE_SHEET" && r !== "REFRACTION"
    ),
  ];

  const workupForms: PrintableWorkupForm[] = [];
  const allFormAllergies: string[] = [];
  let liveHistorySheet: CaseSheetData | undefined;
  let liveGeneralOpd: GeneralOpdData | undefined;

  for (const reason of ORDERED_PRINT_REASONS) {
    const consultForReason = apptConsults.find(
      (c) => c.workupReason === reason
    );
    const liveJson = workups
      ? (workups[reason] as unknown as Record<string, unknown>)
      : undefined;
    const rawJson = (liveJson ||
      consultForReason?.workupDataJson ||
      {}) as Record<string, unknown>;

    if (reason === "CASE_SHEET") {
      liveHistorySheet = rawJson as unknown as CaseSheetData;
    } else if (reason === "GENERAL_OPD") {
      liveGeneralOpd = rawJson as unknown as GeneralOpdData;
    }

    const { isFilled, findings } = buildClinicalFindingsForWorkup(rawJson);
    const sections = buildStructuredWorkupSections(reason, rawJson);

    // The plan of the General OPD form has its own section, so it is not listed a second time.
    const formTherapies = Array.isArray(rawJson.therapies)
      ? (rawJson.therapies as Array<{
          therapyName?: string;
          frequency?: string;
          duration?: string;
          instructions?: string;
        }>)
          .filter((t) => Boolean(t?.therapyName?.trim()))
          .map((t) => ({
            therapyName: String(t.therapyName),
            frequency: t.frequency || undefined,
            duration: t.duration || undefined,
            instructions: t.instructions || undefined,
          }))
      : [];

    const formComplaints: string[] = [];
    if (reason === "GENERAL_OPD") {
      const g = rawJson as unknown as GeneralOpdData;
      if (g?.chiefComplaint?.trim()) {
        formComplaints.push(
          [
            g.chiefComplaint.trim(),
            g.durationValue?.trim()
              ? `(${g.durationValue.trim()} ${g.durationUnit || "days"})`
              : "",
          ]
            .filter(Boolean)
            .join(" ")
        );
      }
    } else if (reason === "CASE_SHEET") {
      const cs = rawJson as unknown as CaseSheetData;
      if (cs?.allergies?.trim() && !/no known/i.test(cs.allergies)) {
        allFormAllergies.push(cs.allergies.trim());
      }
      for (const c of cs?.chiefComplaints || []) {
        if (c.complaint?.trim()) {
          formComplaints.push(
            [
              c.complaint.trim(),
              c.eye ? `(${c.eye})` : "",
              c.durationValue ? `${c.durationValue} ${c.durationUnit || "Days"}` : "",
            ]
              .filter(Boolean)
              .join(" ")
          );
        }
      }
    } else if (typeof rawJson.chiefComplaints === "string" && rawJson.chiefComplaints.trim()) {
      formComplaints.push(rawJson.chiefComplaints.trim());
    }
    if (formComplaints.length === 0 && consultForReason?.chiefComplaints?.length) {
      formComplaints.push(...consultForReason.chiefComplaints.filter(Boolean));
    }

    const formDiagFromConsult = (consultForReason?.diagnoses || [])
      .map((d) => (d.icdCode ? `[${d.icdCode}] ${d.description}` : d.description))
      .filter(Boolean)
      .join(", ");
    const formDiag =
      (reason === "GENERAL_OPD"
        ? (rawJson as unknown as GeneralOpdData)?.diagnosisSummary?.trim()
        : reason === "REFRACTION"
        ? (rawJson as unknown as RefractionData)?.refractionDiagnosis?.trim()
        : "") || formDiagFromConsult;

    const formAdvice: string[] = [];
    if (reason === "GENERAL_OPD") {
      const g = rawJson as unknown as GeneralOpdData;
      if (g?.advice?.trim()) formAdvice.push(g.advice.trim());
    } else if (typeof rawJson.adviceToPatient === "string" && rawJson.adviceToPatient.trim()) {
      formAdvice.push(rawJson.adviceToPatient.trim());
    } else if (typeof rawJson.advice === "string" && rawJson.advice.trim()) {
      formAdvice.push(rawJson.advice.trim());
    }
    if (formAdvice.length === 0 && consultForReason?.advice?.trim()) {
      formAdvice.push(consultForReason.advice.trim());
    }

    const formInvestigations =
      reason === "GENERAL_OPD"
        ? ((rawJson as unknown as GeneralOpdData)?.investigations || [])
            .filter((row) => row.checked && row.name?.trim())
            .map((row) => row.name.trim())
        : (consultForReason?.labInvestigations || []).filter(Boolean);

    const formFollowUp =
      (reason === "GENERAL_OPD"
        ? (rawJson as unknown as GeneralOpdData)?.followUpDate?.trim()
        : "") ||
      consultForReason?.followUpDate ||
      "";

    const formSummary =
      (reason === "CASE_SHEET"
        ? (rawJson as unknown as CaseSheetData)?.historyPresentIllness?.trim()
        : "") ||
      (typeof rawJson.clinicalSummary === "string"
        ? rawJson.clinicalSummary.trim()
        : "") ||
      (reason === "GENERAL_OPD"
        ? (rawJson as unknown as GeneralOpdData)?.ocularExamination?.trim()
        : "") ||
      consultForReason?.historyOfPresentIllness?.trim() ||
      consultForReason?.physicalExamination?.trim() ||
      "";

    const hasAnyConsultRecord = Boolean(
      isFilled ||
        sections.length > 0 ||
        findings.length > 0 ||
        formSummary ||
        formTherapies.length > 0 ||
        formComplaints.length > 0 ||
        formDiag ||
        formAdvice.length > 0 ||
        formInvestigations.length > 0
    );

    if (hasAnyConsultRecord) {
      workupForms.push({
        reason,
        title: OPD_WORKUP_META[reason]?.label || reason,
        shortLabel: OPD_WORKUP_META[reason]?.shortLabel || reason,
        summary: formSummary || undefined,
        findings,
        sections,
        complaints: formComplaints,
        diagnosis: formDiag || undefined,
        advice: formAdvice,
        investigations: formInvestigations,
        therapies: formTherapies,
        followUp: formFollowUp || undefined,
      });
    }
  }

  const resolvedReason =
    targetReason || activeConsult?.workupReason || "GENERAL_OPD";
  const clinicalFindings = workupForms.flatMap((wf) => wf.findings);
  const onPrescription = new Set(records.rxTherapies.map((item) => testKey(item.therapyName)));
  // The prescription has the latest details of a therapy, so its line replaces the form's.
  const planned = plannedItems(liveGeneralOpd).map(
    ({ therapyName, frequency, duration, instructions }) => ({
      therapyName,
      frequency: frequency || undefined,
      duration: duration || undefined,
      instructions: instructions || undefined,
    })
  );
  const therapies = [
    ...[...workupForms.flatMap((wf) => wf.therapies || []), ...planned].filter(
      (item) => !onPrescription.has(testKey(item.therapyName))
    ),
    ...records.rxTherapies,
  ];

  const vitalConsult =
    apptConsults.find(
      (c) =>
        c.systolicBp ||
        c.diastolicBp ||
        c.pulseRate ||
        c.temperature ||
        c.respiratoryRate ||
        c.spo2 ||
        c.weightKg ||
        c.heightCm
    ) || activeConsult;

  const bpFromLive =
    liveHistorySheet?.bpSystolic || liveHistorySheet?.bpDiastolic
      ? `${liveHistorySheet.bpSystolic || "—"}/${liveHistorySheet.bpDiastolic || "—"}`
      : undefined;
  const bp =
    vitalConsult?.systolicBp && vitalConsult?.diastolicBp
      ? `${vitalConsult.systolicBp}/${vitalConsult.diastolicBp}`
      : vitalConsult?.systolicBp
      ? `${vitalConsult.systolicBp}`
      : bpFromLive;
  const weightVal = vitalConsult?.weightKg
    ? `${vitalConsult.weightKg} kg`
    : liveHistorySheet?.weightKgs
    ? `${liveHistorySheet.weightKgs} kg`
    : undefined;
  const heightVal = vitalConsult?.heightCm
    ? `${vitalConsult.heightCm} cm`
    : liveHistorySheet?.heightCms
    ? `${liveHistorySheet.heightCms} cm`
    : undefined;
  const hasAnyVital = Boolean(
    bp ||
      vitalConsult?.pulseRate ||
      vitalConsult?.temperature ||
      vitalConsult?.respiratoryRate ||
      vitalConsult?.spo2 ||
      weightVal ||
      heightVal
  );

  const formComplaintsAll = Array.from(
    new Set(workupForms.flatMap((wf) => wf.complaints || []).filter(Boolean))
  );
  const complaints =
    formComplaintsAll.length > 0
      ? formComplaintsAll
      : appointment.chiefComplaints
      ? [appointment.chiefComplaints]
      : [];

  const formDiagnosesAll = Array.from(
    new Set(workupForms.map((wf) => wf.diagnosis?.trim()).filter(Boolean))
  );
  const diagnosisStr =
    formDiagnosesAll.length > 0
      ? formDiagnosesAll.join(" | ")
      : records.diagnoses.map((d) => d.description).join(", ");

  const summaryText =
    workupForms.find((wf) => wf.summary)?.summary ||
    activeConsult?.historyOfPresentIllness?.trim() ||
    activeConsult?.physicalExamination?.trim() ||
    appointment.notes ||
    "";

  const adviceLines = Array.from(
    new Set(workupForms.flatMap((wf) => wf.advice || []).filter(Boolean))
  );
  const investigationsList = Array.from(
    new Set([
      // The prescription line of a test also has its eye and timing, so it replaces the plain name.
      ...workupForms
        .flatMap((wf) => wf.investigations || [])
        .filter(
          (name) =>
            name &&
            !records.rxTests.some((line) => {
              const [test, onRx] = [name.toLowerCase(), (line || "").toLowerCase()];
              return onRx.startsWith(`${test} (`) || onRx.startsWith(`${test}:`);
            })
        ),
      ...records.rxTests.filter(Boolean),
    ])
  );
  const followUpStr =
    workupForms.find((wf) => wf.followUp)?.followUp ||
    liveGeneralOpd?.followUpDate ||
    activeConsult?.followUpDate ||
    "";

  const allergyList = Array.from(
    new Set([
      ...allergies,
      ...allFormAllergies,
    ])
  );

  const clinicBranding = readSwrCache<{ clinicName?: string }>(
    "clinic:branding",
    60 * 60 * 1000
  );

  return {
    patientName: patient?.fullName || appointment.patientName,
    clinicName: clinicBranding?.clinicName || undefined,
    uhid: patient?.uhid || appointment.patientUhid || appointment.patientId,
    age: patient?.age && patient.age > 0 ? patient.age : "",
    gender: patient?.gender && patient.gender !== "other" ? patient.gender : "",
    phone: patient?.phone || appointment.patientPhone || "",
    address: patient?.address || "",
    bloodGroup: patient?.bloodGroup || undefined,
    allergies: allergyList,
    doctorName: activeConsult?.doctorName || appointment.doctorName,
    date: activeConsult?.consultationDate
      ? new Date(activeConsult.consultationDate).toLocaleDateString("en-IN")
      : appointment.appointmentDate,
    time: appointment.timeSlot,
    tokenNo: appointment.tokenNumber
      ? `TKN-${appointment.tokenNumber}`
      : undefined,
    vitals: hasAnyVital
      ? {
          bp,
          pulse: vitalConsult?.pulseRate ? `${vitalConsult.pulseRate} bpm` : undefined,
          temp: vitalConsult?.temperature ? `${vitalConsult.temperature} °F` : undefined,
          respRate: vitalConsult?.respiratoryRate
            ? `${vitalConsult.respiratoryRate}/min`
            : undefined,
          spo2: vitalConsult?.spo2 ? `${vitalConsult.spo2}%` : undefined,
          weight: weightVal,
          height: heightVal,
        }
      : undefined,
    complaints,
    workupSummary: summaryText || undefined,
    clinicalFindings,
    workupForms,
    therapies,
    advice: adviceLines,
    investigations: investigationsList,
    followUp: followUpStr,
    causeLabel:
      OPD_WORKUP_META[resolvedReason]?.label ||
      appointment.department ||
      undefined,
    diagnosis: diagnosisStr,
    medicines: records.rxItems.map((m) => ({
      name: m.medicineName,
      dosage: m.dosage || "",
      frequency: m.frequency || "",
      duration: m.durationDays && m.durationDays > 0 ? `${m.durationDays} Days` : "",
      instructions: m.instructions || "",
    })),
    billNo: latestDbInv?.invoiceNumber,
    invoiceNo: latestDbInv?.invoiceNumber,
    paidAmount: latestDbInv?.amountPaid !== undefined ? Number(latestDbInv.amountPaid) : undefined,
    balanceDue: latestDbInv?.balanceDue !== undefined ? Number(latestDbInv.balanceDue) : undefined,
    paymentStatus: latestDbInv?.paymentStatus || latestDbInv?.status,
    billingItems: dbBillingItems,
  };
}
