"use client";

import * as React from "react";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useClinicLetterhead } from "@/hooks/useClinicLetterhead";
import { PrintPortal } from "@/components/print/PrintPortal";
import type { ReportColumn, ReportResult } from "@/lib/reports-catalog";

interface ReportsPrintModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  report: ReportResult;
  title: string;
  /** The period and filters, as a line under the title. */
  scope: string;
  branchId?: string;
}

const alignment = (column: ReportColumn) =>
  column.align === "right" ? "text-right" : column.align === "center" ? "text-center" : "text-left";

export function ReportsPrintModal({
  open,
  onOpenChange,
  report,
  title,
  scope,
  branchId,
}: ReportsPrintModalProps) {
  const clinic = useClinicLetterhead({ id: branchId });
  const contact = [clinic.address, clinic.phone, clinic.email].filter(Boolean).join(" · ");

  const renderReportContent = () => (
    <div className="bg-white text-slate-800">
            <div className="border-b-2 border-slate-900 pb-3 mb-4 text-center">
              {clinic.name && <h2 className="text-lg font-bold text-slate-950">{clinic.name}</h2>}
              {contact && <p className="text-xs text-slate-600">{contact}</p>}
              {clinic.gstin && <p className="text-xs text-slate-600">GSTIN: {clinic.gstin}</p>}
              <p className="mt-2 text-sm font-bold text-slate-900">{title}</p>
              <p className="text-[11px] text-slate-500">{scope}</p>
            </div>

            {report.cards.length > 0 && (
              <p className="mb-3 text-xs flex flex-wrap gap-x-5 gap-y-1">
                {report.cards.map((card) => (
                  <span key={card.label}>
                    {card.label}: <strong>{card.value}</strong>
                  </span>
                ))}
              </p>
            )}

            <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full text-[11px] border border-slate-200 border-collapse">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-300">
                    {report.columns.map((column) => (
                      <th key={column.key} className={`p-1.5 text-[10px] font-bold ${alignment(column)}`}>
                        {column.header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {report.rows.map((row, index) => (
                    <tr key={index}>
                      {report.columns.map((column) => (
                        <td key={column.key} className={`p-1.5 ${alignment(column)}`}>
                          {row[column.key] ?? ""}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {report.totals && report.rows.length > 0 && (
                    <tr className="bg-slate-100 font-bold border-t-2 border-slate-400">
                      {report.columns.map((column, index) => (
                        <td key={column.key} className={`p-1.5 ${alignment(column)}`}>
                          {index === 0 ? "Total" : report.totals?.[column.key] ?? ""}
                        </td>
                      ))}
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-[10px] text-slate-500">
              {report.rows.length} {report.rows.length === 1 ? "record" : "records"}
              {report.truncated ? ", not all records of this period" : ""}. Made on{" "}
              {new Date(report.generatedAt).toLocaleString("en-IN")}.
            </p>
    </div>
  );

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-5xl max-h-[90vh] p-0 flex flex-col overflow-hidden print:hidden">
          <DialogHeader className="p-4 pr-12 border-b border-slate-200 bg-slate-50 flex flex-row items-center justify-between shrink-0 print:hidden">
            <DialogTitle className="text-sm font-bold text-slate-900">Print report</DialogTitle>
            <Button
              type="button"
              size="sm"
              onClick={() => window.print()}
              className="h-9 text-xs gap-1.5 bg-[#2563EB] hover:bg-blue-700 text-white"
            >
              <Printer className="h-3.5 w-3.5" /> Print or save as PDF
            </Button>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto p-4 bg-slate-100">
            <div className="bg-white p-5 border border-slate-200 rounded-lg">
              {renderReportContent()}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <PrintPortal open={open}>
        <style media="print">{"@page { size: A4 portrait; margin: 10mm; }"}</style>
        {renderReportContent()}
      </PrintPortal>
    </>
  );
}
