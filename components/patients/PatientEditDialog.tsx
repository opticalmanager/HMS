"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { addAllergies, splitListText } from "@/lib/allergies";
import { cn } from "@/lib/utils";
import type { PatientRow } from "@/utils/patient-mapper";

export interface PatientEditPrefill {
  phone?: string;
  city?: string;
  address?: string;
  /** Added to the known entries, which always stay. */
  allergies?: string[];
  chronicConditions?: string[];
}

interface PatientEditDialogProps {
  /** The patient to edit. Null keeps the dialog closed. */
  patient: PatientRow | null;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
  prefill?: PatientEditPrefill;
}

function mergeConditions(known: string[], added: string[]): string[] {
  const result = [...known];
  for (const entry of added.map((c) => c.trim()).filter(Boolean)) {
    if (!result.some((c) => c.toLowerCase() === entry.toLowerCase())) result.push(entry);
  }
  return result;
}

export function PatientEditDialog({ patient, onClose, onSaved, prefill }: PatientEditDialogProps) {
  return (
    <Dialog open={Boolean(patient)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        {patient && (
          <PatientEditForm
            key={patient.id}
            patient={patient}
            onClose={onClose}
            onSaved={onSaved}
            prefill={prefill}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function PatientEditForm({
  patient,
  onClose,
  onSaved,
  prefill,
}: Omit<PatientEditDialogProps, "patient"> & { patient: PatientRow }) {
  const [form, setForm] = React.useState({
    fullName: patient.fullName || "",
    phone: prefill?.phone || patient.phone || "",
    age: patient.age ? String(patient.age) : "",
    gender: patient.gender || "",
    address: prefill?.address || patient.address || "",
    city: prefill?.city || patient.city || "",
    allergiesText: addAllergies(patient.allergies ?? [], prefill?.allergies ?? []).join(", "),
    conditionsText: mergeConditions(
      patient.chronicConditions ?? [],
      prefill?.chronicConditions ?? []
    ).join(", "),
  });
  const [isSaving, setIsSaving] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);

  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm((prev) => ({ ...prev, [key]: e.target.value })),
  });
  /** What Eva filled in is marked, so the change is easy to check. */
  const filled = (value: unknown) =>
    Boolean(Array.isArray(value) ? value.length : value) && "border-blue-400 bg-blue-50";

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    if (form.phone.trim() && form.phone.replace(/\D/g, "").length < 10) {
      setProblem("Enter a mobile number with 10 digits.");
      return;
    }
    setIsSaving(true);
    setProblem(null);
    try {
      const res = await fetch(`/api/crm/patients/${patient.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: form.fullName.trim(),
          phone: form.phone.trim() || undefined,
          gender: form.gender || undefined,
          age: Number(form.age) > 0 ? Number(form.age) : undefined,
          address: form.address.trim() || undefined,
          city: form.city.trim() || undefined,
          allergies: splitListText(form.allergiesText),
          chronicConditions: splitListText(form.conditionsText),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update patient profile");
      }
      onClose();
      await onSaved();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Failed to save profile");
    } finally {
      setIsSaving(false);
    }
  };

  const label = "font-semibold text-slate-700 block mb-1";
  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-base font-bold text-slate-900">Edit Patient Profile</DialogTitle>
        <DialogDescription className="text-xs text-slate-500">
          Update demographics, contact details, and allergies for {patient.fullName}
          {patient.uhid ? ` (${patient.uhid})` : ""}
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={handleSave} className="space-y-3 py-1 text-xs">
        <label className="block">
          <span className={label}>Full Name</span>
          <Input {...field("fullName")} required className="h-8 text-xs" />
        </label>
        <div className="grid grid-cols-3 gap-2">
          <label>
            <span className={label}>Mobile</span>
            <Input
              {...field("phone")}
              type="tel"
              className={cn("h-8 text-xs tabular-nums", filled(prefill?.phone))}
            />
          </label>
          <label>
            <span className={label}>Age</span>
            <Input {...field("age")} type="number" className="h-8 text-xs tabular-nums" />
          </label>
          <label>
            <span className={label}>Gender</span>
            <select
              value={form.gender}
              onChange={(e) => setForm((prev) => ({ ...prev, gender: e.target.value }))}
              className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs"
            >
              {!form.gender && <option value="">Not known</option>}
              <option value="male">Male</option>
              <option value="female">Female</option>
              <option value="other">Other</option>
            </select>
          </label>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <label className="col-span-2">
            <span className={label}>Address</span>
            <Input {...field("address")} className={cn("h-8 text-xs", filled(prefill?.address))} />
          </label>
          <label>
            <span className={label}>City</span>
            <Input {...field("city")} className={cn("h-8 text-xs", filled(prefill?.city))} />
          </label>
        </div>
        <label className="block">
          <span className={label}>Allergies (comma separated)</span>
          <Input
            {...field("allergiesText")}
            placeholder="e.g. Penicillin, Sulfa"
            className={cn("h-8 text-xs", filled(prefill?.allergies))}
          />
        </label>
        <label className="block">
          <span className={label}>Long-term conditions (comma separated)</span>
          <Input
            {...field("conditionsText")}
            placeholder="e.g. Diabetes, High blood pressure"
            className={cn("h-8 text-xs", filled(prefill?.chronicConditions))}
          />
        </label>
        {problem && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-rose-700 font-medium"
          >
            {problem}
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
          <Button type="button" variant="outline" size="sm" onClick={onClose} className="h-8 text-xs">
            Cancel
          </Button>
          <Button
            type="submit"
            size="sm"
            disabled={isSaving}
            className="h-8 bg-blue-600 hover:bg-blue-700 text-xs font-bold"
          >
            {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />}
            Save Changes
          </Button>
        </div>
      </form>
    </>
  );
}
