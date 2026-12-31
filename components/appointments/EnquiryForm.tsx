"use client";

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { getLocalDateStr } from "@/utils/appointment-time";

interface EnquiryFormProps {
  branches: Array<{ id: string; name: string; branchCode: string }>;
  defaultBranchId?: string | null;
  onCreated: () => void;
  /** What Eva heard. Whatever is left out stays empty. */
  seed?: {
    patientName?: string;
    phone?: string;
    chiefComplaint?: string;
    preferredDate?: string;
    channel?: string;
  };
  isInDialog?: boolean;
}

/** The form that logs an enquiry ticket, on the Enquiries tab and when Eva opens it. */
export function EnquiryForm({
  branches,
  defaultBranchId,
  onCreated,
  seed,
  isInDialog,
}: EnquiryFormProps) {
  const [form, setForm] = React.useState({
    branchId: "",
    channel: seed?.channel ?? "PHONE_IVR",
    patientName: seed?.patientName ?? "",
    phone: (seed?.phone ?? "").replace(/\D/g, "").slice(-10),
    preferredDate: seed ? seed.preferredDate ?? "" : getLocalDateStr(),
    chiefComplaint: seed?.chiefComplaint ?? "",
    referralSource: "PHONE",
    referringDoctorName: "",
    isMissedCall: false,
  });
  const [suggestedTypeLabel, setSuggestedTypeLabel] = React.useState<string | null>(null);
  const [suggestedTypeId, setSuggestedTypeId] = React.useState<string | null>(null);
  const [isSaving, setIsSaving] = React.useState(false);
  const branchId =
    form.branchId ||
    branches.find((b) => b.id === defaultBranchId)?.id ||
    branches[0]?.id ||
    "";
  const missing = (value: string) => seed && !value.trim() && "border-amber-400 bg-amber-50";

  const handleSuggestType = async () => {
    if (!form.chiefComplaint.trim()) return;
    try {
      const res = await fetch("/api/crm/enquiries/suggest-type", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chiefComplaint: form.chiefComplaint.trim(),
          branchId: branchId || null,
        }),
      });
      const data = await res.json();
      if (data.success && data.suggestions?.length > 0) {
        const best = data.suggestions[0];
        setSuggestedTypeId(best.appointmentType.id);
        setSuggestedTypeLabel(`${best.appointmentType.name} (${best.appointmentType.durationMinutes}m)`);
      }
    } catch {
      // ignore
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.patientName.trim() || form.phone.replace(/\D/g, "").length < 10) {
      toast.error("Patient name and 10-digit mobile number are required.");
      return;
    }
    setIsSaving(true);
    try {
      const res = await fetch("/api/crm/enquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branchId: branchId || null,
          channel: form.channel,
          patientName: form.patientName.trim(),
          phone: form.phone.trim(),
          preferredAppointmentTypeId: suggestedTypeId,
          preferredDate: form.preferredDate || null,
          chiefComplaint: form.chiefComplaint.trim() || null,
          referralSource: form.referralSource,
          referringDoctorName:
            form.referralSource === "DOCTOR_REFERRAL"
              ? form.referringDoctorName.trim()
              : null,
          isMissedCall: form.isMissedCall,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to create enquiry ticket");
      }
      toast.success(`Enquiry ticket ${data.ticket.ticketNumber} created`);
      setForm((prev) => ({
        ...prev,
        patientName: "",
        phone: "",
        chiefComplaint: "",
        referringDoctorName: "",
        isMissedCall: false,
      }));
      setSuggestedTypeId(null);
      setSuggestedTypeLabel(null);
      onCreated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to log enquiry");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className={cn(
        "space-y-2.5 text-xs",
        !isInDialog && "p-3 rounded-xl bg-slate-50 border border-slate-200"
      )}
    >
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
        <div>
          <label className="block text-[11px] font-semibold text-slate-700 mb-1">Channel</label>
          <select
            value={form.channel}
            onChange={(e) => setForm({ ...form, channel: e.target.value })}
            className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs"
          >
            <option value="PHONE_IVR">Phone / IVR</option>
            <option value="WALK_IN">Walk-in</option>
            <option value="WHATSAPP">WhatsApp Business</option>
            <option value="WEBSITE">Website Form</option>
            <option value="GOOGLE">Google Business</option>
            <option value="JUSTDIAL">JustDial</option>
            <option value="SOCIAL_MEDIA">Social Media DM</option>
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-700 mb-1">Branch</label>
          <select
            value={branchId}
            onChange={(e) => setForm({ ...form, branchId: e.target.value })}
            className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs"
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.branchCode} — {b.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
            Patient Name *
          </label>
          <Input
            value={form.patientName}
            onChange={(e) => setForm({ ...form, patientName: e.target.value })}
            placeholder="Caller full name"
            className={cn("h-8 text-xs bg-white", missing(form.patientName))}
            required
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
            Mobile (+91) *
          </label>
          <Input
            value={form.phone}
            onChange={(e) =>
              setForm({ ...form, phone: e.target.value.replace(/\D/g, "").slice(0, 10) })
            }
            placeholder="10-digit mobile"
            className={cn("h-8 text-xs font-mono bg-white", missing(form.phone))}
            required
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 sm:items-end">
        <label>
          <span className="block text-[11px] font-semibold text-slate-700 mb-1">Preferred Date</span>
          <Input
            type="date"
            value={form.preferredDate}
            onChange={(e) => setForm({ ...form, preferredDate: e.target.value })}
            className="h-8 text-xs bg-white"
          />
        </label>
        <div className="sm:col-span-3 flex gap-2">
          <Input
            value={form.chiefComplaint}
            onChange={(e) => setForm({ ...form, chiefComplaint: e.target.value })}
            placeholder="Reason / chief complaint (e.g. scleral lens for keratoconus)"
            className="h-8 text-xs bg-white flex-1"
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleSuggestType}
            className="h-8 text-[11px] bg-white shrink-0"
          >
            Suggest Type
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <label className="flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={form.isMissedCall}
            onChange={(e) => setForm({ ...form, isMissedCall: e.target.checked })}
            className="h-3.5 w-3.5 rounded"
          />
          <span>Missed Call (30m SLA)</span>
        </label>
        <Button
          type="submit"
          size="sm"
          disabled={isSaving}
          className="h-8 text-xs bg-[#2563EB] hover:bg-blue-700 ml-auto"
        >
          {isSaving ? "Saving..." : "Create Ticket"}
        </Button>
      </div>
      {suggestedTypeLabel && (
        <div className="text-[11px] text-indigo-700 bg-indigo-50 border border-indigo-200 rounded px-2 py-1">
          Suggested SOP Appointment Type: <b>{suggestedTypeLabel}</b>
        </div>
      )}
    </form>
  );
}
