"use client";

import * as React from "react";
import {
  Save,
  CheckCircle2,
  Printer,
  Receipt,
  Loader2,
  AlertCircle,
  Lock,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { OpdReasonSelector } from "@/components/opd/OpdReasonSelector";
import { OrthopticsBvForm } from "@/components/opd/workups/OrthopticsBvForm";
import { MyopiaCaseSheetForm } from "@/components/opd/workups/MyopiaCaseSheetForm";
import { RgpLensForm } from "@/components/opd/workups/RgpLensForm";
import { ScleralLensForm } from "@/components/opd/workups/ScleralLensForm";
import { SoftContactLensForm } from "@/components/opd/workups/SoftContactLensForm";
import { GeneralOpdForm } from "@/components/opd/workups/GeneralOpdForm";
import {
  OPD_WORKUP_REASONS,
  OPD_WORKUP_META,
  createEmptyWorkupData,
  type OpdWorkupReason,
  type AnyOpdWorkupData,
  type OrthopticsBvData,
  type MyopiaCaseSheetData,
  type RgpLensData,
  type ScleralLensData,
  type SoftContactLensData,
  type GeneralOpdData,
} from "@/lib/validations/opd-workup";
import type { Appointment, Patient } from "@/types/hms";

interface OpdConsultationWorkspaceProps {
  appointment: Appointment;
  patient: Patient | null;
  onOpenBillingModal: () => void;
  onOpenPrintModal: () => void;
  onAppointmentUpdated?: () => void;
}

function buildInitialMap(): Record<OpdWorkupReason, AnyOpdWorkupData> {
  return {
    ORTHOPTICS_BV: createEmptyWorkupData("ORTHOPTICS_BV"),
    MYOPIA_CASE_SHEET: createEmptyWorkupData("MYOPIA_CASE_SHEET"),
    RGP_LENS: createEmptyWorkupData("RGP_LENS"),
    SCLERAL_LENS: createEmptyWorkupData("SCLERAL_LENS"),
    SOFT_CONTACT_LENS: createEmptyWorkupData("SOFT_CONTACT_LENS"),
    GENERAL_OPD: createEmptyWorkupData("GENERAL_OPD"),
  };
}

export function OpdConsultationWorkspace({
  appointment,
  patient,
  onOpenBillingModal,
  onOpenPrintModal,
  onAppointmentUpdated,
}: OpdConsultationWorkspaceProps) {
  const [selectedReason, setSelectedReason] = React.useState<OpdWorkupReason>("GENERAL_OPD");
  const [savedReason, setSavedReason] = React.useState<OpdWorkupReason | null>(null);
  const [appointmentTypeName, setAppointmentTypeName] = React.useState<string | null>(null);
  const [consultationId, setConsultationId] = React.useState<string | null>(null);
  const [status, setStatus] = React.useState<"DRAFT" | "FINALIZED">("DRAFT");
  const [workupsByReason, setWorkupsByReason] =
    React.useState<Record<OpdWorkupReason, AnyOpdWorkupData>>(buildInitialMap);

  const [isLoading, setIsLoading] = React.useState(false);
  const [isSaving, setIsSaving] = React.useState(false);
  const [isFinalizing, setIsFinalizing] = React.useState(false);
  const [isDirty, setIsDirty] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const isUuid = React.useMemo(
    () =>
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        appointment.id
      ),
    [appointment.id]
  );

  // Load saved consultation & inferred OPD reason whenever active appointment changes
  React.useEffect(() => {
    let active = true;
    const fresh = buildInitialMap();
    setWorkupsByReason(fresh);
    setConsultationId(null);
    setSavedReason(null);
    setStatus("DRAFT");
    setIsDirty(false);
    setFeedback(null);
    setAppointmentTypeName(null);

    if (!isUuid) {
      return;
    }

    setIsLoading(true);
    fetch(`/api/crm/opd/consultations?appointmentId=${encodeURIComponent(appointment.id)}`)
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (data.success) {
          const reason: OpdWorkupReason = OPD_WORKUP_REASONS.includes(data.inferredReason)
            ? data.inferredReason
            : "GENERAL_OPD";
          setSelectedReason(reason);
          setAppointmentTypeName(data.appointmentTypeName || null);

          if (data.consultation) {
            const c = data.consultation;
            const cReason: OpdWorkupReason = OPD_WORKUP_REASONS.includes(c.workupReason)
              ? c.workupReason
              : reason;
            setConsultationId(c.id);
            setSavedReason(cReason);
            setStatus(c.status === "FINALIZED" ? "FINALIZED" : "DRAFT");
            if (c.workupDataJson && typeof c.workupDataJson === "object") {
              setWorkupsByReason((prev) => ({
                ...prev,
                [cReason]: {
                  ...createEmptyWorkupData(cReason),
                  ...c.workupDataJson,
                } as AnyOpdWorkupData,
              }));
            }
          }
        }
      })
      .catch((err) => {
        if (!active) return;
        console.error("Failed to load OPD consultation:", err);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [appointment.id, isUuid]);

  const updateCurrentWorkup = (nextData: AnyOpdWorkupData) => {
    setWorkupsByReason((prev) => ({
      ...prev,
      [selectedReason]: nextData,
    }));
    setIsDirty(true);
    setFeedback(null);
  };

  const handleSave = async (): Promise<string | null> => {
    if (!isUuid) {
      setFeedback({
        type: "error",
        message: "Please select a database-backed appointment to save.",
      });
      return null;
    }

    setIsSaving(true);
    setFeedback(null);
    try {
      const payload = {
        appointmentId: appointment.id,
        patientId: patient?.id || appointment.patientId,
        doctorId: appointment.doctorId || null,
        workupReason: selectedReason,
        workupData: workupsByReason[selectedReason],
      };

      const res = await fetch("/api/crm/opd/consultations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setFeedback({
          type: "error",
          message: data.error || "Failed to save OPD workup.",
        });
        return null;
      }

      setConsultationId(data.consultation.id);
      setSavedReason(selectedReason);
      setIsDirty(false);
      setFeedback({
        type: "success",
        message: `${OPD_WORKUP_META[selectedReason].shortLabel} saved to patient record.`,
      });
      return data.consultation.id as string;
    } catch {
      setFeedback({
        type: "error",
        message: "Network error while saving OPD workup.",
      });
      return null;
    } finally {
      setIsSaving(false);
    }
  };

  const handleFinalize = async () => {
    let targetId = consultationId;
    if (!targetId || isDirty) {
      targetId = await handleSave();
      if (!targetId) return;
    }

    setIsFinalizing(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/crm/opd/consultations/${targetId}/finalize`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setFeedback({
          type: "error",
          message: data.error || "Failed to finalize consultation.",
        });
        return;
      }

      setStatus("FINALIZED");
      setIsDirty(false);
      setFeedback({
        type: "success",
        message: "Consultation finalized and appointment marked completed.",
      });
      onAppointmentUpdated?.();
    } catch {
      setFeedback({
        type: "error",
        message: "Network error while finalizing consultation.",
      });
    } finally {
      setIsFinalizing(false);
    }
  };

  const isReadOnly = status === "FINALIZED";

  return (
    <div className="flex flex-col flex-1 min-h-0 gap-2 overflow-hidden">
      {/* 1. OPD Reason / Cause Selector (Only renders the selected form below) */}
      <OpdReasonSelector
        selectedReason={selectedReason}
        onSelectReason={(reason) => {
          setSelectedReason(reason);
          setFeedback(null);
        }}
        savedReason={savedReason}
        appointmentTypeName={appointmentTypeName}
      />

      {/* 2. Scrollable Single-Form Canvas */}
      <div className="flex-1 overflow-y-auto rounded-xl border border-slate-300/80 bg-slate-100/65 p-3 sm:p-4 min-h-0">
        {isLoading ? (
          <div className="h-48 flex items-center justify-center gap-2 text-xs text-slate-500 bg-white rounded-xl border border-slate-200">
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
            <span>Loading patient workup...</span>
          </div>
        ) : (
          <>
            {selectedReason === "ORTHOPTICS_BV" && (
              <OrthopticsBvForm
                data={workupsByReason.ORTHOPTICS_BV as OrthopticsBvData}
                onChange={updateCurrentWorkup}
                readOnly={isReadOnly}
              />
            )}
            {selectedReason === "MYOPIA_CASE_SHEET" && (
              <MyopiaCaseSheetForm
                data={workupsByReason.MYOPIA_CASE_SHEET as MyopiaCaseSheetData}
                onChange={updateCurrentWorkup}
                readOnly={isReadOnly}
              />
            )}
            {selectedReason === "RGP_LENS" && (
              <RgpLensForm
                data={workupsByReason.RGP_LENS as RgpLensData}
                onChange={updateCurrentWorkup}
                readOnly={isReadOnly}
              />
            )}
            {selectedReason === "SCLERAL_LENS" && (
              <ScleralLensForm
                data={workupsByReason.SCLERAL_LENS as ScleralLensData}
                onChange={updateCurrentWorkup}
                readOnly={isReadOnly}
              />
            )}
            {selectedReason === "SOFT_CONTACT_LENS" && (
              <SoftContactLensForm
                data={workupsByReason.SOFT_CONTACT_LENS as SoftContactLensData}
                onChange={updateCurrentWorkup}
                readOnly={isReadOnly}
              />
            )}
            {selectedReason === "GENERAL_OPD" && (
              <GeneralOpdForm
                data={workupsByReason.GENERAL_OPD as GeneralOpdData}
                onChange={updateCurrentWorkup}
                readOnly={isReadOnly}
              />
            )}
          </>
        )}
      </div>

      {/* 3. Clean Sticky Bottom Action Bar */}
      <div className="bg-white border border-slate-300/85 rounded-xl px-3.5 py-2 shadow-xs ring-1 ring-slate-900/[0.03] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {status === "FINALIZED" ? (
            <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] gap-1">
              <Lock className="h-3 w-3" />
              Finalized
            </Badge>
          ) : isDirty ? (
            <Badge className="bg-amber-50 text-amber-700 border border-amber-200 text-[11px]">
              Unsaved Changes
            </Badge>
          ) : consultationId ? (
            <Badge className="bg-blue-50 text-blue-700 border border-blue-200 text-[11px]">
              Draft Saved
            </Badge>
          ) : (
            <Badge className="bg-slate-100 text-slate-600 border border-slate-200 text-[11px] gap-1">
              <Sparkles className="h-3 w-3" />
              {OPD_WORKUP_META[selectedReason].shortLabel}
            </Badge>
          )}

          {feedback && (
            <span
              className={`text-xs font-medium flex items-center gap-1 truncate ${
                feedback.type === "error" ? "text-rose-600" : "text-emerald-700"
              }`}
            >
              {feedback.type === "error" ? (
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              )}
              {feedback.message}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenBillingModal}
            className="h-8 text-xs gap-1.5 border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Receipt className="h-3.5 w-3.5 text-rose-600" />
            Bill
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenPrintModal}
            className="h-8 text-xs gap-1.5 border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5 text-blue-600" />
            Print
          </Button>
          {!isReadOnly && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleSave}
                disabled={isSaving || isFinalizing}
                className="h-8 text-xs gap-1.5 border-blue-200 text-blue-700 hover:bg-blue-50 cursor-pointer"
              >
                {isSaving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                Save Draft
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleFinalize}
                disabled={isSaving || isFinalizing}
                className="h-8 text-xs gap-1.5 bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
              >
                {isFinalizing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                Finalize &amp; Complete
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
