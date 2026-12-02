"use client";

import * as React from "react";
import {
  UserCheck,
  Plus,
  Edit3,
  Clock,
  ShieldAlert,
  MapPin,
  Stethoscope,
} from "lucide-react";
import { SettingsNav } from "@/components/shell/SettingsNav";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { handleEnterNavigation } from "@/utils/form-navigation";
import { toast } from "sonner";

type AssignmentMode =
  | "PRIMARY"
  | "ON_DEMAND"
  | "SCHEDULED_VISITS"
  | "ROSTERED_SUPPORT"
  | "OUTSTATION"
  | "UNAVAILABLE";

interface BranchRecord {
  id: string;
  name: string;
  branchCode: string;
  city: string;
  branchType: "PRIMARY" | "OUTSTATION";
}

interface AssignmentRecord {
  id: string;
  doctorId: string;
  branchId: string;
  assignmentMode: AssignmentMode;
  allowedAppointmentTypeCodes: string[];
  minNoticeHours: number;
  isActive: boolean;
  notes: string | null;
}

interface PractitionerRecord {
  id: string;
  fullName: string;
  roleTitle: string | null;
  specialty: string;
  phoneE164: string | null;
  consultationFee: string;
  primaryBranchId: string | null;
  minAdvanceNoticeHours: number;
  isVisitingConsultant: boolean;
  blockedAppointmentTypeCodes: string[];
  notes: string | null;
  isActive: boolean;
  branchAssignments: AssignmentRecord[];
}

interface AppointmentTypeLite {
  id: string;
  code: string;
  name: string;
}

const MODE_LABELS: Record<AssignmentMode, { label: string; className: string }> = {
  PRIMARY: { label: "Primary", className: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  ON_DEMAND: { label: "On-Demand", className: "bg-blue-50 text-blue-700 border-blue-200" },
  SCHEDULED_VISITS: { label: "Scheduled Visits", className: "bg-purple-50 text-purple-700 border-purple-200" },
  ROSTERED_SUPPORT: { label: "Rostered Support", className: "bg-teal-50 text-teal-700 border-teal-200" },
  OUTSTATION: { label: "Outstation", className: "bg-amber-50 text-amber-700 border-amber-200" },
  UNAVAILABLE: { label: "Unavailable", className: "bg-slate-100 text-slate-500 border-slate-200" },
};

export default function PractitionersSettingsPage() {
  const [loading, setLoading] = React.useState(true);
  const [practitioners, setPractitioners] = React.useState<PractitionerRecord[]>([]);
  const [branches, setBranches] = React.useState<BranchRecord[]>([]);
  const [apptTypes, setApptTypes] = React.useState<AppointmentTypeLite[]>([]);

  // Practitioner dialog
  const [isDocModalOpen, setIsDocModalOpen] = React.useState(false);
  const [editingDoc, setEditingDoc] = React.useState<PractitionerRecord | null>(null);
  const [docName, setDocName] = React.useState("");
  const [docRoleTitle, setDocRoleTitle] = React.useState("");
  const [docSpecialty, setDocSpecialty] = React.useState("");
  const [docPhone, setDocPhone] = React.useState("");
  const [docFee, setDocFee] = React.useState("800.00");
  const [docPrimaryBranchId, setDocPrimaryBranchId] = React.useState("");
  const [docMinNotice, setDocMinNotice] = React.useState(0);
  const [docVisiting, setDocVisiting] = React.useState(false);
  const [docIsActive, setDocIsActive] = React.useState(true);
  const [docBlockedCodes, setDocBlockedCodes] = React.useState<string[]>([]);
  const [docNotes, setDocNotes] = React.useState("");
  const [savingDoc, setSavingDoc] = React.useState(false);

  // Assignment dialog
  const [assignModalOpen, setAssignModalOpen] = React.useState(false);
  const [assignDoc, setAssignDoc] = React.useState<PractitionerRecord | null>(null);
  const [assignBranch, setAssignBranch] = React.useState<BranchRecord | null>(null);
  const [assignMode, setAssignMode] = React.useState<AssignmentMode>("PRIMARY");
  const [assignMinNotice, setAssignMinNotice] = React.useState(0);
  const [assignAllowedCodes, setAssignAllowedCodes] = React.useState<string[]>([]);
  const [assignNotes, setAssignNotes] = React.useState("");
  const [savingAssign, setSavingAssign] = React.useState(false);

  const fetchAll = React.useCallback(async () => {
    try {
      const [docRes, brRes, typeRes] = await Promise.all([
        fetch("/api/crm/doctors?includeAssignments=true&includeInactive=true"),
        fetch("/api/crm/branches"),
        fetch("/api/crm/appointment-types"),
      ]);
      const docData = await docRes.json();
      const brData = await brRes.json();
      const typeData = await typeRes.json();

      if (!docRes.ok || !docData.success) {
        toast.error(docData.error || "Failed to load practitioners");
      } else {
        setPractitioners(docData.doctors || []);
      }
      if (brData.success) setBranches(brData.branches || []);
      if (typeData.success) setApptTypes(typeData.appointmentTypes || []);
    } catch {
      toast.error("Failed to load practitioner matrix");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const run = async () => {
      await fetchAll();
    };
    void run();
  }, [fetchAll]);

  const openCreateDoc = () => {
    setEditingDoc(null);
    setDocName("");
    setDocRoleTitle("Optometrist");
    setDocSpecialty("General Optometry");
    setDocPhone("");
    setDocFee("800.00");
    setDocPrimaryBranchId(branches[0]?.id || "");
    setDocMinNotice(0);
    setDocVisiting(false);
    setDocIsActive(true);
    setDocBlockedCodes([]);
    setDocNotes("");
    setIsDocModalOpen(true);
  };

  const openEditDoc = (d: PractitionerRecord) => {
    setEditingDoc(d);
    setDocName(d.fullName);
    setDocRoleTitle(d.roleTitle || "");
    setDocSpecialty(d.specialty);
    setDocPhone(d.phoneE164 || "");
    setDocFee(d.consultationFee || "800.00");
    setDocPrimaryBranchId(d.primaryBranchId || "");
    setDocMinNotice(d.minAdvanceNoticeHours ?? 0);
    setDocVisiting(Boolean(d.isVisitingConsultant));
    setDocIsActive(Boolean(d.isActive));
    setDocBlockedCodes(d.blockedAppointmentTypeCodes || []);
    setDocNotes(d.notes || "");
    setIsDocModalOpen(true);
  };

  const handleSaveDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingDoc(true);
      const payload = {
        ...(editingDoc ? { id: editingDoc.id } : {}),
        fullName: docName,
        roleTitle: docRoleTitle || null,
        specialty: docSpecialty,
        phone: docPhone.trim() || undefined,
        consultationFee: docFee,
        primaryBranchId: docPrimaryBranchId || null,
        minAdvanceNoticeHours: Number(docMinNotice) || 0,
        isVisitingConsultant: docVisiting,
        isActive: docIsActive,
        blockedAppointmentTypeCodes: docBlockedCodes,
        notes: docNotes || null,
      };

      const res = await fetch("/api/crm/doctors", {
        method: editingDoc ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to save practitioner");
      }

      toast.success(editingDoc ? "Practitioner updated" : "Practitioner added");
      setIsDocModalOpen(false);
      await fetchAll();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error saving practitioner");
    } finally {
      setSavingDoc(false);
    }
  };

  const openAssignmentModal = (doc: PractitionerRecord, br: BranchRecord) => {
    const existing = doc.branchAssignments?.find((a) => a.branchId === br.id);
    setAssignDoc(doc);
    setAssignBranch(br);
    setAssignMode(existing?.assignmentMode || "UNAVAILABLE");
    setAssignMinNotice(existing?.minNoticeHours ?? 0);
    setAssignAllowedCodes(existing?.allowedAppointmentTypeCodes || []);
    setAssignNotes(existing?.notes || "");
    setAssignModalOpen(true);
  };

  const handleSaveAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignDoc || !assignBranch) return;
    try {
      setSavingAssign(true);
      const res = await fetch("/api/crm/doctors/assignments", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          doctorId: assignDoc.id,
          branchId: assignBranch.id,
          assignmentMode: assignMode,
          minNoticeHours: Number(assignMinNotice) || 0,
          allowedAppointmentTypeCodes: assignAllowedCodes,
          isActive: assignMode !== "UNAVAILABLE",
          notes: assignNotes || null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to save assignment");
      }
      toast.success(`Updated ${assignDoc.fullName} @ ${assignBranch.branchCode}`);
      setAssignModalOpen(false);
      await fetchAll();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error saving branch assignment");
    } finally {
      setSavingAssign(false);
    }
  };

  const toggleBlockedCode = (code: string) => {
    setDocBlockedCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const toggleAllowedAssignCode = (code: string) => {
    setAssignAllowedCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const branchMap = new Map(branches.map((b) => [b.id, b]));

  return (
    <div className="space-y-4 w-full max-w-6xl mx-auto">
      <SettingsNav
        title="Practitioners & Branch Availability Matrix"
        description="Configure clinician roles, minimum advance notice rules (e.g. 48h), blocked specialty procedures, and per-branch staffing modes"
        action={
          <Button
            onClick={openCreateDoc}
            className="h-8 px-3 text-xs bg-[#2563EB] hover:bg-blue-700 text-white cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            Add Practitioner
          </Button>
        }
      />

      {loading ? (
        <div className="p-8 text-center text-xs text-slate-500">Loading practitioner matrix...</div>
      ) : (
        <>
          {/* Mobile Stacked Practitioner Cards (< md) */}
          <div className="md:hidden space-y-3">
            {practitioners.map((doc) => {
              const primaryBranch = doc.primaryBranchId ? branchMap.get(doc.primaryBranchId) : null;
              return (
                <Card key={doc.id} className="border-slate-200 shadow-2xs">
                  <CardContent className="p-3.5 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 flex items-center gap-1.5">
                          <Stethoscope className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                          <span className="truncate">{doc.fullName}</span>
                        </div>
                        <div className="text-[11px] text-blue-700 font-medium">
                          {doc.roleTitle || "Clinician"} • ₹{doc.consultationFee}
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">{doc.specialty}</div>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openEditDoc(doc)}
                        className="h-9 px-3 text-xs cursor-pointer shrink-0"
                      >
                        <Edit3 className="h-3 w-3 mr-1" /> Edit
                      </Button>
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {primaryBranch && (
                        <Badge variant="outline" className="text-[10px] bg-slate-50">
                          Home: {primaryBranch.branchCode}
                        </Badge>
                      )}
                      {doc.minAdvanceNoticeHours > 0 && (
                        <Badge className="bg-purple-50 text-purple-700 border-purple-200 text-[10px]">
                          Min {doc.minAdvanceNoticeHours}h notice
                        </Badge>
                      )}
                      {!doc.isActive && (
                        <Badge className="bg-slate-100 text-slate-600 border-slate-200 text-[10px]">
                          Inactive
                        </Badge>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 pt-1">
                      {branches.map((br) => {
                        const assign = doc.branchAssignments?.find((a) => a.branchId === br.id);
                        const mode: AssignmentMode = assign?.assignmentMode || "UNAVAILABLE";
                        const style = MODE_LABELS[mode];
                        return (
                          <button
                            key={br.id}
                            type="button"
                            onClick={() => openAssignmentModal(doc, br)}
                            className="p-2 rounded-lg border border-slate-200 bg-white text-left space-y-1 cursor-pointer min-h-[44px]"
                          >
                            <div className="text-[10px] font-mono font-semibold text-slate-700">
                              {br.branchCode}
                            </div>
                            <Badge className={`text-[10px] ${style.className}`}>{style.label}</Badge>
                          </button>
                        );
                      })}
                    </div>

                    {doc.blockedAppointmentTypeCodes?.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1 pt-1">
                        <span className="text-[10px] font-semibold text-rose-700">Excluded:</span>
                        {doc.blockedAppointmentTypeCodes.map((code) => (
                          <Badge
                            key={code}
                            variant="outline"
                            className="text-[10px] bg-rose-50 text-rose-700 border-rose-200 font-mono"
                          >
                            {code}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {/* Desktop/Tablet Branch × Practitioner Interactive Matrix */}
          <Card className="hidden md:block border-slate-200 shadow-2xs overflow-hidden">
            <CardHeader className="p-3.5 pb-2 border-b border-slate-100">
              <CardTitle className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <MapPin className="h-4 w-4 text-blue-600" />
                Branch × Practitioner Availability Matrix
              </CardTitle>
              <CardDescription className="text-xs">
                Click any branch cell to adjust Primary / On-Demand / Scheduled Visits / Outstation rules and service scope.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                  <tr>
                    <th className="py-2.5 px-4 min-w-[210px]">Practitioner</th>
                    {branches.map((br) => (
                      <th key={br.id} className="py-2.5 px-4 min-w-[160px]">
                        <div className="font-semibold text-slate-900">{br.branchCode}</div>
                        <div className="text-[10px] font-normal text-slate-500">{br.city}</div>
                      </th>
                    ))}
                    <th className="py-2.5 px-4 text-right">Profile</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {practitioners.map((doc) => {
                    const primaryBranch = doc.primaryBranchId ? branchMap.get(doc.primaryBranchId) : null;
                    return (
                      <tr key={doc.id} className="hover:bg-slate-50/50">
                        <td className="py-2.5 px-4 align-top">
                          <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                            <Stethoscope className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                            <span>{doc.fullName}</span>
                          </div>
                          {doc.roleTitle && (
                            <div className="text-[11px] font-medium text-blue-700 mt-0.5">
                              {doc.roleTitle}
                            </div>
                          )}
                          <div className="text-[10px] text-slate-500 mt-0.5 line-clamp-2">
                            {doc.specialty}
                          </div>
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {primaryBranch && (
                              <Badge variant="outline" className="text-[10px] bg-slate-50">
                                Home: {primaryBranch.branchCode}
                              </Badge>
                            )}
                            {doc.minAdvanceNoticeHours > 0 && (
                              <Badge className="bg-purple-50 text-purple-700 border-purple-200 text-[10px]">
                                <Clock className="h-2.5 w-2.5 mr-1" />
                                Min {doc.minAdvanceNoticeHours}h notice
                              </Badge>
                            )}
                            {doc.blockedAppointmentTypeCodes?.length > 0 && (
                              <Badge className="bg-rose-50 text-rose-700 border-rose-200 text-[10px]">
                                <ShieldAlert className="h-2.5 w-2.5 mr-1" />
                                {doc.blockedAppointmentTypeCodes.length} Excluded
                              </Badge>
                            )}
                          </div>
                        </td>

                        {branches.map((br) => {
                          const assign = doc.branchAssignments?.find((a) => a.branchId === br.id);
                          const mode: AssignmentMode = assign?.assignmentMode || "UNAVAILABLE";
                          const style = MODE_LABELS[mode];
                          return (
                            <td key={br.id} className="py-2.5 px-4 align-top">
                              <button
                                type="button"
                                onClick={() => openAssignmentModal(doc, br)}
                                className="w-full text-left p-2 rounded-lg border border-slate-200 hover:border-blue-400 bg-white transition-all cursor-pointer space-y-1"
                              >
                                <Badge className={`text-[10px] ${style.className}`}>
                                  {style.label}
                                </Badge>
                                {assign && assign.minNoticeHours > 0 && (
                                  <div className="text-[10px] text-purple-700 font-medium">
                                    +{assign.minNoticeHours}h notice
                                  </div>
                                )}
                                {assign && assign.allowedAppointmentTypeCodes?.length > 0 && (
                                  <div className="text-[10px] text-slate-600 font-mono truncate">
                                    Only: {assign.allowedAppointmentTypeCodes.join(", ")}
                                  </div>
                                )}
                              </button>
                            </td>
                          );
                        })}

                        <td className="py-2.5 px-4 text-right align-top">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openEditDoc(doc)}
                            className="h-7 px-2 text-xs cursor-pointer"
                          >
                            <Edit3 className="h-3 w-3 mr-1" /> Edit
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </CardContent>
          </Card>

          {/* Exclusions & Capability Detail Cards (Desktop/Tablet) */}
          <div className="hidden md:grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {practitioners.map((doc) => (
              <Card key={doc.id} className="border-slate-200 shadow-2xs">
                <CardContent className="p-3.5 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-slate-900">{doc.fullName}</div>
                      <div className="text-[11px] text-slate-500">
                        {doc.roleTitle || "Clinician"} • Fee: ₹{doc.consultationFee}
                      </div>
                    </div>
                    <Badge
                      className={
                        doc.isActive
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]"
                          : "bg-slate-100 text-slate-500 text-[10px]"
                      }
                    >
                      {doc.isActive ? "Active" : "Inactive"}
                    </Badge>
                  </div>
                  {doc.notes && <p className="text-[11px] text-slate-600">{doc.notes}</p>}
                  {doc.blockedAppointmentTypeCodes?.length > 0 && (
                    <div className="pt-1 flex flex-wrap items-center gap-1">
                      <span className="text-[10px] font-semibold text-rose-700">Excluded:</span>
                      {doc.blockedAppointmentTypeCodes.map((code) => (
                        <Badge
                          key={code}
                          variant="outline"
                          className="text-[10px] bg-rose-50 text-rose-700 border-rose-200 font-mono"
                        >
                          {code}
                        </Badge>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      {/* Practitioner Edit / Create Modal */}
      <Dialog open={isDocModalOpen} onOpenChange={setIsDocModalOpen}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-xl max-h-[90vh] overflow-y-auto p-4 sm:p-5">
          <DialogHeader className="pb-2">
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-[#2563EB]" />
              {editingDoc ? `Edit Practitioner: ${editingDoc.fullName}` : "Add Practitioner"}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Define practitioner credentials, home branch, advance notice floor, and excluded appointment types.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={handleSaveDoc}
            onKeyDown={(e) => handleEnterNavigation(e)}
            className="space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Full Name *</label>
                <Input
                  value={docName}
                  onChange={(e) => setDocName(e.target.value)}
                  className="h-9 text-[13px]"
                  required
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Role Title</label>
                <Input
                  value={docRoleTitle}
                  onChange={(e) => setDocRoleTitle(e.target.value)}
                  placeholder="e.g. Optometrist - Specialty"
                  className="h-9 text-[13px]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Specialty *</label>
                <Input
                  value={docSpecialty}
                  onChange={(e) => setDocSpecialty(e.target.value)}
                  className="h-9 text-[13px]"
                  required
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">
                  Phone (WhatsApp / E.164)
                </label>
                <Input
                  value={docPhone}
                  onChange={(e) => setDocPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="h-9 text-[13px] font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Primary Branch</label>
                <select
                  value={docPrimaryBranchId}
                  onChange={(e) => setDocPrimaryBranchId(e.target.value)}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-[13px]"
                >
                  <option value="">Unassigned</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.branchCode} — {b.city}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Base Fee (INR)</label>
                <Input
                  value={docFee}
                  onChange={(e) => setDocFee(e.target.value)}
                  className="h-9 text-[13px]"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">
                  Min Advance Notice (Hours)
                </label>
                <Input
                  type="number"
                  min={0}
                  max={720}
                  value={docMinNotice}
                  onChange={(e) => setDocMinNotice(Number(e.target.value))}
                  className="h-9 text-[13px]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={docVisiting}
                  onChange={(e) => setDocVisiting(e.target.checked)}
                  className="h-4 w-4 rounded text-blue-600"
                />
                <span>Visiting / Outstation Consultant</span>
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={docIsActive}
                  onChange={(e) => setDocIsActive(e.target.checked)}
                  className="h-4 w-4 rounded text-emerald-600"
                />
                <span>Practitioner Active</span>
              </label>
            </div>

            {apptTypes.length > 0 && (
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1.5">
                  Explicitly Excluded Appointment Types (Cannot Cover)
                </label>
                <div className="max-h-36 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-2 rounded-lg border border-slate-200 bg-slate-50">
                  {apptTypes.map((t) => (
                    <label
                      key={t.code}
                      className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={docBlockedCodes.includes(t.code)}
                        onChange={() => toggleBlockedCode(t.code)}
                        className="h-3.5 w-3.5 rounded text-rose-600"
                      />
                      <span className="truncate">{t.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="text-xs font-medium text-slate-700 block mb-1">Operational Notes</label>
              <Input
                value={docNotes}
                onChange={(e) => setDocNotes(e.target.value)}
                className="h-9 text-[13px]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsDocModalOpen(false)}
                className="h-8 text-xs cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={savingDoc}
                className="h-8 text-xs bg-[#2563EB] hover:bg-blue-700 text-white cursor-pointer"
              >
                {savingDoc ? "Saving..." : "Save Practitioner"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Branch Assignment Modal */}
      <Dialog open={assignModalOpen} onOpenChange={setAssignModalOpen}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-lg max-h-[90vh] overflow-y-auto p-4 sm:p-5">
          <DialogHeader className="pb-2">
            <DialogTitle className="text-base font-bold text-slate-900">
              Branch Assignment: {assignDoc?.fullName} @ {assignBranch?.branchCode}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Control availability mode and allowed appointment type scope at this branch.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={handleSaveAssignment}
            onKeyDown={(e) => handleEnterNavigation(e)}
            className="space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Assignment Mode</label>
                <select
                  value={assignMode}
                  onChange={(e) => setAssignMode(e.target.value as AssignmentMode)}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-[13px]"
                >
                  {(Object.keys(MODE_LABELS) as AssignmentMode[]).map((m) => (
                    <option key={m} value={m}>
                      {MODE_LABELS[m].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">
                  Min Notice Hours (Branch)
                </label>
                <Input
                  type="number"
                  min={0}
                  max={720}
                  value={assignMinNotice}
                  onChange={(e) => setAssignMinNotice(Number(e.target.value))}
                  className="h-9 text-[13px]"
                />
              </div>
            </div>

            {apptTypes.length > 0 && (
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">
                  Allowed Appointment Types at {assignBranch?.branchCode} (Leave all unchecked = all non-excluded types)
                </label>
                <div className="max-h-40 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-2 rounded-lg border border-slate-200 bg-slate-50">
                  {apptTypes.map((t) => (
                    <label
                      key={t.code}
                      className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={assignAllowedCodes.includes(t.code)}
                        onChange={() => toggleAllowedAssignCode(t.code)}
                        className="h-3.5 w-3.5 rounded text-blue-600"
                      />
                      <span className="truncate">{t.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="text-xs font-medium text-slate-700 block mb-1">Assignment Note</label>
              <Input
                value={assignNotes}
                onChange={(e) => setAssignNotes(e.target.value)}
                placeholder="e.g. On-demand strictly for Specialty CL & Myopia"
                className="h-9 text-[13px]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                onClick={() => setAssignModalOpen(false)}
                className="h-8 text-xs cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={savingAssign}
                className="h-8 text-xs bg-[#2563EB] hover:bg-blue-700 text-white cursor-pointer"
              >
                {savingAssign ? "Saving..." : "Save Assignment"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
