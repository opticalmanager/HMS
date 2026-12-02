"use client";

import * as React from "react";
import {
  CalendarCheck,
  Plus,
  Edit3,
  Clock,
  Search,
  ShieldCheck,
  Power,
} from "lucide-react";
import { SettingsNav } from "@/components/shell/SettingsNav";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { handleEnterNavigation } from "@/utils/form-navigation";
import { toast } from "sonner";

type CategoryType =
  | "CONSULTATION"
  | "THERAPY"
  | "REHABILITATION"
  | "PROSTHESIS"
  | "DIAGNOSTIC"
  | "FOLLOW_UP"
  | "OUTSTATION"
  | "WALK_IN";

type PractitionerRule = "ANY_AVAILABLE" | "PREFERRED" | "REQUIRED" | "SPECIFIC_LIST";
type PreRegMode = "NONE" | "REQUIRED" | "AUTO";

interface AppointmentTypeRecord {
  id: string;
  code: string;
  name: string;
  category: CategoryType;
  durationMinutes: number;
  durationMaxMinutes: number | null;
  bufferAfterMinutes: number;
  allowedBranchIds: string[];
  practitionerRule: PractitionerRule;
  allowedDoctorIds: string[];
  preferredDoctorId: string | null;
  preRegMode: PreRegMode;
  requiresReferral: boolean;
  requiresExistingPatient: boolean;
  allowExistingOrReferral: boolean;
  requiresDoctorApproval: boolean;
  defaultTariffId: string | null;
  notes: string | null;
  displayOrder: number;
  isActive: boolean;
}

interface BranchLite {
  id: string;
  name: string;
  branchCode: string;
}

interface DoctorLite {
  id: string;
  fullName: string;
}

interface TariffLite {
  id: string;
  name: string;
  price: string;
}

const CATEGORIES: CategoryType[] = [
  "CONSULTATION",
  "THERAPY",
  "REHABILITATION",
  "PROSTHESIS",
  "DIAGNOSTIC",
  "FOLLOW_UP",
  "OUTSTATION",
  "WALK_IN",
];

export default function AppointmentTypesSettingsPage() {
  const [loading, setLoading] = React.useState(true);
  const [types, setTypes] = React.useState<AppointmentTypeRecord[]>([]);
  const [branches, setBranches] = React.useState<BranchLite[]>([]);
  const [doctors, setDoctors] = React.useState<DoctorLite[]>([]);
  const [tariffs, setTariffs] = React.useState<TariffLite[]>([]);

  const [search, setSearch] = React.useState("");
  const [categoryFilter, setCategoryFilter] = React.useState<string>("ALL");
  const [branchFilter, setBranchFilter] = React.useState<string>("ALL");

  // Modal state
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<AppointmentTypeRecord | null>(null);
  const [saving, setSaving] = React.useState(false);

  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [category, setCategory] = React.useState<CategoryType>("CONSULTATION");
  const [durationMinutes, setDurationMinutes] = React.useState(30);
  const [durationMaxMinutes, setDurationMaxMinutes] = React.useState("");
  const [bufferAfterMinutes, setBufferAfterMinutes] = React.useState(0);
  const [allowedBranchIds, setAllowedBranchIds] = React.useState<string[]>([]);
  const [practitionerRule, setPractitionerRule] = React.useState<PractitionerRule>("ANY_AVAILABLE");
  const [allowedDoctorIds, setAllowedDoctorIds] = React.useState<string[]>([]);
  const [preferredDoctorId, setPreferredDoctorId] = React.useState("");
  const [preRegMode, setPreRegMode] = React.useState<PreRegMode>("NONE");
  const [requiresReferral, setRequiresReferral] = React.useState(false);
  const [requiresExistingPatient, setRequiresExistingPatient] = React.useState(false);
  const [allowExistingOrReferral, setAllowExistingOrReferral] = React.useState(false);
  const [requiresDoctorApproval, setRequiresDoctorApproval] = React.useState(false);
  const [defaultTariffId, setDefaultTariffId] = React.useState("");
  const [displayOrder, setDisplayOrder] = React.useState(0);
  const [notes, setNotes] = React.useState("");

  const fetchAll = React.useCallback(async () => {
    try {
      const [typeRes, brRes, docRes, tarRes] = await Promise.all([
        fetch("/api/crm/appointment-types"),
        fetch("/api/crm/branches"),
        fetch("/api/crm/doctors"),
        fetch("/api/crm/catalog/tariffs?limit=100"),
      ]);
      const typeData = await typeRes.json();
      const brData = await brRes.json();
      const docData = await docRes.json();
      const tarData = await tarRes.json();

      if (!typeRes.ok || !typeData.success) {
        toast.error(typeData.error || "Failed to load appointment types");
      } else {
        setTypes(typeData.appointmentTypes || []);
      }
      if (brData.success) setBranches(brData.branches || []);
      if (docData.success) setDoctors(docData.doctors || []);
      if (tarData.success) setTariffs(tarData.tariffs || []);
    } catch {
      toast.error("Failed to load appointment types");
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

  const branchMap = React.useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);
  const doctorMap = React.useMemo(() => new Map(doctors.map((d) => [d.id, d])), [doctors]);
  const tariffMap = React.useMemo(() => new Map(tariffs.map((t) => [t.id, t])), [tariffs]);

  const openCreateModal = () => {
    setEditing(null);
    setCode("");
    setName("");
    setCategory("CONSULTATION");
    setDurationMinutes(30);
    setDurationMaxMinutes("");
    setBufferAfterMinutes(0);
    setAllowedBranchIds([]);
    setPractitionerRule("ANY_AVAILABLE");
    setAllowedDoctorIds([]);
    setPreferredDoctorId("");
    setPreRegMode("NONE");
    setRequiresReferral(false);
    setRequiresExistingPatient(false);
    setAllowExistingOrReferral(false);
    setRequiresDoctorApproval(false);
    setDefaultTariffId("");
    setDisplayOrder(types.length + 1);
    setNotes("");
    setModalOpen(true);
  };

  const openEditModal = (t: AppointmentTypeRecord) => {
    setEditing(t);
    setCode(t.code);
    setName(t.name);
    setCategory(t.category);
    setDurationMinutes(t.durationMinutes);
    setDurationMaxMinutes(t.durationMaxMinutes ? String(t.durationMaxMinutes) : "");
    setBufferAfterMinutes(t.bufferAfterMinutes);
    setAllowedBranchIds(t.allowedBranchIds || []);
    setPractitionerRule(t.practitionerRule);
    setAllowedDoctorIds(t.allowedDoctorIds || []);
    setPreferredDoctorId(t.preferredDoctorId || "");
    setPreRegMode(t.preRegMode);
    setRequiresReferral(t.requiresReferral);
    setRequiresExistingPatient(t.requiresExistingPatient);
    setAllowExistingOrReferral(t.allowExistingOrReferral);
    setRequiresDoctorApproval(t.requiresDoctorApproval);
    setDefaultTariffId(t.defaultTariffId || "");
    setDisplayOrder(t.displayOrder);
    setNotes(t.notes || "");
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const baseDur = Number(durationMinutes) || 30;
    const maxDur = durationMaxMinutes.trim() ? Number(durationMaxMinutes) : null;
    if (maxDur !== null && maxDur < baseDur) {
      toast.error("Max duration must be greater than or equal to base duration");
      return;
    }

    try {
      setSaving(true);
      const payload = {
        ...(editing ? { id: editing.id } : {}),
        code,
        name,
        category,
        durationMinutes: baseDur,
        durationMaxMinutes: maxDur,
        bufferAfterMinutes: Number(bufferAfterMinutes) || 0,
        allowedBranchIds,
        practitionerRule,
        allowedDoctorIds,
        preferredDoctorId: preferredDoctorId || null,
        preRegMode,
        requiresReferral,
        requiresExistingPatient,
        allowExistingOrReferral,
        requiresDoctorApproval,
        defaultTariffId: defaultTariffId || null,
        displayOrder: Number(displayOrder) || 0,
        notes: notes.trim() || null,
      };

      const res = await fetch("/api/crm/appointment-types", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to save appointment type");
      }

      toast.success(editing ? "Appointment type updated" : "Appointment type created");
      setModalOpen(false);
      await fetchAll();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error saving appointment type");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (t: AppointmentTypeRecord) => {
    try {
      const res = await fetch("/api/crm/appointment-types", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: t.id, isActive: !t.isActive }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update status");
      }
      toast.success(`${t.name} ${t.isActive ? "disabled" : "enabled"}`);
      fetchAll();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error updating status");
    }
  };

  const toggleBranchId = (id: string) => {
    setAllowedBranchIds((prev) =>
      prev.includes(id) ? prev.filter((b) => b !== id) : [...prev, id]
    );
  };

  const toggleDoctorId = (id: string) => {
    setAllowedDoctorIds((prev) =>
      prev.includes(id) ? prev.filter((d) => d !== id) : [...prev, id]
    );
  };

  const filtered = React.useMemo(() => {
    return types.filter((t) => {
      if (categoryFilter !== "ALL" && t.category !== categoryFilter) return false;
      if (branchFilter !== "ALL") {
        if (t.allowedBranchIds?.length > 0 && !t.allowedBranchIds.includes(branchFilter)) {
          return false;
        }
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          t.name.toLowerCase().includes(q) ||
          t.code.toLowerCase().includes(q) ||
          (t.notes || "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [types, categoryFilter, branchFilter, search]);

  return (
    <div className="space-y-4 w-full max-w-6xl mx-auto">
      <SettingsNav
        title="Appointment Types & Clinical Slot Rules"
        description="Configure appointment durations, post-slot buffers, eligible branches, practitioner rules, pre-registration, and referral/approval flags"
        action={
          <Button
            onClick={openCreateModal}
            className="h-8 px-3 text-xs bg-[#2563EB] hover:bg-blue-700 text-white cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            Add Appointment Type
          </Button>
        }
      />

      {/* Filter Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
        <div className="relative flex-1 max-w-sm">
          <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search appointment types or codes..."
            className="h-9 pl-8 text-[13px] bg-white"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          >
            <option value="ALL">All Categories ({types.length})</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          >
            <option value="ALL">All Branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.branchCode} ({b.name})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Responsive List */}
      <Card className="border-slate-200 shadow-2xs overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">Loading appointment types...</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No appointment types match your filter.
          </div>
        ) : (
          <>
            {/* Mobile Stacked Cards */}
            <div className="md:hidden divide-y divide-slate-100">
              {filtered.map((t) => {
                const branchLabels =
                  t.allowedBranchIds?.length > 0
                    ? t.allowedBranchIds.map((id) => branchMap.get(id)?.branchCode || "?").join(", ")
                    : "All Branches";
                return (
                  <div
                    key={t.id}
                    className={`p-3.5 space-y-2 bg-white ${!t.isActive ? "opacity-60" : ""}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                          <span>
                            {t.displayOrder > 0 ? `#${t.displayOrder} ` : ""}
                            {t.name}
                          </span>
                          {!t.isActive && (
                            <Badge className="bg-slate-100 text-slate-600 border-slate-200 text-[10px]">
                              Inactive
                            </Badge>
                          )}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500">
                          {t.code} • {t.category}
                        </div>
                      </div>
                      <Badge className="bg-blue-50 text-blue-700 border-blue-200 text-[10px] shrink-0">
                        {t.durationMaxMinutes
                          ? `${t.durationMinutes}–${t.durationMaxMinutes}m`
                          : `${t.durationMinutes}m`}
                        {t.bufferAfterMinutes > 0 ? ` + ${t.bufferAfterMinutes}m` : ""}
                      </Badge>
                    </div>
                    <div className="text-[11px] text-slate-600">
                      Branches: <b>{branchLabels}</b> • Rule: <b>{t.practitionerRule}</b> • Pre-reg:{" "}
                      <b>{t.preRegMode}</b>
                    </div>
                    {t.notes && <div className="text-[11px] text-slate-500">{t.notes}</div>}
                    <div className="flex justify-end gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openEditModal(t)}
                        className="h-9 px-3 text-xs cursor-pointer"
                      >
                        <Edit3 className="h-3 w-3 mr-1" /> Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleToggleActive(t)}
                        className={`h-9 px-3 text-xs cursor-pointer ${
                          t.isActive ? "text-slate-600" : "text-emerald-600"
                        }`}
                      >
                        <Power className="h-3 w-3 mr-1" />
                        {t.isActive ? "Disable" : "Enable"}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <TableHead className="text-xs font-semibold text-slate-700"># / Type</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Duration &amp; Buffer</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Branches</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Practitioner Rule</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Pre-Reg &amp; Gates</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Tariff</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((t) => {
                    const branchCodes =
                      t.allowedBranchIds?.length > 0
                        ? t.allowedBranchIds.map((id) => branchMap.get(id)?.branchCode || "—")
                        : ["ALL"];
                    const prefDoc = t.preferredDoctorId ? doctorMap.get(t.preferredDoctorId) : null;
                    const allowedNames = (t.allowedDoctorIds || [])
                      .map((id) => doctorMap.get(id)?.fullName)
                      .filter(Boolean);
                    const tariff = t.defaultTariffId ? tariffMap.get(t.defaultTariffId) : null;

                    return (
                      <TableRow key={t.id} className={!t.isActive ? "opacity-60 bg-slate-50/40" : ""}>
                        <TableCell className="py-2.5 px-4 max-w-[230px]">
                          <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5 flex-wrap">
                            <span>
                              {t.displayOrder > 0 ? `${t.displayOrder}. ` : ""}
                              {t.name}
                            </span>
                            {!t.isActive && (
                              <Badge className="bg-slate-100 text-slate-600 border-slate-200 text-[10px]">
                                Inactive
                              </Badge>
                            )}
                          </div>
                          <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                            {t.code} • {t.category}
                          </div>
                        </TableCell>

                        <TableCell className="py-2.5 px-4">
                          <div className="text-xs font-semibold text-slate-800 flex items-center gap-1">
                            <Clock className="h-3 w-3 text-blue-600" />
                            <span>
                              {t.durationMaxMinutes
                                ? `${t.durationMinutes}–${t.durationMaxMinutes} min`
                                : `${t.durationMinutes} min`}
                            </span>
                          </div>
                          {t.bufferAfterMinutes > 0 && (
                            <Badge className="mt-1 bg-amber-50 text-amber-700 border-amber-200 text-[10px]">
                              +{t.bufferAfterMinutes}m post buffer
                            </Badge>
                          )}
                        </TableCell>

                        <TableCell className="py-2.5 px-4">
                          <div className="flex flex-wrap gap-1">
                            {branchCodes.map((code) => (
                              <Badge key={code} variant="outline" className="text-[10px] font-mono">
                                {code}
                              </Badge>
                            ))}
                          </div>
                        </TableCell>

                        <TableCell className="py-2.5 px-4 text-xs">
                          <Badge className="bg-slate-100 text-slate-700 border-slate-200 text-[10px]">
                            {t.practitionerRule}
                          </Badge>
                          {prefDoc && (
                            <div className="text-[11px] text-slate-600 mt-1">
                              Pref: {prefDoc.fullName}
                            </div>
                          )}
                          {allowedNames.length > 0 && (
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              {allowedNames.join(" / ")}
                            </div>
                          )}
                        </TableCell>

                        <TableCell className="py-2.5 px-4">
                          <div className="flex flex-wrap gap-1">
                            <Badge
                              className={
                                t.preRegMode === "REQUIRED"
                                  ? "bg-blue-50 text-blue-700 border-blue-200 text-[10px]"
                                  : t.preRegMode === "AUTO"
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]"
                                  : "bg-slate-100 text-slate-500 border-slate-200 text-[10px]"
                              }
                            >
                              Pre-reg: {t.preRegMode}
                            </Badge>
                            {t.requiresReferral && (
                              <Badge className="bg-rose-50 text-rose-700 border-rose-200 text-[10px]">
                                Referral Only
                              </Badge>
                            )}
                            {t.allowExistingOrReferral && (
                              <Badge className="bg-amber-50 text-amber-700 border-amber-200 text-[10px]">
                                Ref / Existing
                              </Badge>
                            )}
                            {t.requiresExistingPatient && (
                              <Badge className="bg-purple-50 text-purple-700 border-purple-200 text-[10px]">
                                Existing Pt
                              </Badge>
                            )}
                            {t.requiresDoctorApproval && (
                              <Badge className="bg-indigo-50 text-indigo-700 border-indigo-200 text-[10px]">
                                <ShieldCheck className="h-2.5 w-2.5 mr-0.5" /> Dr. Approval
                              </Badge>
                            )}
                          </div>
                        </TableCell>

                        <TableCell className="py-2.5 px-4 text-xs font-mono text-slate-700">
                          {tariff ? `₹${tariff.price}` : "—"}
                        </TableCell>

                        <TableCell className="py-2.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openEditModal(t)}
                              className="h-7 px-2 text-xs cursor-pointer"
                            >
                              <Edit3 className="h-3 w-3 mr-1" /> Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleToggleActive(t)}
                              className={`h-7 px-2 text-xs cursor-pointer ${
                                t.isActive ? "text-slate-500 hover:text-rose-600" : "text-emerald-600"
                              }`}
                              title={t.isActive ? "Deactivate" : "Activate"}
                            >
                              <Power className="h-3 w-3" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </Card>

      {/* Create / Edit Appointment Type Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-2xl max-h-[90vh] overflow-y-auto p-4 sm:p-5">
          <DialogHeader className="pb-2">
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <CalendarCheck className="h-4 w-4 text-[#2563EB]" />
              {editing ? `Edit Appointment Type: ${editing.name}` : "Create Appointment Type"}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Define clinical duration, post-slot buffer, branch eligibility, and practitioner rules.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={handleSave}
            onKeyDown={(e) => handleEnterNavigation(e)}
            className="space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="text-xs font-medium text-slate-700 block mb-1">Type Name *</label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="h-9 text-[13px]"
                  required
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Code *</label>
                <Input
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="MYOPIA_MGMT"
                  className="h-9 text-[13px] font-mono uppercase"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as CategoryType)}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2 text-[13px]"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Duration (min)</label>
                <Input
                  type="number"
                  min={5}
                  max={240}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  className="h-9 text-[13px]"
                  required
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Max Dur (opt)</label>
                <Input
                  type="number"
                  min={5}
                  max={240}
                  value={durationMaxMinutes}
                  onChange={(e) => setDurationMaxMinutes(e.target.value)}
                  placeholder="e.g. 60"
                  className="h-9 text-[13px]"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Buffer After (m)</label>
                <Input
                  type="number"
                  min={0}
                  max={120}
                  value={bufferAfterMinutes}
                  onChange={(e) => setBufferAfterMinutes(Number(e.target.value))}
                  className="h-9 text-[13px]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Practitioner Rule</label>
                <select
                  value={practitionerRule}
                  onChange={(e) => setPractitionerRule(e.target.value as PractitionerRule)}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2 text-[13px]"
                >
                  <option value="ANY_AVAILABLE">ANY_AVAILABLE</option>
                  <option value="PREFERRED">PREFERRED</option>
                  <option value="REQUIRED">REQUIRED</option>
                  <option value="SPECIFIC_LIST">SPECIFIC_LIST</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Preferred Doctor</label>
                <select
                  value={preferredDoctorId}
                  onChange={(e) => setPreferredDoctorId(e.target.value)}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2 text-[13px]"
                >
                  <option value="">None</option>
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Pre-Reg Mode</label>
                <select
                  value={preRegMode}
                  onChange={(e) => setPreRegMode(e.target.value as PreRegMode)}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2 text-[13px]"
                >
                  <option value="NONE">NONE</option>
                  <option value="REQUIRED">REQUIRED</option>
                  <option value="AUTO">AUTO</option>
                </select>
              </div>
            </div>

            {/* Allowed Branches */}
            <div>
              <label className="text-xs font-medium text-slate-700 block mb-1">
                Eligible Branches (Leave empty = all active branches)
              </label>
              <div className="flex flex-wrap gap-2 p-2 rounded-lg border border-slate-200 bg-slate-50">
                {branches.map((b) => (
                  <label key={b.id} className="flex items-center gap-1.5 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowedBranchIds.includes(b.id)}
                      onChange={() => toggleBranchId(b.id)}
                      className="h-3.5 w-3.5 rounded text-blue-600"
                    />
                    <span>{b.branchCode}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Allowed Doctors */}
            <div>
              <label className="text-xs font-medium text-slate-700 block mb-1">
                Allowed Practitioners (Leave empty unless restricted)
              </label>
              <div className="flex flex-wrap gap-2.5 p-2 rounded-lg border border-slate-200 bg-slate-50">
                {doctors.map((d) => (
                  <label key={d.id} className="flex items-center gap-1.5 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowedDoctorIds.includes(d.id)}
                      onChange={() => toggleDoctorId(d.id)}
                      className="h-3.5 w-3.5 rounded text-blue-600"
                    />
                    <span>{d.fullName}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Safety & Gate Flags */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50/70 text-xs">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requiresReferral}
                  onChange={(e) => setRequiresReferral(e.target.checked)}
                  className="h-4 w-4 rounded text-blue-600"
                />
                <span>Referral Only Required</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowExistingOrReferral}
                  onChange={(e) => setAllowExistingOrReferral(e.target.checked)}
                  className="h-4 w-4 rounded text-blue-600"
                />
                <span>Referral OR Existing Patient</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requiresExistingPatient}
                  onChange={(e) => setRequiresExistingPatient(e.target.checked)}
                  className="h-4 w-4 rounded text-blue-600"
                />
                <span>Existing Patient Only</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requiresDoctorApproval}
                  onChange={(e) => setRequiresDoctorApproval(e.target.checked)}
                  className="h-4 w-4 rounded text-blue-600"
                />
                <span>Requires Explicit Doctor Approval</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="text-xs font-medium text-slate-700 block mb-1">Default Linked Tariff</label>
                <select
                  value={defaultTariffId}
                  onChange={(e) => setDefaultTariffId(e.target.value)}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2 text-[13px]"
                >
                  <option value="">None</option>
                  {tariffs.map((tr) => (
                    <option key={tr.id} value={tr.id}>
                      {tr.name} (₹{tr.price})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Display Order</label>
                <Input
                  type="number"
                  min={0}
                  value={displayOrder}
                  onChange={(e) => setDisplayOrder(Number(e.target.value))}
                  className="h-9 text-[13px]"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-700 block mb-1">SOP Notes</label>
              <Input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="h-9 text-[13px]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalOpen(false)}
                className="h-8 text-xs cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={saving}
                className="h-8 text-xs bg-[#2563EB] hover:bg-blue-700 text-white cursor-pointer"
              >
                {saving ? "Saving..." : editing ? "Save Appointment Type" : "Create Appointment Type"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
