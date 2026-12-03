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
import { Printer, CheckCircle2 } from "lucide-react";
import type { Appointment } from "@/types/hms";
import { useClinicalStore } from "@/services/clinical-store";
import { formatCurrencyINR } from "@/utils/formatting";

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

  if (!appointment) return null;

  const handlePrint = () => {
    window.print();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md print:max-w-none print:border-none print:shadow-none print:p-0">
        <DialogHeader className="print:hidden">
          <DialogTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <span>Token Issued — Ready to Print</span>
          </DialogTitle>
        </DialogHeader>

        {/* Printable 80mm-style Token Slip (uses div instead of header so @media print preserves it) */}
        <div className="mx-auto w-full max-w-[80mm] border border-slate-300 rounded-lg bg-white p-4 text-slate-900 font-sans shadow-xs print:border-none print:shadow-none print:p-2 print:mx-auto">
          <div className="text-center border-b border-dashed border-slate-400 pb-2.5 space-y-0.5">
            <div className="font-extrabold text-sm uppercase tracking-tight text-slate-950">
              {store.settings.hospitalName || "Visual Eyez India: RE-Vision Optometry"}
            </div>
            {appointment.branchName && (
              <div className="text-[11px] font-semibold text-blue-700">
                {appointment.branchName}
                {appointment.branchCode ? ` (${appointment.branchCode})` : ""}
              </div>
            )}
            <div className="text-[10px] text-slate-600">
              {store.settings.phone || "+91 92052 40505"}
            </div>
          </div>

          {/* Big Token Number Box */}
          <div className="my-3 py-2.5 px-3 rounded-lg bg-slate-50 border border-slate-300 text-center">
            <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
              OPD Walk-In Token
            </div>
            <div className="text-3xl font-black font-mono text-slate-950 tracking-tight mt-0.5">
              #{appointment.tokenNumber}
            </div>
            <div className="text-[10px] font-semibold uppercase text-slate-700 mt-0.5">
              Priority: {appointment.priority}
            </div>
          </div>

          {/* Appointment Details */}
          <div className="space-y-1.5 text-xs border-b border-dashed border-slate-400 pb-2.5">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-medium">Patient:</span>
              <span className="font-bold text-right text-slate-950">{appointment.patientName}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-medium">UHID:</span>
              <span className="font-mono font-semibold text-right">{appointment.patientUhid}</span>
            </div>
            {appointment.patientPhone && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-medium">Mobile:</span>
                <span className="font-mono text-right">{appointment.patientPhone}</span>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-medium">Doctor:</span>
              <span className="font-semibold text-right">{appointment.doctorName}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-medium">Visit Type:</span>
              <span className="text-right">
                {appointment.appointmentTypeName || appointment.department}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-medium">Date &amp; Slot:</span>
              <span className="font-mono font-semibold text-right">
                {appointment.appointmentDate} • {appointment.timeSlot}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-medium">Fee:</span>
              <span className="font-bold text-right">
                {formatCurrencyINR(appointment.consultationFee)}
              </span>
            </div>
          </div>

          <div className="pt-2 text-center text-[10px] text-slate-500 space-y-0.5">
            <div>Please wait for your token callout at reception.</div>
            <div className="font-mono">{new Date().toLocaleString("en-IN")}</div>
          </div>
        </div>

        <DialogFooter className="print:hidden gap-2 sm:justify-between">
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
            <span>Print Token Slip</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
