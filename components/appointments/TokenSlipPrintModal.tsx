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
import { Printer, CheckCircle2, ReceiptText, FileText } from "lucide-react";
import type { Appointment } from "@/types/hms";
import { useClinicalStore } from "@/services/clinical-store";
import { readSwrCache } from "@/lib/client-swr";
import { PrintPortal } from "@/components/print/PrintPortal";
import { formatCurrencyINR } from "@/utils/formatting";
import { formatSessionLabel } from "@/utils/appointment-time";

export type TokenPageFormat = "thermal" | "a5" | "a4";

const TOKEN_FORMAT_STORAGE_KEY = "clinix_token_print_format";

const PAGE_FORMAT_OPTIONS: Array<{
  id: TokenPageFormat;
  label: string;
  dimensions: string;
}> = [
  { id: "thermal", label: "Thermal Roll", dimensions: "80mm" },
  { id: "a5", label: "A5", dimensions: "148 × 210 mm" },
  { id: "a4", label: "A4", dimensions: "210 × 297 mm" },
];

const PRINT_PAGE_CSS: Record<TokenPageFormat, string> = {
  thermal: "@media print { @page { size: 80mm auto; margin: 2mm; } }",
  a5: "@media print { @page { size: A5 portrait; margin: 8mm; } }",
  a4: "@media print { @page { size: A4 portrait; margin: 10mm; } }",
};

interface ClinicMetaBranch {
  id: string;
  name: string;
  branchCode: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  pincode: string;
  phone: string;
}

interface ClinicMetaResponse {
  organization?: {
    name?: string | null;
    logoUrl?: string | null;
    primaryContactPhone?: string | null;
    primaryContactEmail?: string | null;
  } | null;
  branches?: ClinicMetaBranch[];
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
  const store = useClinicalStore();
  const [pageFormat, setPageFormat] = React.useState<TokenPageFormat>(() => {
    if (typeof window === "undefined") return "thermal";
    try {
      const saved = window.localStorage.getItem(TOKEN_FORMAT_STORAGE_KEY);
      if (saved === "thermal" || saved === "a5" || saved === "a4") {
        return saved;
      }
    } catch {
      // Ignore storage access errors
    }
    return "thermal";
  });
  const [clinicMeta, setClinicMeta] = React.useState<ClinicMetaResponse | null>(null);

  React.useEffect(() => {
    if (!open) return;
    let active = true;
    fetch("/api/crm/settings/clinic")
      .then((res) => res.json())
      .then((json) => {
        if (!active || !json?.success) return;
        setClinicMeta({
          organization: json.organization ?? null,
          branches: Array.isArray(json.branches) ? json.branches : [],
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open]);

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

  const branding = readSwrCache<{ clinicName?: string; clinicLogoUrl?: string }>(
    "clinic:branding",
    60 * 60 * 1000
  );
  const matchedBranch =
    clinicMeta?.branches?.find(
      (b) =>
        (appointment.branchId && b.id === appointment.branchId) ||
        (appointment.branchCode && b.branchCode === appointment.branchCode)
    ) ?? clinicMeta?.branches?.[0];

  const clinicName =
    clinicMeta?.organization?.name ||
    branding?.clinicName ||
    store.settings.hospitalName ||
    "Visual Eyez India";
  const clinicPhone =
    matchedBranch?.phone ||
    clinicMeta?.organization?.primaryContactPhone ||
    store.settings.phone ||
    "";
  const clinicEmail =
    clinicMeta?.organization?.primaryContactEmail || store.settings.email || "";
  const clinicAddress = matchedBranch
    ? [
        matchedBranch.addressLine1,
        matchedBranch.addressLine2,
        matchedBranch.city,
        matchedBranch.pincode,
      ]
        .filter(Boolean)
        .join(", ")
    : store.settings.address || "";
  const clinicLogoUrl =
    clinicMeta?.organization?.logoUrl ||
    branding?.clinicLogoUrl ||
    store.settings.letterheadConfig?.headerLogoUrl ||
    "";

  const branchDisplayName = appointment.branchName || matchedBranch?.name || "";
  const branchDisplayCode = appointment.branchCode || matchedBranch?.branchCode || "";
  const visitTypeLabel =
    appointment.appointmentTypeName || appointment.department || "OPD Consultation";
  const generatedTimestamp = new Date().toLocaleString("en-IN");
  const isWalkInSlip =
    (appointment.bookingChannel || "").toUpperCase() === "WALK_IN" ||
    appointment.source === "walk_in";
  const slipTitle = isWalkInSlip ? "OPD Walk-In Token" : "OPD Appointment Token";
  const slipBadge = isWalkInSlip ? "OPD Token Slip" : "OPD Appointment Slip";

  const dialogWidthClass =
    pageFormat === "thermal"
      ? "max-w-md"
      : pageFormat === "a5"
      ? "max-w-2xl"
      : "max-w-4xl";

  const renderSlipDocument = (isPrintCopy: boolean) => {
    if (pageFormat === "thermal") {
      return (
        <div
          data-printout-paper
          className={`mx-auto w-[76mm] max-w-full bg-white text-slate-900 font-sans ${
            isPrintCopy
              ? "p-1.5 border-none shadow-none"
              : "border border-slate-300 rounded-lg p-3.5 shadow-sm"
          }`}
        >
          <div className="text-center border-b border-dashed border-slate-400 pb-2.5 space-y-0.5">
            {clinicLogoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={clinicLogoUrl}
                alt={clinicName}
                className="h-8 w-auto mx-auto mb-1 object-contain"
              />
            )}
            <div className="font-extrabold text-sm uppercase tracking-tight text-slate-950 leading-tight">
              {clinicName}
            </div>
            {branchDisplayName && (
              <div
                className={`text-[11px] font-semibold ${
                  isPrintCopy ? "text-slate-900" : "text-blue-700"
                }`}
              >
                {branchDisplayName}
                {branchDisplayCode ? ` (${branchDisplayCode})` : ""}
              </div>
            )}
            {clinicPhone && <div className="text-[10px] text-slate-600">{clinicPhone}</div>}
          </div>

          <div className="my-3 py-2.5 px-3 rounded-lg bg-slate-50 border border-slate-300 text-center">
            <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
              {slipTitle}
            </div>
            <div className="text-3xl font-black font-mono text-slate-950 tracking-tight mt-0.5">
              #{appointment.tokenNumber}
            </div>
            <div className="text-[10px] font-semibold uppercase text-slate-700 mt-0.5">
              Priority: {appointment.priority}
            </div>
          </div>

          <div className="space-y-1.5 text-xs border-b border-dashed border-slate-400 pb-2.5">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-medium shrink-0">Patient:</span>
              <span className="font-bold text-right text-slate-950">
                {appointment.patientName}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-medium shrink-0">UHID:</span>
              <span className="font-mono font-semibold text-right">
                {appointment.patientUhid}
              </span>
            </div>
            {appointment.patientPhone && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-medium shrink-0">Mobile:</span>
                <span className="font-mono text-right">{appointment.patientPhone}</span>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-medium shrink-0">Doctor:</span>
              <span className="font-semibold text-right">{appointment.doctorName}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-medium shrink-0">Visit Type:</span>
              <span className="text-right">{visitTypeLabel}</span>
            </div>
            {formatSessionLabel(appointment) && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-medium shrink-0">Session:</span>
                <span className="font-semibold text-right">
                  {formatSessionLabel(appointment)}
                </span>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-medium shrink-0">Date &amp; Slot:</span>
              <span className="font-mono font-semibold text-right">
                {appointment.appointmentDate} • {appointment.timeSlot}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-medium shrink-0">Fee:</span>
              <span className="font-bold text-right">
                {formatCurrencyINR(appointment.consultationFee)}
              </span>
            </div>
          </div>

          <div className="pt-2 text-center text-[10px] text-slate-500 space-y-0.5">
            <div>Please wait for your token callout at reception.</div>
            <div className="font-mono">{generatedTimestamp}</div>
          </div>
        </div>
      );
    }

    return (
      <div
        data-printout-paper
        style={!isPrintCopy && pageFormat === "a4" ? { zoom: 0.84 } : undefined}
        className={`mx-auto bg-white text-slate-900 flex flex-col justify-between font-sans ${
          isPrintCopy
            ? "w-full border-none shadow-none p-0 min-h-0"
            : "border border-slate-300 shadow-md"
        } ${
          pageFormat === "a5"
            ? isPrintCopy
              ? "text-xs"
              : "w-[148mm] min-h-[194mm] p-5 text-xs"
            : isPrintCopy
            ? "text-sm"
            : "w-[210mm] min-h-[277mm] p-8 text-sm"
        }`}
      >
        <div>
          <div className="flex items-start justify-between gap-4 border-b-2 border-slate-800 pb-3.5">
            <div className="flex items-start gap-3">
              {clinicLogoUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={clinicLogoUrl}
                  alt={clinicName}
                  className={`${pageFormat === "a5" ? "h-10" : "h-12"} w-auto object-contain shrink-0`}
                />
              )}
              <div className="space-y-0.5">
                <div
                  className={`font-extrabold uppercase tracking-tight text-slate-950 ${
                    pageFormat === "a5" ? "text-base" : "text-xl"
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
                    Branch: {branchDisplayName}
                    {branchDisplayCode ? ` (${branchDisplayCode})` : ""}
                  </div>
                )}
                {clinicAddress && (
                  <div className="text-[11px] text-slate-600 max-w-md leading-snug">
                    {clinicAddress}
                  </div>
                )}
                <div className="text-[11px] text-slate-600 flex flex-wrap gap-x-3">
                  {clinicPhone && <span>Tel: {clinicPhone}</span>}
                  {clinicEmail && <span>Email: {clinicEmail}</span>}
                </div>
              </div>
            </div>

            <div className="text-right shrink-0">
              <span className="inline-block rounded border border-slate-800 bg-slate-900 text-white px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider">
                {slipBadge}
              </span>
              <div className="text-[11px] text-slate-500 font-mono mt-1.5">
                {appointment.appointmentDate}
              </div>
            </div>
          </div>

          <div
            className={`my-4 rounded-lg border-2 border-slate-300 bg-slate-50 flex items-center justify-between gap-4 ${
              pageFormat === "a5" ? "px-4 py-3" : "px-6 py-4"
            }`}
          >
            <div>
              <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                Queue Token Number
              </div>
              <div
                className={`font-black font-mono text-slate-950 tracking-tight ${
                  pageFormat === "a5" ? "text-3xl" : "text-4xl"
                }`}
              >
                #{appointment.tokenNumber}
              </div>
            </div>

            <div className="text-right space-y-1">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mr-1.5">
                  Priority:
                </span>
                <span className="inline-block rounded bg-slate-200 px-2 py-0.5 text-[11px] font-bold uppercase text-slate-900">
                  {appointment.priority}
                </span>
              </div>
              <div className="font-mono font-semibold text-slate-800 text-xs">
                Slot: {appointment.timeSlot}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3.5">
            <div className="rounded-lg border border-slate-200 p-3.5 space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200 pb-1">
                Patient Details
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Name:</span>
                  <span className="font-bold text-slate-950 text-right">
                    {appointment.patientName}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">UHID:</span>
                  <span className="font-mono font-semibold text-right">
                    {appointment.patientUhid}
                  </span>
                </div>
                {appointment.patientPhone && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Mobile:</span>
                    <span className="font-mono text-right">{appointment.patientPhone}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-3.5 space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200 pb-1">
                Consultation Details
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Doctor:</span>
                  <span className="font-semibold text-slate-950 text-right">
                    {appointment.doctorName}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Visit Type:</span>
                  <span className="text-right">{visitTypeLabel}</span>
                </div>
                {formatSessionLabel(appointment) && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Session:</span>
                    <span className="font-semibold text-right">
                      {formatSessionLabel(appointment)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Fee:</span>
                  <span className="font-bold text-slate-950 text-right">
                    {formatCurrencyINR(appointment.consultationFee)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div
            className={`mt-4 rounded-lg border border-dashed border-slate-300 p-3.5 ${
              pageFormat === "a5" ? "min-h-[38mm]" : "min-h-[70mm]"
            }`}
          >
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              Reception / Vitals &amp; Clinical Triage Notes
            </div>
            {appointment.notes ? (
              <p className="text-xs text-slate-700 whitespace-pre-wrap">{appointment.notes}</p>
            ) : (
              <div className="text-[11px] text-slate-400">
                BP: _______ / _______ &nbsp;&nbsp; Pulse: _______ &nbsp;&nbsp; Temp: _______ &nbsp;&nbsp; SpO2: _______%
              </div>
            )}
          </div>
        </div>

        <div className="pt-3 mt-4 border-t border-slate-200 flex items-center justify-between text-[10px] text-slate-500">
          <span>Please wait for your token callout at reception.</span>
          <span className="font-mono">Printed: {generatedTimestamp}</span>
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
              <span>Token Issued — Print Preview</span>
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
                    {opt.id === "thermal" ? (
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
          <div className="bg-slate-100/90 p-4 sm:p-6 overflow-auto max-h-[72vh]">
            {renderSlipDocument(false)}
          </div>

          <DialogFooter className="px-5 py-3 border-t border-slate-200 bg-white gap-2 sm:justify-between">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              className="text-xs h-8 cursor-pointer"
            >
              Close
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handlePrint}
              className="bg-[#2563EB] hover:bg-blue-700 text-white text-xs h-8 gap-1.5 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>
                Print Token ({PAGE_FORMAT_OPTIONS.find((o) => o.id === pageFormat)?.label})
              </span>
            </Button>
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
