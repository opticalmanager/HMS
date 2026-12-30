"use client";

import { Paperclip } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PatientDocuments } from "@/components/patients/PatientDocuments";

interface UploadAttachmentModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appointmentId: string;
  patientId: string;
  patientName: string;
}

export function UploadAttachmentModal({
  open,
  onOpenChange,
  appointmentId,
  patientId,
  patientName,
}: UploadAttachmentModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] max-w-lg flex-col p-0">
        <DialogHeader className="border-b border-slate-100 bg-slate-50/70 p-4">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-md border border-amber-300 bg-amber-100 text-amber-700">
              <Paperclip className="h-4 w-4" />
            </div>
            <div>
              <DialogTitle className="text-sm font-bold text-slate-900">
                Clinical documents
              </DialogTitle>
              <p className="text-[11px] text-slate-500">
                Reports, scans and past prescriptions of {patientName}
              </p>
            </div>
          </div>
        </DialogHeader>
        <div className="overflow-y-auto p-4">
          <PatientDocuments key={patientId} patientId={patientId} appointmentId={appointmentId} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
