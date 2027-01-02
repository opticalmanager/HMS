"use client";

import * as React from "react";
import Link from "next/link";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Activity,
  AlertTriangle,
  Calendar,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  Loader2,
  MapPin,
  Phone,
  Pill,
  Stethoscope,
  User,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { OPD_WORKUP_META, type OpdWorkupReason } from "@/lib/validations/opd-workup";
import { buildStructuredWorkupSections } from "@/lib/opd-workup-format";
import type { PrintableWorkupSection } from "@/components/print/PrintoutEngine";
import type {
  PatientAppointmentRecord,
  PatientPrescriptionRecord,
  PatientWorkupRecord,
} from "@/components/patients/PatientDocumentModal";
import type { Appointment, Patient } from "@/types/hms";

export interface PatientCarePlanSummary {
  id: string;
  planName?: string | null;
  department?: string | null;
  diagnosis?: string | null;
  status: string;
  totalSessions?: number | null;
  completedSessions?: number | null;
  startDate?: string | null;
  endDate?: string | null;
  notes?: string | null;
  therapiesJson?: Array<{
    therapyName?: string;
    frequency?: string;
    duration?: string;
    instructions?: string;
  }> | null;
}

interface PatientProfileApiPatient {
  id: string;
  uhid?: string | null;
  fullName?: string | null;
  gender?: string | null;
  age?: number | null;
  dateOfBirth?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  permanentAddress?: string | null;
  city?: string | null;
  bloodGroup?: string | null;
  allergies?: string[] | null;
  chronicConditions?: string[] | null;
}

interface OpdPatientFullProfileModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  patientId: string | null;
  initialPatient?: Patient | null;
  initialAppointment?: Appointment | null;
}

function renderHistorySections(sections: PrintableWorkupSection[]) {
  if (sections.length === 0) return null;
  return (
    <div className="space-y-3">
      {sections.map((sec) => (
        <div key={sec.id} className="space-y-1.5">
          <div className="text-[11px] font-bold uppercase tracking-wide text-slate-700 border-b border-slate-200 pb-0.5">
            {sec.title}
          </div>
          {sec.kind === "table" && sec.columns && sec.rows && sec.rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse border border-slate-200 text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-800">
                    {sec.columns.map((col, idx) => (
                      <th
                        key={idx}
                        className="border border-slate-200 px-2 py-1 text-left font-semibold"
                      >
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sec.rows.map((row, rIdx) => (
                    <tr key={rIdx} className="border-b border-slate-100 last:border-b-0">
                      {row.map((cell, cIdx) => (
                        <td
                          key={cIdx}
                          className={cn(
                            "border border-slate-200 px-2 py-1 align-top",
                            cIdx === 0
                              ? "font-semibold text-slate-900 bg-slate-50/60"
                              : "text-slate-700 tabular-nums"
                          )}
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {sec.kind === "kv" && sec.items && sec.items.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {sec.items.map((item) => (
                <div
                  key={item.id}
                  className={cn(
                    "rounded-md bg-slate-50 border border-slate-200/80 px-2.5 py-1.5",
                    item.value.length > 60 && "sm:col-span-2"
                  )}
                >
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">
                    {item.label}
                  </span>
                  <span className="text-slate-900 font-medium whitespace-pre-line break-words">
                    {item.value}
                  </span>
                </div>
              ))}
            </div>
          )}
          {sec.kind === "text" && sec.text && (
            <p className="text-xs text-slate-800 bg-slate-50 border border-slate-200/80 rounded-md px-2.5 py-2 whitespace-pre-line leading-relaxed">
              {sec.text}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

export function OpdPatientFullProfileModal({
  open,
  onOpenChange,
  patientId,
  initialPatient,
  initialAppointment,
}: OpdPatientFullProfileModalProps) {
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [patient, setPatient] = React.useState<PatientProfileApiPatient | null>(null);
  const [appointments, setAppointments] = React.useState<PatientAppointmentRecord[]>([]);
  const [workups, setWorkups] = React.useState<PatientWorkupRecord[]>([]);
  const [prescriptions, setPrescriptions] = React.useState<PatientPrescriptionRecord[]>([]);
  const [carePlans, setCarePlans] = React.useState<PatientCarePlanSummary[]>([]);
  const [activeTab, setActiveTab] = React.useState<
    "forms" | "medications" | "therapies" | "visits"
  >("forms");
  const [expandedWorkups, setExpandedWorkups] = React.useState<Record<string, boolean>>({});

  React.useEffect(() => {
    if (!open || !patientId) return;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(patientId)) {
      return;
    }

    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setLoading(true);
      setError(null);
    });

    Promise.all([
      fetch(`/api/crm/patients/${encodeURIComponent(patientId)}?include=records`, {
        cache: "no-store",
      }).then((r) => r.json().catch(() => ({}))),
      fetch(`/api/crm/care-plans?patientId=${encodeURIComponent(patientId)}&limit=50`, {
        cache: "no-store",
      }).then((r) => r.json().catch(() => ({}))),
    ])
      .then(([patJson, careJson]) => {
        if (cancelled) return;
        if (!patJson?.success) {
          setError(patJson?.error || "Failed to load patient history.");
          return;
        }
        setPatient(patJson.patient || null);
        setAppointments(Array.isArray(patJson.appointments) ? patJson.appointments : []);
        const nextWorkups: PatientWorkupRecord[] = Array.isArray(patJson.opdConsultations)
          ? patJson.opdConsultations
          : [];
        setWorkups(nextWorkups);
        setPrescriptions(Array.isArray(patJson.prescriptions) ? patJson.prescriptions : []);
        setCarePlans(
          careJson?.success && Array.isArray(careJson.carePlans) ? careJson.carePlans : []
        );

        const initialExpanded: Record<string, boolean> = {};
        nextWorkups.slice(0, 3).forEach((w) => {
          initialExpanded[w.id] = true;
        });
        setExpandedWorkups(initialExpanded);
      })
      .catch(() => {
        if (!cancelled) setError("Network error while loading patient medical history.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, patientId]);

  const displayName =
    patient?.fullName || initialPatient?.fullName || initialAppointment?.patientName || "Patient";
  const displayMrd =
    patient?.uhid || initialPatient?.uhid || initialAppointment?.patientUhid || "—";
  const displayPhone =
    patient?.phone || initialPatient?.phone || initialAppointment?.patientPhone || "—";
  const displayAge = patient?.age ?? initialPatient?.age ?? initialAppointment?.patientAge;
  const displayGender = patient?.gender || initialPatient?.gender;
  const displayAddress = patient?.address || initialPatient?.address || "";
  const displayPermAddress = patient?.permanentAddress || "";
  const allergies = (patient?.allergies || initialPatient?.allergies || []).filter(Boolean);

  const consultationTherapies = React.useMemo(() => {
    const out: Array<{
      date: string;
      formLabel: string;
      therapyName: string;
      frequency?: string;
      duration?: string;
      instructions?: string;
    }> = [];
    for (const w of workups) {
      const json = (w.workupDataJson || {}) as Record<string, unknown>;
      const list = Array.isArray(json.therapies) ? json.therapies : [];
      for (const item of list) {
        if (item && typeof item === "object") {
          const obj = item as Record<string, unknown>;
          const name = typeof obj.therapyName === "string" ? obj.therapyName.trim() : "";
          if (name) {
            out.push({
              date: w.consultationDate,
              formLabel: OPD_WORKUP_META[w.workupReason]?.shortLabel || w.workupReason,
              therapyName: name,
              frequency: typeof obj.frequency === "string" ? obj.frequency : undefined,
              duration: typeof obj.duration === "string" ? obj.duration : undefined,
              instructions: typeof obj.instructions === "string" ? obj.instructions : undefined,
            });
          }
        }
      }
    }
    return out;
  }, [workups]);

  const therapyAppointments = React.useMemo(
    () =>
      appointments.filter(
        (a) =>
          Boolean(a.seriesId) ||
          /therapy|orthoptic|amblyopia|vision_therapy/i.test(a.department || "")
      ),
    [appointments]
  );

  const toggleWorkupExpand = (id: string) => {
    setExpandedWorkups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const expandAllWorkups = () => {
    const all: Record<string, boolean> = {};
    for (const w of workups) all[w.id] = true;
    setExpandedWorkups(all);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl w-[95vw] max-h-[90vh] flex flex-col overflow-hidden p-0">
        <DialogHeader className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/90 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3 pr-6">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <User className="h-4 w-4 text-blue-600 shrink-0" />
                <DialogTitle className="text-base font-bold text-slate-900 uppercase">
                  {displayName}
                </DialogTitle>
                <Badge
                  variant="outline"
                  className="font-mono text-[11px] bg-blue-50 text-blue-700 border-blue-200"
                >
                  {displayMrd}
                </Badge>
                {displayAge && displayAge > 0 && (
                  <Badge variant="outline" className="text-[11px] bg-white text-slate-700">
                    {displayAge}y{displayGender ? ` / ${displayGender}` : ""}
                  </Badge>
                )}
                {patient?.bloodGroup && (
                  <Badge className="text-[11px] bg-rose-50 text-rose-700 border border-rose-200">
                    {patient.bloodGroup}
                  </Badge>
                )}
              </div>
              <DialogDescription className="text-xs text-slate-600 mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="inline-flex items-center gap-1">
                  <Phone className="h-3 w-3 text-slate-400" />
                  {displayPhone}
                </span>
                {(displayAddress || patient?.city) && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3 text-slate-400" />
                    {displayAddress || patient?.city}
                    {displayPermAddress && displayPermAddress !== displayAddress
                      ? ` (Perm: ${displayPermAddress})`
                      : ""}
                  </span>
                )}
              </DialogDescription>
            </div>

            {patientId && (
              <Button variant="outline" size="sm" asChild className="h-8 text-xs gap-1.5">
                <Link href={`/patients/${patientId}`} target="_blank">
                  <ExternalLink className="h-3.5 w-3.5 text-blue-600" />
                  Open Full Page
                </Link>
              </Button>
            )}
          </div>

          {allergies.length > 0 && (
            <div className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs text-rose-900 flex items-center gap-2">
              <AlertTriangle className="h-3.5 w-3.5 text-rose-600 shrink-0" />
              <span className="font-bold">Known Allergies:</span>
              <span>{allergies.join(", ")}</span>
            </div>
          )}

          {/* Profile Navigation Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 pt-2">
            {(
              [
                { id: "forms", label: `All Filled Forms & History (${workups.length})`, icon: FileText },
                { id: "medications", label: `Medications / Rx (${prescriptions.length})`, icon: Pill },
                {
                  id: "therapies",
                  label: `Therapy History (${carePlans.length + consultationTherapies.length})`,
                  icon: Activity,
                },
                { id: "visits", label: `All Visits (${appointments.length})`, icon: Calendar },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer",
                    isActive
                      ? "bg-blue-600 text-white border-blue-600 shadow-2xs"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto p-5 bg-slate-50/50 space-y-4">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
              <span>Loading complete medical history &amp; past forms...</span>
            </div>
          ) : error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700 font-medium">
              {error}
            </div>
          ) : (
            <>
              {activeTab === "forms" && (
                <div className="space-y-3">
                  {workups.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
                      No past or current OPD consultation forms recorded for this patient yet.
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-600">
                          Showing {workups.length} filled OPD consultation form{workups.length > 1 ? "s" : ""} (newest first)
                        </span>
                        <div className="flex items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={expandAllWorkups}
                            className="font-semibold text-blue-600 hover:underline cursor-pointer"
                          >
                            Expand All
                          </button>
                          <span className="text-slate-300">|</span>
                          <button
                            type="button"
                            onClick={() => setExpandedWorkups({})}
                            className="font-semibold text-slate-500 hover:underline cursor-pointer"
                          >
                            Collapse All
                          </button>
                        </div>
                      </div>

                      {workups.map((w) => {
                        const meta = OPD_WORKUP_META[w.workupReason as OpdWorkupReason];
                        const isExpanded = Boolean(expandedWorkups[w.id]);
                        const structuredSections = buildStructuredWorkupSections(
                          w.workupReason,
                          w.workupDataJson || {}
                        );
                        return (
                          <div
                            key={w.id}
                            className="rounded-xl border border-slate-200 bg-white shadow-2xs overflow-hidden"
                          >
                            <button
                              type="button"
                              onClick={() => toggleWorkupExpand(w.id)}
                              className="w-full px-4 py-3 flex items-center justify-between gap-3 bg-slate-50/70 hover:bg-slate-100/70 transition-colors text-left cursor-pointer"
                            >
                              <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
                                {isExpanded ? (
                                  <ChevronDown className="h-4 w-4 text-blue-600 shrink-0" />
                                ) : (
                                  <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
                                )}
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    "text-[11px] font-semibold",
                                    meta?.badgeColor || "bg-blue-50 text-blue-700 border-blue-200"
                                  )}
                                >
                                  {meta?.label || w.workupReason}
                                </Badge>
                                <span className="text-xs font-bold text-slate-900 tabular-nums">
                                  {w.consultationDate}
                                </span>
                                {w.doctorName && (
                                  <span className="text-xs text-slate-600 inline-flex items-center gap-1">
                                    <Stethoscope className="h-3 w-3 text-slate-400" />
                                    {w.doctorName}
                                  </span>
                                )}
                                {w.consultationNumber && (
                                  <span className="text-[11px] font-mono text-slate-400">
                                    {w.consultationNumber}
                                  </span>
                                )}
                              </div>
                              <Badge
                                variant="outline"
                                className={cn(
                                  "text-[10px] shrink-0",
                                  w.status === "FINALIZED"
                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                    : "bg-amber-50 text-amber-700 border-amber-200"
                                )}
                              >
                                {w.status === "FINALIZED" ? "Saved & Finalized" : "Draft"}
                              </Badge>
                            </button>

                            {isExpanded && (
                              <div className="p-4 border-t border-slate-200 space-y-3">
                                {structuredSections.length > 0 ? (
                                  renderHistorySections(structuredSections)
                                ) : (
                                  <div className="space-y-2 text-xs text-slate-700">
                                    {(w.chiefComplaints || []).length > 0 && (
                                      <div>
                                        <span className="font-bold text-slate-900">Chief Complaints: </span>
                                        {w.chiefComplaints!.join(", ")}
                                      </div>
                                    )}
                                    {w.historyOfPresentIllness && (
                                      <div>
                                        <span className="font-bold text-slate-900">History: </span>
                                        {w.historyOfPresentIllness}
                                      </div>
                                    )}
                                    {w.physicalExamination && (
                                      <div>
                                        <span className="font-bold text-slate-900">Examination: </span>
                                        {w.physicalExamination}
                                      </div>
                                    )}
                                    {w.advice && (
                                      <div>
                                        <span className="font-bold text-slate-900">Advice: </span>
                                        {w.advice}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </>
                  )}
                </div>
              )}

              {activeTab === "medications" && (
                <div className="space-y-3">
                  {prescriptions.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
                      No past prescriptions recorded for this patient.
                    </div>
                  ) : (
                    prescriptions.map((rx) => (
                      <div
                        key={rx.id}
                        className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5 shadow-2xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                          <div className="flex items-center gap-2 text-xs">
                            <Pill className="h-3.5 w-3.5 text-blue-600" />
                            <span className="font-bold text-slate-900">
                              {new Date(rx.createdAt).toLocaleDateString("en-IN")}
                            </span>
                            {rx.doctorName && (
                              <span className="text-slate-600">· {rx.doctorName}</span>
                            )}
                            {rx.diagnosis && (
                              <Badge variant="outline" className="text-[10px] bg-blue-50 text-blue-700">
                                {rx.diagnosis}
                              </Badge>
                            )}
                          </div>
                          <Badge variant="outline" className="text-[10px]">
                            {rx.status}
                          </Badge>
                        </div>

                        {rx.chiefComplaint && (
                          <div className="text-xs text-slate-700">
                            <span className="font-semibold text-slate-900">C/O: </span>
                            {rx.chiefComplaint}
                          </div>
                        )}

                        {Array.isArray(rx.itemsJson) && rx.itemsJson.length > 0 && (
                          <table className="w-full border-collapse border border-slate-200 text-xs">
                            <thead>
                              <tr className="bg-slate-50 border-b border-slate-200 text-slate-700">
                                <th className="border border-slate-200 px-2 py-1 text-left">Medicine</th>
                                <th className="border border-slate-200 px-2 py-1 text-left">Dose</th>
                                <th className="border border-slate-200 px-2 py-1 text-left">Frequency</th>
                                <th className="border border-slate-200 px-2 py-1 text-left">Duration</th>
                                <th className="border border-slate-200 px-2 py-1 text-left">Instructions</th>
                              </tr>
                            </thead>
                            <tbody>
                              {rx.itemsJson.map((item, idx) => (
                                <tr key={idx} className="border-b border-slate-100 last:border-b-0">
                                  <td className="border border-slate-200 px-2 py-1 font-semibold text-slate-900">
                                    {item.brandName || "Medicine"}
                                    {item.genericName ? (
                                      <span className="block text-[10px] font-normal text-slate-500">
                                        {item.genericName}
                                      </span>
                                    ) : null}
                                  </td>
                                  <td className="border border-slate-200 px-2 py-1">{item.dosage || "—"}</td>
                                  <td className="border border-slate-200 px-2 py-1">{item.frequency || "—"}</td>
                                  <td className="border border-slate-200 px-2 py-1">
                                    {item.durationDays ? `${item.durationDays} days` : "—"}
                                  </td>
                                  <td className="border border-slate-200 px-2 py-1">{item.instructions || "—"}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeTab === "therapies" && (
                <div className="space-y-3">
                  {carePlans.length === 0 &&
                  consultationTherapies.length === 0 &&
                  therapyAppointments.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
                      No vision therapy plans or therapy sessions recorded for this patient.
                    </div>
                  ) : (
                    <>
                      {carePlans.map((plan) => (
                        <div
                          key={plan.id}
                          className="rounded-xl border border-slate-200 bg-white p-4 space-y-2 shadow-2xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="font-bold text-sm text-slate-900">
                              {plan.planName || "Vision Therapy Care Plan"}
                            </div>
                            <div className="flex items-center gap-2">
                              {typeof plan.totalSessions === "number" && plan.totalSessions > 0 && (
                                <Badge variant="outline" className="text-[11px] font-mono">
                                  {plan.completedSessions ?? 0} / {plan.totalSessions} sessions
                                </Badge>
                              )}
                              <Badge className="text-[10px] bg-blue-50 text-blue-700 border border-blue-200">
                                {plan.status}
                              </Badge>
                            </div>
                          </div>
                          {plan.diagnosis && (
                            <div className="text-xs text-slate-700">
                              <span className="font-semibold">Diagnosis:</span> {plan.diagnosis}
                            </div>
                          )}
                          {Array.isArray(plan.therapiesJson) && plan.therapiesJson.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {plan.therapiesJson.map((th, idx) => (
                                <span
                                  key={idx}
                                  className="rounded-md bg-slate-50 border border-slate-200 px-2 py-1 text-xs text-slate-800"
                                >
                                  <span className="font-semibold">{th.therapyName}</span>
                                  {th.frequency ? ` · ${th.frequency}` : ""}
                                  {th.duration ? ` · ${th.duration}` : ""}
                                </span>
                              ))}
                            </div>
                          )}
                          {plan.notes && (
                            <p className="text-xs text-slate-600 whitespace-pre-line">{plan.notes}</p>
                          )}
                        </div>
                      ))}

                      {consultationTherapies.length > 0 && (
                        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2 shadow-2xs">
                          <div className="font-bold text-xs uppercase tracking-wide text-slate-700">
                            Therapies Prescribed in Consultations
                          </div>
                          <div className="space-y-1.5">
                            {consultationTherapies.map((th, idx) => (
                              <div
                                key={idx}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 border border-slate-200/80 px-3 py-1.5 text-xs"
                              >
                                <div>
                                  <span className="font-semibold text-slate-900">{th.therapyName}</span>
                                  {(th.frequency || th.duration || th.instructions) && (
                                    <span className="text-slate-600 ml-2">
                                      {[th.frequency, th.duration, th.instructions]
                                        .filter(Boolean)
                                        .join(" · ")}
                                    </span>
                                  )}
                                </div>
                                <span className="text-[11px] text-slate-500">
                                  {th.date} ({th.formLabel})
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {therapyAppointments.length > 0 && (
                        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2 shadow-2xs">
                          <div className="font-bold text-xs uppercase tracking-wide text-slate-700">
                            Therapy Session Appointments
                          </div>
                          <div className="space-y-1.5">
                            {therapyAppointments.map((a) => (
                              <div
                                key={a.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 border border-slate-200/80 px-3 py-1.5 text-xs"
                              >
                                <span className="font-medium text-slate-900">
                                  {a.appointmentDate} · {a.timeSlot} — {a.department}
                                  {a.sessionNumber && a.totalSessions
                                    ? ` (Session ${a.sessionNumber}/${a.totalSessions})`
                                    : ""}
                                </span>
                                <Badge variant="outline" className="text-[10px]">
                                  {a.status}
                                </Badge>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {activeTab === "visits" && (
                <div className="space-y-2.5">
                  {appointments.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
                      No appointments recorded for this patient.
                    </div>
                  ) : (
                    appointments.map((a) => (
                      <div
                        key={a.id}
                        className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-1.5 shadow-2xs text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 font-bold text-slate-900">
                            <Calendar className="h-3.5 w-3.5 text-blue-600" />
                            <span>
                              {a.appointmentDate} · {a.timeSlot}
                            </span>
                            {a.tokenNumber && (
                              <span className="font-mono text-[11px] bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded border border-blue-200">
                                #{a.tokenNumber}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            {a.branchName && (
                              <Badge variant="outline" className="text-[10px]">
                                {a.branchName}
                              </Badge>
                            )}
                            <Badge variant="outline" className="text-[10px] capitalize">
                              {a.status}
                            </Badge>
                          </div>
                        </div>
                        <div className="text-slate-600">
                          {a.doctorName ? `${a.doctorName} · ` : ""}
                          {a.department}
                        </div>
                        {a.chiefComplaints && (
                          <div className="text-slate-800">
                            <span className="font-semibold">Complaints:</span> {a.chiefComplaints}
                          </div>
                        )}
                        {a.diagnosisSummary && (
                          <div className="text-slate-800">
                            <span className="font-semibold">Diagnosis:</span> {a.diagnosisSummary}
                          </div>
                        )}
                        {a.treatmentPlan && (
                          <div className="text-slate-800">
                            <span className="font-semibold">Plan:</span> {a.treatmentPlan}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
