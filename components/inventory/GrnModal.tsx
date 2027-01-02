"use client";

import React, { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AlertTriangle, Loader2, PackagePlus, Plus, Trash2 } from "lucide-react";
import { useActiveBranch } from "@/hooks/useActiveBranch";
import type { InventoryItem } from "@/types/hms";
import { handleEnterNavigation } from "@/utils/form-navigation";
import { formatCurrencyINR } from "@/utils/formatting";
import { toast } from "sonner";

interface GrnModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}

interface GrnLine {
  itemName: string;
  category: InventoryItem["category"];
  batchNumber: string;
  manufacturer: string;
  rackLocation: string;
  quantity: number;
  purchaseRate: number;
  sellingRate: number;
  notes: string;
}

const DEFAULT_LINE: GrnLine = {
  itemName: "",
  category: "frame",
  batchNumber: "",
  manufacturer: "",
  rackLocation: "OPTICALS",
  quantity: 1,
  purchaseRate: 0,
  sellingRate: 0,
  notes: "",
};

export function GrnModal({ open, onOpenChange, onSuccess }: GrnModalProps) {
  const { activeBranch, activeBranchId, isAllBranches } = useActiveBranch();
  const [submitting, setSubmitting] = useState(false);

  const [header, setHeader] = useState({
    supplierName: "",
    supplierInvoice: "",
    poNumber: "",
    receivedDate: new Date().toISOString().slice(0, 10),
  });

  const [items, setItems] = useState<GrnLine[]>([]);
  const [newLine, setNewLine] = useState<GrnLine>(DEFAULT_LINE);

  const handleAddLine = () => {
    if (!newLine.itemName.trim() || !newLine.batchNumber.trim() || newLine.quantity <= 0) {
      toast.error("Please enter brand/item name, frame/batch code, and positive quantity.");
      return;
    }
    setItems((prev) => [
      ...prev,
      {
        ...newLine,
        itemName: newLine.itemName.trim(),
        batchNumber: newLine.batchNumber.trim(),
        manufacturer: newLine.manufacturer.trim() || header.supplierName.trim(),
        rackLocation: newLine.rackLocation.trim() || "OPTICALS",
        notes: newLine.notes.trim(),
      },
    ]);
    setNewLine({
      ...DEFAULT_LINE,
      manufacturer: header.supplierName.trim(),
    });
  };

  const handleRemoveLine = (index: number) => {
    setItems((prev) => prev.filter((_, i) => i !== index));
  };

  const totalInvoice = items.reduce(
    (sum, line) => sum + line.quantity * line.purchaseRate,
    0
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBranchId || isAllBranches) {
      toast.error("Please select a specific store branch from the top bar first.");
      return;
    }
    if (!header.supplierName.trim() || !header.supplierInvoice.trim()) {
      toast.error("Supplier / Vendor name and Invoice # are required.");
      return;
    }
    if (items.length === 0) {
      toast.error("Add at least one optical frame/item line to the GRN.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/crm/inventory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branchId: activeBranchId,
          supplierName: header.supplierName.trim(),
          supplierInvoice: header.supplierInvoice.trim(),
          poNumber: header.poNumber.trim() || undefined,
          receivedDate: header.receivedDate,
          items,
        }),
      });
      const json = (await response.json()) as {
        success?: boolean;
        error?: string;
        processedCount?: number;
        referenceDocument?: string;
      };

      if (!response.ok || !json.success) {
        toast.error(json.error || "Failed to record GRN stock inward.");
        return;
      }

      toast.success(
        `GRN ${json.referenceDocument} processed (${json.processedCount} line${
          json.processedCount === 1 ? "" : "s"
        }) for ${activeBranch?.name ?? "store"}.`
      );
      setItems([]);
      setHeader({
        supplierName: "",
        supplierInvoice: "",
        poNumber: "",
        receivedDate: new Date().toISOString().slice(0, 10),
      });
      setNewLine(DEFAULT_LINE);
      onSuccess?.();
      onOpenChange(false);
    } catch {
      toast.error("Network error while saving GRN stock.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[820px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-bold">
            <PackagePlus className="h-4 w-4 text-[#2563EB]" />
            Goods Received Note (GRN) — Inward Optical Stock
          </DialogTitle>
        </DialogHeader>

        {(!activeBranchId || isAllBranches) && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              You are currently viewing <strong>All Centres</strong>. Select a specific store
              (Noida, Jamshedpur, or Patna) in the top branch switcher before receiving stock.
            </span>
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          onKeyDown={(e) => handleEnterNavigation(e)}
          className="space-y-4 py-1"
        >
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div>
              <label className="text-[11px] font-medium text-slate-600 block mb-1">
                Vendor / Supplier *
              </label>
              <Input
                value={header.supplierName}
                onChange={(e) => setHeader({ ...header, supplierName: e.target.value })}
                placeholder="e.g. EYE GEAR OPTICS"
                className="text-xs h-8 bg-white"
                required
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-slate-600 block mb-1">
                Invoice / Bill # *
              </label>
              <Input
                value={header.supplierInvoice}
                onChange={(e) => setHeader({ ...header, supplierInvoice: e.target.value })}
                placeholder="e.g. INV-OPT-2026-01"
                className="text-xs h-8 bg-white"
                required
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-slate-600 block mb-1">
                PO Reference
              </label>
              <Input
                value={header.poNumber}
                onChange={(e) => setHeader({ ...header, poNumber: e.target.value })}
                placeholder="Optional"
                className="text-xs h-8 bg-white"
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-slate-600 block mb-1">
                Target Store
              </label>
              <Input
                value={activeBranch?.name ?? "All Centres (Select Store)"}
                readOnly
                className="text-xs h-8 bg-slate-100 text-slate-700 font-medium"
              />
            </div>
          </div>

          <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 space-y-2.5">
            <span className="text-xs font-bold text-slate-700">Add Optical Item Line</span>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <div>
                <label className="text-[10px] text-slate-500 block">Brand / Item Name *</label>
                <Input
                  value={newLine.itemName}
                  onChange={(e) => setNewLine({ ...newLine, itemName: e.target.value })}
                  placeholder="e.g. TITAN FRAME"
                  className="text-xs h-7 bg-white"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-500 block">Frame / Batch Code *</label>
                <Input
                  value={newLine.batchNumber}
                  onChange={(e) => setNewLine({ ...newLine, batchNumber: e.target.value })}
                  placeholder="e.g. TF1036B012"
                  className="text-xs h-7 bg-white font-mono"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-500 block">Category</label>
                <select
                  value={newLine.category}
                  onChange={(e) =>
                    setNewLine({
                      ...newLine,
                      category: e.target.value as InventoryItem["category"],
                    })
                  }
                  className="w-full h-7 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700"
                >
                  <option value="frame">Frame</option>
                  <option value="sunglass">Sunglass</option>
                  <option value="lens">Lens</option>
                  <option value="contact_lens">Contact Lens</option>
                  <option value="accessory">Accessory</option>
                  <option value="software">Therapy Software</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] text-slate-500 block">Qty Received *</label>
                <Input
                  type="number"
                  min={1}
                  value={newLine.quantity || ""}
                  onChange={(e) =>
                    setNewLine({
                      ...newLine,
                      quantity: parseInt(e.target.value, 10) || 0,
                    })
                  }
                  className="text-xs h-7 bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-5 gap-2 pt-0.5">
              <div>
                <label className="text-[10px] text-slate-500 block">Cost / Purchase (₹)</label>
                <Input
                  type="number"
                  min={0}
                  value={newLine.purchaseRate || ""}
                  onChange={(e) =>
                    setNewLine({
                      ...newLine,
                      purchaseRate: parseFloat(e.target.value) || 0,
                    })
                  }
                  className="text-xs h-7 bg-white"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-500 block">Selling MRP (₹)</label>
                <Input
                  type="number"
                  min={0}
                  value={newLine.sellingRate || ""}
                  onChange={(e) =>
                    setNewLine({
                      ...newLine,
                      sellingRate: parseFloat(e.target.value) || 0,
                    })
                  }
                  className="text-xs h-7 bg-white"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-500 block">Location / Room</label>
                <Input
                  value={newLine.rackLocation}
                  onChange={(e) => setNewLine({ ...newLine, rackLocation: e.target.value })}
                  placeholder="OPTICALS"
                  className="text-xs h-7 bg-white"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-500 block">Remark / Frame Type</label>
                <Input
                  value={newLine.notes}
                  onChange={(e) => setNewLine({ ...newLine, notes: e.target.value })}
                  placeholder="e.g. Rimless, Full Rim"
                  className="text-xs h-7 bg-white"
                />
              </div>
              <div className="flex items-end">
                <Button
                  type="button"
                  onClick={handleAddLine}
                  size="sm"
                  className="w-full h-7 text-xs bg-[#2563EB] hover:bg-blue-700"
                >
                  <Plus className="h-3 w-3 mr-1" /> Add Line
                </Button>
              </div>
            </div>
          </div>

          <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Brand / Item</TableHead>
                  <TableHead>Frame Code</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Cost (₹)</TableHead>
                  <TableHead className="text-right">MRP (₹)</TableHead>
                  <TableHead className="w-10 text-center">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center py-6 text-xs text-slate-400">
                      No GRN lines added yet. Fill in an optical item above and click Add Line.
                    </TableCell>
                  </TableRow>
                ) : (
                  items.map((item, idx) => (
                    <TableRow key={`${item.batchNumber}-${idx}`}>
                      <TableCell className="font-semibold text-slate-900 text-xs">
                        {item.itemName}
                        {item.notes ? (
                          <div className="text-[10px] font-normal text-slate-500">{item.notes}</div>
                        ) : null}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{item.batchNumber}</TableCell>
                      <TableCell className="text-xs capitalize">
                        {item.category.replace("_", " ")}
                      </TableCell>
                      <TableCell className="text-right font-bold text-xs">{item.quantity}</TableCell>
                      <TableCell className="text-right text-xs">
                        {formatCurrencyINR(item.purchaseRate)}
                      </TableCell>
                      <TableCell className="text-right text-xs">
                        {formatCurrencyINR(item.sellingRate)}
                      </TableCell>
                      <TableCell className="text-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveLine(idx)}
                          className="text-slate-400 hover:text-red-600"
                          aria-label="Remove line"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          <div className="flex justify-between items-center p-3 rounded-lg bg-blue-50 border border-blue-200 text-xs">
            <span className="font-medium text-blue-900">Total GRN Cost Value:</span>
            <span className="font-bold text-base text-[#2563EB]">
              {formatCurrencyINR(totalInvoice)}
            </span>
          </div>

          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={submitting || !activeBranchId || isAllBranches || items.length === 0}
              className="bg-[#2563EB] hover:bg-blue-700"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                  Saving to Store...
                </>
              ) : (
                "Process GRN & Increment Store Stock"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
