"use client";

import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Printer,
  CheckCircle2,
  ReceiptText,
  FileText,
  Send,
  Loader2,
  Calendar,
  Clock,
  MapPin,
  Phone,
  Stethoscope,
  User,
  AlertCircle,
} from "lucide-react";
import type { Appointment } from "@/types/hms";
import { useClinicLetterhead } from "@/hooks/useClinicLetterhead";
import { PrintPortal } from "@/components/print/PrintPortal";
import { formatCurrencyINR } from "@/utils/formatting";
import { formatSessionLabel, formatSlot12h } from "@/utils/appointment-time";
import { toast } from "sonner";

export type TokenPageFormat = "thermal58" | "thermal" | "a5" | "a4";

const TOKEN_FORMAT_STORAGE_KEY = "clinix_token_print_format";
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PAGE_FORMAT_OPTIONS: Array<{
  id: TokenPageFormat;
  label: string;
  dimensions: string;
}> = [
  { id: "thermal58", label: "58mm Roll", dimensions: "58mm" },
  { id: "thermal", label: "Thermal Roll", dimensions: "80mm" },
  { id: "a5", label: "A5", dimensions: "148 × 210 mm" },
  { id: "a4", label: "A4", dimensions: "210 × 297 mm" },
];

const PRINT_PAGE_CSS: Record<TokenPageFormat, string> = {
  thermal58: "@media print { @page { size: 58mm auto; margin: 1.5mm; } }",
  thermal: "@media print { @page { size: 80mm auto; margin: 2mm; } }",
  a5: "@media print { @page { size: A5 portrait; margin: 8mm; } }",
  a4: "@media print { @page { size: A4 portrait; margin: 10mm; } }",
};

function formatSlipDate(rawDate: string, includeWeekday = false): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(rawDate.trim());
  if (!match) return rawDate;
  const local = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(local.getTime())) return rawDate;
  return local.toLocaleDateString("en-IN", {
    ...(includeWeekday ? { weekday: "short" } : {}),
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatBookingChannelLabel(channel?: string, source?: string, isTele?: boolean): string {
  if (isTele) return "Teleconsultation";
  const upper = (channel || "").toUpperCase();
  if (upper === "WALK_IN" || source === "walk_in") return "Walk-In Desk";
  if (upper === "WHATSAPP") return "WhatsApp Booking";
  if (upper === "WEBSITE") return "Online Portal";
  return "In-Clinic Visit";
}

interface TokenSlipPrintModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appointment: Appointment | null;
}

export function TokenSlipPrintModal({
  open,
  onOpenChange,
  appointment,
}: TokenSlipPrintModalProps) {
  const [pageFormat, setPageFormat] = React.useState<TokenPageFormat>(() => {
    if (typeof window === "undefined") return "thermal";
    try {
      const saved = window.localStorage.getItem(TOKEN_FORMAT_STORAGE_KEY);
      if (saved === "thermal58" || saved === "thermal" || saved === "a5" || saved === "a4") {
        return saved;
      }
    } catch {
      // Ignore storage access errors
    }
    return "thermal";
  });

  const [phoneOverride, setPhoneOverride] = React.useState<{
    key: string;
    value: string;
  } | null>(null);
  const [sendingWhatsapp, setSendingWhatsapp] = React.useState(false);
  const [whatsappResultState, setWhatsappResultState] = React.useState<{
    key: string;
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const slipKey = `${appointment?.id || ""}:${open ? "open" : "closed"}`;
  const whatsappPhone =
    phoneOverride?.key === slipKey ? phoneOverride.value : appointment?.patientPhone || "";
  const whatsappResult =
    whatsappResultState?.key === slipKey ? whatsappResultState : null;

  const letterhead = useClinicLetterhead({
    id: appointment?.branchId,
    code: appointment?.branchCode,
  });

  const handleFormatChange = (format: TokenPageFormat) => {
    setPageFormat(format);
    try {
      window.localStorage.setItem(TOKEN_FORMAT_STORAGE_KEY, format);
    } catch {
      // Ignore storage access errors
    }
  };

  if (!appointment) return null;

  const handlePrint = () => {
    window.print();
  };

  const handleSendWhatsapp = async () => {
    const cleanDigits = whatsappPhone.replace(/\D/g, "");
    if (cleanDigits.length < 10) {
      const msg = "Enter a valid 10-digit WhatsApp number.";
      setWhatsappResultState({ key: slipKey, type: "err", text: msg });
      toast.error(msg);
      return;
    }

    if (!appointment.patientId || !UUID_REGEX.test(appointment.patientId)) {
      const msg = "Patient record ID is missing; cannot dispatch WhatsApp slip.";
      setWhatsappResultState({ key: slipKey, type: "err", text: msg });
      toast.error(msg);
      return;
    }

    setSendingWhatsapp(true);
    setWhatsappResultState(null);
    try {
      const res = await fetch("/api/crm/whatsapp/outbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send_patient_document",
          patientId: appointment.patientId,
          recipientPhone: whatsappPhone.trim(),
          documentType: "appointment",
          documentId: UUID_REGEX.test(appointment.id) ? appointment.id : null,
          branchId: UUID_REGEX.test(appointment.branchId) ? appointment.branchId : null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to send confirmation slip via WhatsApp.");
      }
      const okMsg = `Confirmation slip sent via WhatsApp to ${whatsappPhone.trim()}`;
      setWhatsappResultState({ key: slipKey, type: "ok", text: okMsg });
      toast.success(okMsg);
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : "Failed to send confirmation slip via WhatsApp.";
      setWhatsappResultState({ key: slipKey, type: "err", text: errMsg });
      toast.error(errMsg);
    } finally {
      setSendingWhatsapp(false);
    }
  };

  const {
    name: clinicName,
    phone: clinicPhone,
    email: clinicEmail,
    address: clinicAddress,
    logoUrl: clinicLogoUrl,
  } = letterhead;

  const branchDisplayName = appointment.branchName || "";
  const branchDisplayCode = appointment.branchCode || "";
  const therapyStationNumber = (
    appointment as Appointment & { therapyStationNumber?: number | null }
  ).therapyStationNumber;
  const formattedSlot = formatSlot12h(appointment.timeSlot);
  const formattedCompactDate = formatSlipDate(appointment.appointmentDate, false);
  const formattedLongDate = formatSlipDate(appointment.appointmentDate, true);
  const sessionLabel = formatSessionLabel(appointment);
  const visitTypeLabel =
    appointment.appointmentTypeName || appointment.department || "OPD Consultation";
  const generatedTimestamp = new Date().toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const isWalkInSlip =
    (appointment.bookingChannel || "").toUpperCase() === "WALK_IN" ||
    appointment.source === "walk_in";
  const isTeleconsult = appointment.visitType === "TELECOMMUNICATION";
  const isTherapySlip = Boolean(therapyStationNumber);
  const visitModeLabel = formatBookingChannelLabel(
    appointment.bookingChannel,
    appointment.source,
    isTeleconsult
  );

  const slipHeading = isTherapySlip
    ? "Therapy Session Confirmed"
    : isWalkInSlip
    ? "Walk-In Visit Confirmed"
    : isTeleconsult
    ? "Teleconsultation Confirmed"
    : "Appointment Confirmed";

  const slipBadge = isTherapySlip
    ? "Therapy Confirmation"
    : isWalkInSlip
    ? "Walk-In Confirmation"
    : "Appointment Confirmation";

  const clinicalSummary = [appointment.chiefComplaints, appointment.notes]
    .map((s) => (s || "").trim())
    .filter(Boolean)
    .join(" — ");

  const dialogWidthClass =
    pageFormat === "thermal58" || pageFormat === "thermal"
      ? "max-w-xl"
      : pageFormat === "a5"
      ? "max-w-2xl"
      : "max-w-4xl";

  const renderSlipDocument = (isPrintCopy: boolean) => {
    if (pageFormat === "thermal" || pageFormat === "thermal58") {
      const isNarrow = pageFormat === "thermal58";
      return (
        <div
          data-printout-paper
          className={`mx-auto ${
            isNarrow ? "w-[55mm] text-[10.5px]" : "w-[76mm] text-xs"
          } max-w-full bg-white text-slate-900 font-sans ${
            isPrintCopy
              ? "p-1 border-none shadow-none"
              : "border border-slate-300 rounded-xl p-3.5 shadow-sm"
          }`}
        >
          {/* Clinic Letterhead */}
          <div className="text-center border-b border-dashed border-slate-400 pb-2.5 space-y-0.5">
            {clinicLogoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={clinicLogoUrl}
                alt={clinicName}
                className="h-8 w-auto mx-auto mb-1 object-contain"
              />
            )}
            <div className="font-extrabold text-[13px] uppercase tracking-tight text-slate-950 leading-tight">
              {clinicName}
            </div>
            {branchDisplayName && (
              <div
                className={`text-[10.5px] font-semibold ${
                  isPrintCopy ? "text-slate-900" : "text-blue-700"
                }`}
              >
                {branchDisplayName}
                {branchDisplayCode ? ` (${branchDisplayCode})` : ""}
              </div>
            )}
            {clinicAddress && (
              <div className="text-[9.5px] text-slate-600 leading-snug">{clinicAddress}</div>
            )}
            {clinicPhone && <div className="text-[9.5px] text-slate-600">Tel: {clinicPhone}</div>}
          </div>

          {/* Appointment Schedule Confirmation Hero */}
          <div
            className={`my-2.5 py-2.5 px-2.5 rounded-lg border text-center ${
              isPrintCopy
                ? "border-slate-900 bg-white"
                : "border-emerald-200 bg-emerald-50/70"
            }`}
          >
            <div
              className={`text-[9.5px] font-bold uppercase tracking-widest ${
                isPrintCopy ? "text-slate-800" : "text-emerald-700"
              }`}
            >
              {slipHeading}
            </div>
            <div className="text-lg font-black font-mono text-slate-950 tracking-tight mt-0.5 leading-tight">
              {formattedSlot}
            </div>
            <div className="text-[11px] font-bold text-slate-800 mt-0.5">
              {formattedCompactDate}
            </div>
            {(therapyStationNumber || appointment.priority !== "normal") && (
              <div className="mt-1 flex items-center justify-center gap-1.5 flex-wrap">
                {therapyStationNumber && (
                  <span className="inline-block rounded border border-slate-400 px-1.5 py-0.5 text-[9.5px] font-bold text-slate-900">
                    Station S{therapyStationNumber}
                  </span>
                )}
                {appointment.priority !== "normal" && (
                  <span className="inline-block rounded border border-slate-400 px-1.5 py-0.5 text-[9.5px] font-bold uppercase text-slate-900">
                    {appointment.priority}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Patient Block */}
          <div className="space-y-1 border-b border-dashed border-slate-400 pb-2">
            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
              Patient Details
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 shrink-0">Name:</span>
              <span className="font-bold text-right text-slate-950">
                {appointment.patientName}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 shrink-0">MRD:</span>
              <span className="font-mono font-semibold text-right">
                {appointment.patientUhid || "—"}
              </span>
            </div>
            {appointment.patientPhone && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 shrink-0">Mobile:</span>
                <span className="font-mono text-right">{appointment.patientPhone}</span>
              </div>
            )}
          </div>

          {/* Consultation Block */}
          <div className="space-y-1 border-b border-dashed border-slate-400 py-2">
            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
              Consultation Summary
            </div>
            {appointment.doctorName && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 shrink-0">Doctor:</span>
                <span className="font-semibold text-right text-slate-950">
                  {appointment.doctorName}
                </span>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 shrink-0">Service:</span>
              <span className="text-right font-medium">{visitTypeLabel}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 shrink-0">Visit Mode:</span>
              <span className="text-right">{visitModeLabel}</span>
            </div>
            {sessionLabel && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 shrink-0">Session:</span>
                <span className="font-semibold text-right">{sessionLabel}</span>
              </div>
            )}
            <div className="flex justify-between gap-2 pt-0.5">
              <span className="text-slate-500 shrink-0">Consultation Fee:</span>
              <span className="font-bold text-right text-slate-950">
                {appointment.consultationFee > 0
                  ? formatCurrencyINR(appointment.consultationFee)
                  : "Package / Nil"}
              </span>
            </div>
          </div>

          {clinicalSummary && (
            <div className="border-b border-dashed border-slate-400 py-1.5 text-[10px] text-slate-700">
              <span className="font-semibold text-slate-800">Notes: </span>
              <span>{clinicalSummary}</span>
            </div>
          )}

          {/* Footer */}
          <div className="pt-2 text-center text-[9.5px] text-slate-600 space-y-0.5">
            <div className="font-medium text-slate-700">
              Please arrive 10 minutes before your scheduled slot.
            </div>
            <div className="font-mono text-slate-500">Printed: {generatedTimestamp}</div>
          </div>
        </div>
      );
    }

    const isA5 = pageFormat === "a5";

    return (
      <div
        data-printout-paper
        style={!isPrintCopy && pageFormat === "a4" ? { zoom: 0.84 } : undefined}
        className={`mx-auto bg-white text-slate-900 flex flex-col justify-between font-sans ${
          isPrintCopy
            ? "w-full border-none shadow-none p-0 min-h-0"
            : "border border-slate-300 rounded-xl shadow-md"
        } ${
          isA5
            ? isPrintCopy
              ? "text-xs"
              : "w-[148mm] min-h-[194mm] p-6 text-xs"
            : isPrintCopy
            ? "text-sm"
            : "w-[210mm] min-h-[277mm] p-9 text-sm"
        }`}
      >
        <div>
          {/* Clinical Letterhead Header */}
          <div className="flex items-start justify-between gap-4 border-b-2 border-slate-800 pb-4">
            <div className="flex items-start gap-3.5">
              {clinicLogoUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={clinicLogoUrl}
                  alt={clinicName}
                  className={`${isA5 ? "h-11" : "h-14"} w-auto object-contain shrink-0`}
                />
              )}
              <div className="space-y-0.5">
                <div
                  className={`font-extrabold uppercase tracking-tight text-slate-950 ${
                    isA5 ? "text-base" : "text-xl"
                  }`}
                >
                  {clinicName}
                </div>
                {branchDisplayName && (
                  <div
                    className={`font-semibold text-xs ${
                      isPrintCopy ? "text-slate-900" : "text-blue-700"
                    }`}
                  >
                    {branchDisplayName}
                    {branchDisplayCode ? ` (${branchDisplayCode})` : ""}
                  </div>
                )}
                {clinicAddress && (
                  <div className="text-[11px] text-slate-600 max-w-md leading-snug flex items-start gap-1">
                    <MapPin className="h-3 w-3 shrink-0 mt-0.5 text-slate-400" />
                    <span>{clinicAddress}</span>
                  </div>
                )}
                <div className="text-[11px] text-slate-600 flex flex-wrap gap-x-3.5">
                  {clinicPhone && (
                    <span className="inline-flex items-center gap-1">
                      <Phone className="h-3 w-3 text-slate-400" />
                      {clinicPhone}
                    </span>
                  )}
                  {clinicEmail && <span>Email: {clinicEmail}</span>}
                </div>
              </div>
            </div>

            <div className="text-right shrink-0 space-y-1.5">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider ${
                  isPrintCopy
                    ? "border border-slate-800 bg-slate-900 text-white"
                    : "border border-emerald-300 bg-emerald-50 text-emerald-800"
                }`}
              >
                <CheckCircle2 className="h-3 w-3" />
                {slipBadge}
              </span>
              <div className="text-[10px] text-slate-500">Issued: {generatedTimestamp}</div>
            </div>
          </div>

          {/* Appointment Schedule Highlight Banner (No Token Number) */}
          <div
            className={`my-4 rounded-xl border ${
              isPrintCopy
                ? "border-slate-400 bg-slate-50"
                : "border-blue-200 bg-gradient-to-r from-blue-50/80 via-slate-50 to-emerald-50/60"
            } ${isA5 ? "p-3.5" : "p-4.5"}`}
          >
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <span
                className={`text-[10px] font-bold uppercase tracking-widest ${
                  isPrintCopy ? "text-slate-700" : "text-blue-700"
                }`}
              >
                {slipHeading}
              </span>
              <div className="flex items-center gap-1.5">
                {appointment.priority !== "normal" && (
                  <span className="inline-block rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-900">
                    {appointment.priority}
                  </span>
                )}
                <span className="inline-block rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-[10px] font-semibold text-slate-700">
                  {visitModeLabel}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 pt-2 border-t border-slate-200/80">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                  <Calendar className="h-3 w-3" />
                  Date
                </div>
                <div
                  className={`font-bold text-slate-950 mt-0.5 ${
                    isA5 ? "text-sm" : "text-base"
                  }`}
                >
                  {formattedLongDate}
                </div>
              </div>

              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  Time Slot
                </div>
                <div
                  className={`font-black font-mono text-slate-950 mt-0.5 ${
                    isA5 ? "text-base" : "text-lg"
                  }`}
                >
                  {formattedSlot}
                </div>
              </div>

              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                  <Stethoscope className="h-3 w-3" />
                  {therapyStationNumber ? "Station / Service" : "Consultation"}
                </div>
                <div
                  className={`font-bold text-slate-950 mt-0.5 truncate ${
                    isA5 ? "text-xs" : "text-sm"
                  }`}
                  title={visitTypeLabel}
                >
                  {therapyStationNumber
                    ? `Station S${therapyStationNumber} · ${visitTypeLabel}`
                    : visitTypeLabel}
                </div>
              </div>
            </div>
          </div>

          {/* Two Balanced Detail Cards */}
          <div className="grid grid-cols-2 gap-3.5">
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-100 pb-1.5 flex items-center gap-1.5">
                <User className="h-3.5 w-3.5 text-slate-400" />
                Patient Information
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Patient Name:</span>
                  <span className="font-bold text-slate-950 text-right">
                    {appointment.patientName}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">MRD Number:</span>
                  <span className="font-mono font-semibold text-right text-slate-900">
                    {appointment.patientUhid || "—"}
                  </span>
                </div>
                {appointment.patientPhone && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Mobile:</span>
                    <span className="font-mono text-right text-slate-900">
                      {appointment.patientPhone}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-100 pb-1.5 flex items-center gap-1.5">
                <Stethoscope className="h-3.5 w-3.5 text-slate-400" />
                Visit &amp; Fee Details
              </div>
              <div className="space-y-1.5">
                {appointment.doctorName && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Consulting Doctor:</span>
                    <span className="font-semibold text-slate-950 text-right">
                      {appointment.doctorName}
                    </span>
                  </div>
                )}
                {branchDisplayName && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Centre:</span>
                    <span className="text-right font-medium text-slate-800">
                      {branchDisplayName}
                    </span>
                  </div>
                )}
                {sessionLabel && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Therapy Session:</span>
                    <span className="font-semibold text-right text-slate-900">{sessionLabel}</span>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Consultation Fee:</span>
                  <span className="font-bold text-slate-950 text-right">
                    {appointment.consultationFee > 0
                      ? formatCurrencyINR(appointment.consultationFee)
                      : "Package / Nil"}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Visit Instructions & Notes */}
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
              Patient Instructions &amp; Notes
            </div>
            {clinicalSummary ? (
              <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                {clinicalSummary}
              </p>
            ) : (
              <ul className="text-[11px] text-slate-600 space-y-1 list-disc list-inside">
                <li>Please arrive at reception 10 minutes prior to your scheduled time slot.</li>
                <li>
                  Carry your previous eye prescriptions, glass power details, or diagnostic reports
                  if available.
                </li>
              </ul>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="pt-3 mt-5 border-t border-slate-200 flex items-center justify-between gap-3 text-[10px] text-slate-500">
          <span>
            For rescheduling or queries, contact {clinicPhone || "the clinic reception desk"}.
          </span>
          <span className="font-mono shrink-0">Generated: {generatedTimestamp}</span>
        </div>
      </div>
    );
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className={`${dialogWidthClass} p-0 overflow-hidden print:hidden`}>
          {/* Header & Page Format Selector */}
          <DialogHeader className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <DialogTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>Appointment Confirmation Slip</span>
            </DialogTitle>

            <div className="flex items-center bg-slate-200/80 p-0.5 rounded-lg mr-6">
              {PAGE_FORMAT_OPTIONS.map((opt) => {
                const active = pageFormat === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleFormatChange(opt.id)}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition-all ${
                      active
                        ? "bg-white text-blue-700 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {opt.id === "thermal" || opt.id === "thermal58" ? (
                      <ReceiptText className="h-3 w-3 shrink-0" />
                    ) : (
                      <FileText className="h-3 w-3 shrink-0" />
                    )}
                    <span>{opt.label}</span>
                    <span className="hidden md:inline text-[10px] font-normal opacity-75">
                      ({opt.dimensions})
                    </span>
                  </button>
                );
              })}
            </div>
          </DialogHeader>

          {/* Scrollable Paper Preview Area */}
          <div className="bg-slate-100/90 p-4 sm:p-6 overflow-auto max-h-[68vh]">
            {renderSlipDocument(false)}
          </div>

          {whatsappResult && (
            <div
              role="status"
              className={`px-5 py-2 border-t text-xs font-medium flex items-center gap-2 ${
                whatsappResult.type === "ok"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : "bg-rose-50 border-rose-200 text-rose-800"
              }`}
            >
              {whatsappResult.type === "ok" ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
              ) : (
                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
              )}
              <span>{whatsappResult.text}</span>
            </div>
          )}

          <DialogFooter className="px-5 py-3 border-t border-slate-200 bg-white gap-2 flex-wrap sm:justify-between">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              className="text-xs h-8 cursor-pointer"
            >
              Close
            </Button>

            <div className="flex items-center flex-wrap gap-2">
              <div className="flex items-center gap-1.5">
                <Input
                  type="tel"
                  value={whatsappPhone}
                  onChange={(e) => setPhoneOverride({ key: slipKey, value: e.target.value })}
                  placeholder="Patient WhatsApp No."
                  aria-label="Patient WhatsApp mobile number"
                  className="h-8 w-36 text-xs font-mono"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={sendingWhatsapp}
                  onClick={handleSendWhatsapp}
                  className="h-8 text-xs font-semibold border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 hover:text-emerald-800 gap-1.5 cursor-pointer"
                >
                  {sendingWhatsapp ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Sending...</span>
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" />
                      <span>Send via WhatsApp</span>
                    </>
                  )}
                </Button>
              </div>

              <Button
                type="button"
                size="sm"
                onClick={handlePrint}
                className="bg-[#2563EB] hover:bg-blue-700 text-white text-xs h-8 gap-1.5 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>
                  Print Slip ({PAGE_FORMAT_OPTIONS.find((o) => o.id === pageFormat)?.label})
                </span>
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <PrintPortal open={open}>
        <style dangerouslySetInnerHTML={{ __html: PRINT_PAGE_CSS[pageFormat] }} />
        {renderSlipDocument(true)}
      </PrintPortal>
    </>
  );
}
