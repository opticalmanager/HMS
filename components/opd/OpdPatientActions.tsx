"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  FileText,
  MoreVertical,
  Printer,
  Sparkles,
  Upload,
  User,
} from "lucide-react";
import { ConsentStatusChip } from "@/components/forms/ConsentStatusChip";
import { ComprehensivePatientReportModal } from "@/components/opd/ComprehensivePatientReportModal";
import { PatientAllergyModal } from "@/components/opd/PatientAllergyModal";
import { UploadAttachmentModal } from "@/components/opd/UploadAttachmentModal";
import { UniversalPrintModal } from "@/components/print/UniversalPrintModal";
import type { PrintTemplateType } from "@/db/schema/print-settings";
import { useClinicLetterhead } from "@/hooks/useClinicLetterhead";
import type { OpdPatientRecords } from "@/hooks/useOpdPatientRecords";
import type { PatientAllergies } from "@/hooks/usePatientAllergies";
import { isRealAllergy } from "@/lib/allergies";
import { buildOpdPrintData } from "@/lib/opd-print-data";
import type { AnyOpdWorkupData, OpdWorkupReason } from "@/lib/validations/opd-workup";
import type { Appointment, Patient } from "@/types/hms";

export interface OpdPatientActionsHandle {
  /** Without a form, the one on the screen is printed. */
  print: (template: PrintTemplateType, reason?: OpdWorkupReason) => void;
  /** EVA opens the allergy pop-up on its form, so that the dictated details can go in. */
  addAllergy: () => void;
  openReport: () => void;
  openUpload: () => void;
}

interface OpdPatientActionsProps {
  appointment: Appointment;
  patient: Patient | null;
  records: OpdPatientRecords;
  allergyRecord: PatientAllergies;
  activeWorkupReason: OpdWorkupReason;
  /** The forms as they are on the screen. */
  workups: Record<OpdWorkupReason, AnyOpdWorkupData> | null;
  onPrintOpenChange?: (open: boolean) => void;
  showEvaLink?: boolean;
  ref?: React.Ref<OpdPatientActionsHandle>;
}

/** Consent, allergies, report, printouts and uploads of the open patient, with their pop-ups. */
export function OpdPatientActions({
  appointment,
  patient,
  records,
  allergyRecord,
  activeWorkupReason,
  workups,
  onPrintOpenChange,
  showEvaLink = false,
  ref,
}: OpdPatientActionsProps) {
  const letterhead = useClinicLetterhead({
    id: appointment.branchId,
    code: appointment.branchCode,
  });
  const allergies = React.useMemo(
    () => (allergyRecord.allergies ?? []).filter(isRealAllergy),
    [allergyRecord.allergies]
  );
  const [allergyModalOpen, setAllergyModalOpen] = React.useState(false);
  const [allergyDictations, setAllergyDictations] = React.useState(0);
  const [reportModalOpen, setReportModalOpen] = React.useState(false);
  const [uploadModalOpen, setUploadModalOpen] = React.useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = React.useState(false);
  const [print, setPrint] = React.useState<{
    open: boolean;
    template: PrintTemplateType;
    reason?: OpdWorkupReason;
  }>({ open: false, template: "opd_treatment" });

  const changePrint = (next: typeof print) => {
    setPrint(next);
    onPrintOpenChange?.(next.open);
  };
  const openPrint = (template: PrintTemplateType, reason?: OpdWorkupReason) =>
    changePrint({ open: true, template, reason });

  React.useImperativeHandle(ref, () => ({
    print: openPrint,
    addAllergy: () => {
      setAllergyDictations((n) => n + 1);
      setAllergyModalOpen(true);
    },
    openReport: () => setReportModalOpen(true),
    openUpload: () => setUploadModalOpen(true),
  }));

  return (
    <>
      <div className="flex items-center gap-1 shrink-0">
      <ConsentStatusChip
        patientId={appointment.patientId}
        patientName={appointment.patientName || "Patient"}
        patientPhone={appointment.patientPhone}
        appointmentId={appointment.id}
        branchId={appointment.branchId}
        appointmentTypeCode={
          appointment.appointmentTypeName || appointment.department
        }
      />
      <button
        type="button"
        onClick={() => setAllergyModalOpen(true)}
        className={`relative h-7 w-7 rounded-md border transition-colors cursor-pointer flex items-center justify-center ${
          allergies.length > 0
            ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
        }`}
        title={`Allergy${allergies.length > 0 ? ` (${allergies.length})` : ""}`}
        aria-label={`Allergy${allergies.length > 0 ? ` (${allergies.length})` : ""}`}
      >
        <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
        {allergies.length > 0 && (
          <span className="absolute -top-1 -right-1 min-w-3.5 h-3.5 px-0.5 rounded-full bg-amber-500 text-white text-[9px] font-bold font-mono flex items-center justify-center leading-none">
            {allergies.length}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={() => setReportModalOpen(true)}
        className="h-7 w-7 rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer flex items-center justify-center"
        title="Case Report"
        aria-label="Case Report"
      >
        <FileText className="h-3.5 w-3.5 text-slate-500" />
      </button>

      <Link
        href={`/patients/${appointment.patientId}`}
        className="h-7 w-7 rounded-md border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors cursor-pointer flex items-center justify-center"
        title="Patient Profile"
        aria-label="Patient Profile"
      >
        <User className="h-3.5 w-3.5 text-blue-600" />
      </Link>

      {showEvaLink && (
        <Link
          href={`/dashboard/copilot?patientId=${appointment.patientId}&appointmentId=${appointment.id}&doctorId=${appointment.doctorId}`}
          className="h-7 w-7 rounded-md border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition-colors cursor-pointer flex items-center justify-center"
          title="Open in EVA"
          aria-label="Open in EVA"
        >
          <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
        </Link>
      )}

      <div className="relative">
        <button
          type="button"
          onClick={() => setMoreMenuOpen((v) => !v)}
          className="h-7 w-7 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer flex items-center justify-center"
          title="More clinical & print options"
          aria-label="More clinical and print options"
        >
          <MoreVertical className="h-3.5 w-3.5" />
        </button>

        {moreMenuOpen && (
          <div
            className="absolute right-0 mt-1 w-52 bg-white rounded-lg shadow-xl border border-slate-200 py-1 z-50 text-slate-800 text-xs"
            onClick={() => setMoreMenuOpen(false)}
          >
            <button
              type="button"
              onClick={() => {
                openPrint("opd_treatment");
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5 text-blue-600" />
              <span>Print Treatment Rx</span>
            </button>
            <button
              type="button"
              onClick={() => {
                openPrint("opd_case_paper");
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5 text-slate-600" />
              <span>Print OPD Case Paper</span>
            </button>
            <button
              type="button"
              onClick={() => {
                openPrint("opd_consent_form");
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5 text-slate-600" />
              <span>Print Consent Form</span>
            </button>
            <button
              type="button"
              onClick={() => setUploadModalOpen(true)}
              className="w-full text-left px-3 py-1.5 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5 text-blue-600" />
              <span>Upload Document / Scan</span>
            </button>
          </div>
        )}
      </div>
      </div>

      <PatientAllergyModal
        key={allergyDictations}
        startAdding={allergyDictations > 0}
        open={allergyModalOpen}
        onOpenChange={setAllergyModalOpen}
        patientId={appointment.patientId}
        patientName={appointment.patientName || "Patient"}
        record={allergyRecord}
      />

      <ComprehensivePatientReportModal
        open={reportModalOpen}
        onOpenChange={setReportModalOpen}
        patient={patient}
        appointment={appointment}
        diagnoses={records.diagnoses}
        prescriptions={records.rxItems}
        allergies={allergies}
        letterhead={letterhead}
      />

      <UploadAttachmentModal
        open={uploadModalOpen}
        onOpenChange={setUploadModalOpen}
        appointmentId={appointment.id}
        patientId={appointment.patientId}
        patientName={appointment.patientName || "Patient"}
      />

      <UniversalPrintModal
        open={print.open}
        onOpenChange={(open) => changePrint({ ...print, open })}
        templateType={print.template}
        title={`OPD Document - ${appointment.patientName}`}
        data={buildOpdPrintData({
          appointment,
          patient,
          records,
          allergies,
          workups,
          reason: print.reason || activeWorkupReason,
        })}
        availableTemplates={[
          { id: "opd_treatment", label: "OPD Treatment (Rx)" },
          { id: "opd_case_paper", label: "OPD Case Paper" },
          { id: "opd_billing", label: "OPD Bill (A4)" },
          { id: "thermal_print", label: "80mm Thermal Bill" },
          { id: "opd_consent_form", label: "Consent Form" },
          { id: "lab_order", label: "Lab / Order" },
        ]}
          />
    </>
  );
}
