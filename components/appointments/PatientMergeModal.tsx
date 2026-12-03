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
import { AlertTriangle, GitMerge, Loader2 } from "lucide-react";
import { toast } from "sonner";

interface PatientLite {
  id: string;
  uhid: string;
  fullName: string;
  phone: string;
  gender: string;
  age?: number | null;
}

interface PatientMergeModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onMerged?: () => void;
}

export function PatientMergeModal({ open, onOpenChange, onMerged }: PatientMergeModalProps) {
  const [query, setQuery] = React.useState("");
  const [patients, setPatients] = React.useState<PatientLite[]>([]);
  const [primaryId, setPrimaryId] = React.useState("");
  const [duplicateId, setDuplicateId] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    const url = query.trim()
      ? `/api/crm/patients?query=${encodeURIComponent(query.trim())}`
      : `/api/crm/patients`;
    fetch(url)
      .then((r) => r.json())
      .then((d) => {
        if (d.success && Array.isArray(d.patients)) {
          setPatients(d.patients);
        }
      })
      .catch(() => {});
  }, [open, query]);

  const handleMerge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!primaryId || !duplicateId || primaryId === duplicateId) {
      toast.error("Select two distinct patient records to merge.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/crm/patients/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          primaryPatientId: primaryId,
          duplicatePatientId: duplicateId,
          notes: notes.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to merge patient records.");
      }
      toast.success("Duplicate patient record merged cleanly.");
      if (onMerged) onMerged();
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Merge failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto p-5">
        <DialogHeader>
          <DialogTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <GitMerge className="h-4 w-4 text-blue-600" />
            <span>Merge Duplicate Patient Records</span>
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleMerge} className="space-y-3 pt-2 text-xs">
          <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              All appointments, OPD consultations, prescriptions, invoices, waitlist entries, and
              enquiries from the duplicate record will be reassigned to the primary UHID and logged
              in the immutable audit trail.
            </span>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Filter Patients</label>
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by phone, name, or UHID..."
              className="h-9 text-xs"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Primary Record (Keep) *
            </label>
            <select
              value={primaryId}
              onChange={(e) => setPrimaryId(e.target.value)}
              className="w-full h-9 rounded-md border border-slate-200 bg-white px-2 text-xs"
              required
            >
              <option value="">Select primary patient...</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName} ({p.uhid}) • {p.phone}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Duplicate Record (Archive &amp; Merge Into Primary) *
            </label>
            <select
              value={duplicateId}
              onChange={(e) => setDuplicateId(e.target.value)}
              className="w-full h-9 rounded-md border border-slate-200 bg-white px-2 text-xs"
              required
            >
              <option value="">Select duplicate patient...</option>
              {patients
                .filter((p) => p.id !== primaryId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName} ({p.uhid}) • {p.phone}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Merge Audit Notes</label>
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Verified same mobile & DOB with patient at reception"
              className="h-9 text-xs"
            />
          </div>

          <DialogFooter className="pt-2 border-t border-slate-100">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={submitting || !primaryId || !duplicateId}
              className="bg-[#2563EB] hover:bg-blue-700 text-xs gap-1"
            >
              {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <GitMerge className="h-3.5 w-3.5" />}
              <span>Merge Records</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
