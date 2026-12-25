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
import type { InventoryItem } from "@/types/hms";
import { SlidersHorizontal, Loader2 } from "lucide-react";
import { handleEnterNavigation } from "@/utils/form-navigation";
import { toast } from "sonner";

interface StockAdjustmentModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedItem: InventoryItem | null;
  onSuccess?: () => void;
}

export function StockAdjustmentModal({
  open,
  onOpenChange,
  selectedItem,
  onSuccess,
}: StockAdjustmentModalProps) {
  const [deltaStr, setDeltaStr] = useState("-1");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem) return;

    const delta = parseInt(deltaStr, 10);
    if (Number.isNaN(delta) || delta === 0) {
      toast.error("Please enter a valid non-zero quantity adjustment (e.g. -1 or +2).");
      return;
    }

    if (!reason.trim()) {
      toast.error("Audit reason is required for stock adjustments.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/crm/inventory/adjust", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branchId: selectedItem.branchId,
          sku: selectedItem.sku,
          batchNumber: selectedItem.batchNumber,
          delta,
          reason: reason.trim(),
        }),
      });
      const json = (await response.json()) as {
        success?: boolean;
        error?: string;
        newQuantity?: number;
      };

      if (!response.ok || !json.success) {
        toast.error(json.error || "Failed to update stock quantity.");
        return;
      }

      toast.success(
        `Updated ${selectedItem.name} (${selectedItem.batchNumber}) to ${json.newQuantity} units.`
      );
      setReason("");
      onSuccess?.();
      onOpenChange(false);
    } catch {
      toast.error("Network error while adjusting optical stock.");
    } finally {
      setSubmitting(false);
    }
  };

  if (!selectedItem) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-bold">
            <SlidersHorizontal className="h-4 w-4 text-[#2563EB]" />
            Optical Stock Adjustment
          </DialogTitle>
        </DialogHeader>

        <form
          onSubmit={handleSubmit}
          onKeyDown={(e) => handleEnterNavigation(e)}
          className="space-y-4 py-2"
        >
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Item / Brand:</span>
              <span className="font-bold text-slate-900">{selectedItem.name}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Frame / Batch Code:</span>
              <span className="font-mono font-semibold text-slate-800">
                {selectedItem.batchNumber} ({selectedItem.sku})
              </span>
            </div>
            {selectedItem.branchName ? (
              <div className="flex justify-between">
                <span className="text-slate-500">Store Branch:</span>
                <span className="font-medium text-slate-800">{selectedItem.branchName}</span>
              </div>
            ) : null}
            <div className="flex justify-between">
              <span className="text-slate-500">Current Stock:</span>
              <span className="font-bold text-[#2563EB]">
                {selectedItem.quantityInStock} units
              </span>
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-slate-700 block mb-1">
              Adjustment Delta (use &minus; to deduct or + to add) *
            </label>
            <Input
              type="number"
              value={deltaStr}
              onChange={(e) => setDeltaStr(e.target.value)}
              placeholder="-1 or +2"
              className="text-sm font-mono font-bold"
              required
            />
            <p className="text-[11px] text-slate-400 mt-1">
              New stock level:{" "}
              <strong>
                {Math.max(0, selectedItem.quantityInStock + (parseInt(deltaStr, 10) || 0))} units
              </strong>
            </p>
          </div>

          <div>
            <label className="text-xs font-medium text-slate-700 block mb-1">
              Audit Reason *
            </label>
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Sold to patient, Physical stock count, Damaged frame"
              className="text-xs"
              required
            />
          </div>

          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              className="bg-[#2563EB] hover:bg-blue-700"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                  Saving...
                </>
              ) : (
                "Commit Stock Adjustment"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
