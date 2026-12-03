"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  PhoneIncoming,
  Clock,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Plus,
  CalendarPlus,
  Loader2,
  GitMerge,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

export interface EnquiryTicketRow {
  id: string;
  ticketNumber: string;
  branchId: string | null;
  branchName?: string | null;
  branchCode?: string | null;
  channel: string;
  patientName: string;
  phone: string;
  phoneE164?: string | null;
  preferredAppointmentTypeId?: string | null;
  appointmentTypeName?: string | null;
  preferredDate?: string | null;
  chiefComplaint?: string | null;
  referralSource?: string | null;
  referringDoctorName?: string | null;
  status: string;
  isAfterHours: boolean;
  isMissedCall: boolean;
  slaCallbackDueAt?: string | null;
  callbackCompletedAt?: string | null;
  createdAt: string;
}

export interface WaitlistRow {
  id: string;
  branchId: string;
  branchName?: string | null;
  branchCode?: string | null;
  patientId: string;
  patientName?: string | null;
  patientPhone?: string | null;
  patientUhid?: string | null;
  appointmentTypeName?: string | null;
  preferredDoctorName?: string | null;
  offeredDoctorName?: string | null;
  preferredDateStart: string;
  preferredDateEnd: string;
  preferredTimeWindow: string;
  priority: string;
  channel: string;
  status: string;
  offeredAppointmentDate?: string | null;
  offeredTimeSlot?: string | null;
  offerExpiresAt?: string | null;
  cascadeAttemptCount: number;
  createdAt: string;
}

interface EnquiriesWaitlistPanelProps {
  mode: "enquiries" | "waitlist";
  onBookFromEnquiry: (ticket: EnquiryTicketRow) => void;
  onOpenMergeModal: () => void;
  onAppointmentsChanged: () => void;
}

export function EnquiriesWaitlistPanel({
  mode,
  onBookFromEnquiry,
  onOpenMergeModal,
  onAppointmentsChanged,
}: EnquiriesWaitlistPanelProps) {
  const [branches, setBranches] = React.useState<
    Array<{ id: string; name: string; branchCode: string }>
  >([]);
  const [tickets, setTickets] = React.useState<EnquiryTicketRow[]>([]);
  const [waitlist, setWaitlist] = React.useState<WaitlistRow[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [sweeping, setSweeping] = React.useState(false);

  // New enquiry form
  const [showNewForm, setShowNewForm] = React.useState(false);
  const [enqForm, setEnqForm] = React.useState({
    branchId: "",
    channel: "PHONE_IVR",
    patientName: "",
    phone: "",
    preferredDate: new Date().toISOString().split("T")[0],
    chiefComplaint: "",
    referralSource: "PHONE",
    referringDoctorName: "",
    isMissedCall: false,
  });
  const [suggestedTypeLabel, setSuggestedTypeLabel] = React.useState<string | null>(null);
  const [suggestedTypeId, setSuggestedTypeId] = React.useState<string | null>(null);
  const [creatingEnq, setCreatingEnq] = React.useState(false);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    try {
      const [brRes, enqRes, wlRes] = await Promise.all([
        fetch("/api/crm/branches?activeOnly=true"),
        fetch("/api/crm/enquiries?limit=100"),
        fetch("/api/crm/waitlist?limit=100"),
      ]);
      const [brData, enqData, wlData] = await Promise.all([
        brRes.json().catch(() => ({})),
        enqRes.json().catch(() => ({})),
        wlRes.json().catch(() => ({})),
      ]);
      if (brData.success && Array.isArray(brData.branches)) {
        setBranches(brData.branches);
        if (brData.branches.length > 0 && !enqForm.branchId) {
          setEnqForm((prev) => ({ ...prev, branchId: brData.branches[0].id }));
        }
      }
      if (enqData.success && Array.isArray(enqData.tickets)) {
        setTickets(enqData.tickets);
      }
      if (wlData.success && Array.isArray(wlData.entries)) {
        setWaitlist(wlData.entries);
      }
    } finally {
      setLoading(false);
    }
  }, [enqForm.branchId]);

  React.useEffect(() => {
    const id = window.setTimeout(() => {
      void loadData();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadData]);

  const handleSuggestType = async () => {
    if (!enqForm.chiefComplaint.trim()) return;
    try {
      const res = await fetch("/api/crm/enquiries/suggest-type", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chiefComplaint: enqForm.chiefComplaint.trim(),
          branchId: enqForm.branchId || null,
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

  const handleCreateEnquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enqForm.patientName.trim() || enqForm.phone.replace(/\D/g, "").length < 10) {
      toast.error("Patient name and 10-digit mobile number are required.");
      return;
    }
    setCreatingEnq(true);
    try {
      const res = await fetch("/api/crm/enquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branchId: enqForm.branchId || null,
          channel: enqForm.channel,
          patientName: enqForm.patientName.trim(),
          phone: enqForm.phone.trim(),
          preferredAppointmentTypeId: suggestedTypeId,
          preferredDate: enqForm.preferredDate || null,
          chiefComplaint: enqForm.chiefComplaint.trim() || null,
          referralSource: enqForm.referralSource,
          referringDoctorName:
            enqForm.referralSource === "DOCTOR_REFERRAL"
              ? enqForm.referringDoctorName.trim()
              : null,
          isMissedCall: enqForm.isMissedCall,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to create enquiry ticket");
      }
      toast.success(`Enquiry ticket ${data.ticket.ticketNumber} created`);
      setShowNewForm(false);
      setEnqForm((prev) => ({
        ...prev,
        patientName: "",
        phone: "",
        chiefComplaint: "",
        referringDoctorName: "",
        isMissedCall: false,
      }));
      setSuggestedTypeId(null);
      setSuggestedTypeLabel(null);
      void loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to log enquiry");
    } finally {
      setCreatingEnq(false);
    }
  };

  const handleCompleteCallback = async (ticketId: string) => {
    try {
      const res = await fetch(`/api/crm/enquiries/${ticketId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markCallbackCompleted: true }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Update failed");
      toast.success("Callback marked completed");
      void loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update ticket");
    }
  };

  const handleConfirmWaitlist = async (waitlistId: string) => {
    try {
      const res = await fetch(`/api/crm/waitlist/${waitlistId}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ replyCode: "YES" }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Confirmation failed");
      toast.success("Waitlist offer confirmed & appointment locked!");
      onAppointmentsChanged();
      void loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not confirm waitlist slot");
    }
  };

  const handleCancelWaitlist = async (waitlistId: string) => {
    try {
      const res = await fetch(`/api/crm/waitlist/${waitlistId}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Cancellation failed");
      toast.success("Waitlist entry cancelled");
      void loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Cancel failed");
    }
  };

  const handleCascadeExpired = async () => {
    setSweeping(true);
    try {
      const res = await fetch("/api/crm/waitlist/cascade", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Cascade failed");
      toast.success(
        `Processed ${data.expiredCount ?? 0} expired offer(s), cascaded ${data.cascadedCount ?? 0} to next patient.`
      );
      void loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Waitlist cascade failed");
    } finally {
      setSweeping(false);
    }
  };

  const handleRunLifecycleSweep = async () => {
    setSweeping(true);
    try {
      const res = await fetch("/api/internal/lifecycle/sweep", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Sweep failed");
      const r = data.result || {};
      toast.success(
        `Sweep complete: ${r.preVisitFormsSent ?? 0} pre-visit, ${r.reminders48hSent ?? 0} 48h, ${r.reminders2hSent ?? 0} 2h, ${r.noShowsFlagged ?? 0} no-shows, ${r.waitlistOffersCascaded ?? 0} cascaded.`
      );
      onAppointmentsChanged();
      void loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lifecycle sweep failed (Admin/Owner only)");
    } finally {
      setSweeping(false);
    }
  };

  if (mode === "enquiries") {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <PhoneIncoming className="h-4 w-4 text-blue-600" />
              <span>Step 1: Omnichannel Enquiry Tickets &amp; Callback SLAs</span>
            </h2>
            <p className="text-[11px] text-slate-500">
              Every enquiry must have a CRM ticket. Missed IVR calls: 30m callback SLA; After-hours: auto-reply + 10:30 AM callback.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onOpenMergeModal}
              className="h-8 text-xs gap-1"
            >
              <GitMerge className="h-3.5 w-3.5 text-slate-600" />
              <span>Merge Duplicates</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void loadData()}
              className="h-8 text-xs gap-1"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => setShowNewForm((v) => !v)}
              className="h-8 text-xs bg-[#2563EB] hover:bg-blue-700 gap-1"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Log Enquiry Ticket</span>
            </Button>
          </div>
        </div>

        {showNewForm && (
          <form
            onSubmit={handleCreateEnquiry}
            className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs"
          >
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Channel</label>
                <select
                  value={enqForm.channel}
                  onChange={(e) => setEnqForm({ ...enqForm, channel: e.target.value })}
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
                  value={enqForm.branchId}
                  onChange={(e) => setEnqForm({ ...enqForm, branchId: e.target.value })}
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
                  value={enqForm.patientName}
                  onChange={(e) => setEnqForm({ ...enqForm, patientName: e.target.value })}
                  placeholder="Caller full name"
                  className="h-8 text-xs bg-white"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Mobile (+91) *
                </label>
                <Input
                  value={enqForm.phone}
                  onChange={(e) =>
                    setEnqForm({ ...enqForm, phone: e.target.value.replace(/\D/g, "").slice(0, 10) })
                  }
                  placeholder="10-digit mobile"
                  className="h-8 text-xs font-mono bg-white"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="sm:col-span-2 flex gap-2">
                <Input
                  value={enqForm.chiefComplaint}
                  onChange={(e) => setEnqForm({ ...enqForm, chiefComplaint: e.target.value })}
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
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enqForm.isMissedCall}
                    onChange={(e) => setEnqForm({ ...enqForm, isMissedCall: e.target.checked })}
                    className="h-3.5 w-3.5 rounded"
                  />
                  <span>Missed Call (30m SLA)</span>
                </label>
                <Button
                  type="submit"
                  size="sm"
                  disabled={creatingEnq}
                  className="h-8 text-xs bg-[#2563EB] hover:bg-blue-700 ml-auto"
                >
                  {creatingEnq ? "Saving..." : "Create Ticket"}
                </Button>
              </div>
            </div>
            {suggestedTypeLabel && (
              <div className="text-[11px] text-indigo-700 bg-indigo-50 border border-indigo-200 rounded px-2 py-1">
                Suggested SOP Appointment Type: <b>{suggestedTypeLabel}</b>
              </div>
            )}
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] text-slate-500 bg-slate-50">
                <th className="py-2 px-3">Ticket #</th>
                <th className="py-2 px-3">Channel &amp; Branch</th>
                <th className="py-2 px-3">Caller / Complaint</th>
                <th className="py-2 px-3">SLA / Callback</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tickets.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    No enquiry tickets recorded yet.
                  </td>
                </tr>
              ) : (
                tickets.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 font-mono font-semibold text-blue-700">
                      {t.ticketNumber}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline" className="text-[10px]">
                          {t.channel}
                        </Badge>
                        {t.branchCode && (
                          <Badge variant="outline" className="text-[10px] font-mono">
                            {t.branchCode}
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900">{t.patientName}</div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {t.phoneE164 || t.phone}
                        {t.chiefComplaint ? ` • ${t.chiefComplaint}` : ""}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-[11px]">
                      {t.isAfterHours && (
                        <Badge className="bg-purple-50 text-purple-800 border-purple-200 text-[10px] mr-1">
                          After Hours
                        </Badge>
                      )}
                      {t.isMissedCall && (
                        <Badge className="bg-rose-50 text-rose-800 border-rose-200 text-[10px] mr-1">
                          Missed Call
                        </Badge>
                      )}
                      {t.slaCallbackDueAt && !t.callbackCompletedAt && (
                        <div className="text-slate-600 font-mono mt-0.5">
                          Due: {new Date(t.slaCallbackDueAt).toLocaleString()}
                        </div>
                      )}
                      {t.callbackCompletedAt && (
                        <span className="text-emerald-700 font-medium">Callback Done</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <Badge
                        variant="outline"
                        className={
                          t.status === "CONVERTED"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : t.status === "CALLBACK_DUE"
                            ? "bg-rose-50 text-rose-700 border-rose-200"
                            : "bg-slate-50 text-slate-700"
                        }
                      >
                        {t.status}
                      </Badge>
                    </td>
                    <td className="py-2.5 px-3 text-right space-x-1.5 whitespace-nowrap">
                      {t.status !== "CONVERTED" && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => onBookFromEnquiry(t)}
                          className="h-7 text-[11px] bg-[#2563EB] hover:bg-blue-700 gap-1"
                        >
                          <CalendarPlus className="h-3 w-3" /> Book
                        </Button>
                      )}
                      {t.status === "CALLBACK_DUE" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => handleCompleteCallback(t.id)}
                          className="h-7 text-[11px]"
                        >
                          Callback Done
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Clock className="h-4 w-4 text-amber-600" />
            <span>Waitlist Auto-Cascade &amp; 14-Step Lifecycle Engine</span>
          </h2>
          <p className="text-[11px] text-slate-500">
            Cancelled &amp; no-show slots auto-offer within 5 min; patients have 2 hrs (&quot;reply YES&quot;) before auto-cascading to next patient.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={sweeping}
            onClick={handleCascadeExpired}
            className="h-8 text-xs gap-1"
          >
            {sweeping ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            <span>Cascade Expired Offers</span>
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={sweeping}
            onClick={handleRunLifecycleSweep}
            className="h-8 text-xs bg-[#2563EB] hover:bg-blue-700 gap-1"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Run Lifecycle Sweep</span>
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 text-[11px] text-slate-500 bg-slate-50">
              <th className="py-2 px-3">Patient</th>
              <th className="py-2 px-3">Branch &amp; Type</th>
              <th className="py-2 px-3">Preferred Window</th>
              <th className="py-2 px-3">Offered Slot (2h Window)</th>
              <th className="py-2 px-3">Status</th>
              <th className="py-2 px-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {waitlist.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-400">
                  No waitlist entries found. Add patients from the booking modal when slots are full.
                </td>
              </tr>
            ) : (
              waitlist.map((w) => (
                <tr key={w.id} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-3">
                    <div className="font-semibold text-slate-900">{w.patientName || "Patient"}</div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      {w.patientUhid} • {w.patientPhone}
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline" className="text-[10px] font-mono">
                        {w.branchCode}
                      </Badge>
                      <Badge variant="outline" className="text-[10px] capitalize">
                        {w.priority}
                      </Badge>
                    </div>
                    <div className="text-[11px] text-slate-600 mt-0.5">
                      {w.appointmentTypeName || "Any Type"}
                      {w.preferredDoctorName ? ` • ${w.preferredDoctorName}` : ""}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px]">
                    <div>
                      {w.preferredDateStart} &rarr; {w.preferredDateEnd}
                    </div>
                    <div className="text-slate-500">{w.preferredTimeWindow}</div>
                  </td>
                  <td className="py-2.5 px-3 text-[11px]">
                    {w.offeredAppointmentDate ? (
                      <div>
                        <span className="font-semibold text-blue-800">
                          {w.offeredAppointmentDate} @ {w.offeredTimeSlot}
                        </span>
                        {w.offeredDoctorName && (
                          <div className="text-slate-500">{w.offeredDoctorName}</div>
                        )}
                        {w.offerExpiresAt && (
                          <div className="text-amber-700 font-mono">
                            Expires: {new Date(w.offerExpiresAt).toLocaleTimeString()}
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="text-slate-400">Awaiting open slot</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3">
                    <Badge
                      variant="outline"
                      className={
                        w.status === "CONFIRMED"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : w.status === "OFFERED"
                          ? "bg-amber-50 text-amber-800 border-amber-300"
                          : w.status === "EXPIRED"
                          ? "bg-rose-50 text-rose-700 border-rose-200"
                          : "bg-blue-50 text-blue-700 border-blue-200"
                      }
                    >
                      {w.status}
                    </Badge>
                  </td>
                  <td className="py-2.5 px-3 text-right space-x-1.5 whitespace-nowrap">
                    {w.status === "OFFERED" && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handleConfirmWaitlist(w.id)}
                        className="h-7 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
                      >
                        <CheckCircle2 className="h-3 w-3" /> Confirm YES
                      </Button>
                    )}
                    {(w.status === "WAITING" || w.status === "OFFERED") && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => handleCancelWaitlist(w.id)}
                        className="h-7 text-[11px] text-rose-600 hover:bg-rose-50"
                      >
                        <XCircle className="h-3 w-3" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
