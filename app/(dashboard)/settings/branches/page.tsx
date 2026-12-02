"use client";

import * as React from "react";
import {
  Plus,
  Edit3,
  Phone,
  Clock,
  CalendarRange,
  Building2,
  CheckCircle2,
  XCircle,
  Power,
} from "lucide-react";
import { SettingsNav } from "@/components/shell/SettingsNav";
import { Card, CardContent } from "@/components/ui/card";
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

type OperatingHoursDay = {
  start: string;
  end: string;
  enabled: boolean;
};

interface BranchRecord {
  id: string;
  name: string;
  branchCode: string;
  branchType: "PRIMARY" | "OUTSTATION";
  isPrimary: boolean;
  gstin: string | null;
  stateCode: string | null;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  pincode: string;
  phone: string;
  wabaPhoneNumber: string | null;
  wabaPhoneNumberId: string | null;
  email: string | null;
  timezone: string;
  operatingHoursJson: Record<string, OperatingHoursDay> | null;
  advanceBookingWindowDays: number;
  visitsPerMonth: number | null;
  isActive: boolean;
}

const DAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

const DEFAULT_HOURS: Record<string, OperatingHoursDay> = {
  monday: { start: "09:30", end: "19:00", enabled: true },
  tuesday: { start: "09:30", end: "19:00", enabled: true },
  wednesday: { start: "09:30", end: "19:00", enabled: true },
  thursday: { start: "09:30", end: "19:00", enabled: true },
  friday: { start: "09:30", end: "19:00", enabled: true },
  saturday: { start: "09:30", end: "19:00", enabled: true },
  sunday: { start: "09:30", end: "19:00", enabled: false },
};

function summarizeHours(hours: Record<string, OperatingHoursDay> | null): string {
  if (!hours) return "Mon–Sat 09:30–19:00";
  const openDays = DAYS.filter((d) => hours[d]?.enabled);
  if (openDays.length === 0) return "Closed";
  const first = hours[openDays[0]];
  const sunOpen = hours.sunday?.enabled;
  if (openDays.length === 6 && !sunOpen) {
    return `Mon–Sat ${first.start}–${first.end} (Sun Closed)`;
  }
  return `${openDays.length} days (${first.start}–${first.end})`;
}

export default function BranchesSettingsPage() {
  const [loading, setLoading] = React.useState(true);
  const [branches, setBranches] = React.useState<BranchRecord[]>([]);
  const [isModalOpen, setIsModalOpen] = React.useState(false);
  const [editingBranch, setEditingBranch] = React.useState<BranchRecord | null>(null);
  const [saving, setSaving] = React.useState(false);

  // Form state
  const [name, setName] = React.useState("");
  const [branchCode, setBranchCode] = React.useState("");
  const [branchType, setBranchType] = React.useState<"PRIMARY" | "OUTSTATION">("PRIMARY");
  const [isPrimary, setIsPrimary] = React.useState(false);
  const [phone, setPhone] = React.useState("");
  const [wabaPhoneNumber, setWabaPhoneNumber] = React.useState("");
  const [addressLine1, setAddressLine1] = React.useState("");
  const [city, setCity] = React.useState("");
  const [pincode, setPincode] = React.useState("");
  const [stateCode, setStateCode] = React.useState("09");
  const [gstin, setGstin] = React.useState("");
  const [advanceWindowDays, setAdvanceWindowDays] = React.useState(30);
  const [visitsPerMonth, setVisitsPerMonth] = React.useState<string>("");
  const [operatingHours, setOperatingHours] =
    React.useState<Record<string, OperatingHoursDay>>(DEFAULT_HOURS);

  const fetchBranches = React.useCallback(async () => {
    try {
      const res = await fetch("/api/crm/branches");
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Failed to load branches");
        return;
      }
      setBranches(data.branches || []);
    } catch {
      toast.error("Failed to load branches");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const run = async () => {
      await fetchBranches();
    };
    void run();
  }, [fetchBranches]);

  const openCreateModal = () => {
    setEditingBranch(null);
    setName("");
    setBranchCode("");
    setBranchType("PRIMARY");
    setIsPrimary(false);
    setPhone("");
    setWabaPhoneNumber("");
    setAddressLine1("");
    setCity("");
    setPincode("");
    setStateCode("09");
    setGstin("");
    setAdvanceWindowDays(30);
    setVisitsPerMonth("");
    setOperatingHours(DEFAULT_HOURS);
    setIsModalOpen(true);
  };

  const openEditModal = (b: BranchRecord) => {
    setEditingBranch(b);
    setName(b.name);
    setBranchCode(b.branchCode);
    setBranchType(b.branchType || "PRIMARY");
    setIsPrimary(Boolean(b.isPrimary));
    setPhone(b.phone);
    setWabaPhoneNumber(b.wabaPhoneNumber || "");
    setAddressLine1(b.addressLine1);
    setCity(b.city);
    setPincode(b.pincode);
    setStateCode(b.stateCode || "09");
    setGstin(b.gstin || "");
    setAdvanceWindowDays(b.advanceBookingWindowDays ?? 30);
    setVisitsPerMonth(b.visitsPerMonth ? String(b.visitsPerMonth) : "");
    setOperatingHours({ ...DEFAULT_HOURS, ...(b.operatingHoursJson || {}) });
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      const payload = {
        ...(editingBranch ? { id: editingBranch.id } : {}),
        name,
        branchCode,
        branchType,
        isPrimary,
        phone,
        wabaPhoneNumber: wabaPhoneNumber.trim() || null,
        addressLine1,
        city,
        pincode,
        stateCode,
        gstin: gstin.trim() || null,
        advanceBookingWindowDays: Number(advanceWindowDays) || 30,
        visitsPerMonth: visitsPerMonth.trim() ? Number(visitsPerMonth) : null,
        operatingHoursJson: operatingHours,
      };

      const res = await fetch("/api/crm/branches", {
        method: editingBranch ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to save branch");
      }

      toast.success(editingBranch ? "Branch updated successfully" : "Branch created successfully");
      setIsModalOpen(false);
      await fetchBranches();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("hms-branches-updated"));
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error saving branch");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (b: BranchRecord) => {
    try {
      const res = await fetch("/api/crm/branches", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: b.id, isActive: !b.isActive }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update branch status");
      }
      toast.success(`${b.name} ${b.isActive ? "deactivated" : "activated"}`);
      await fetchBranches();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("hms-branches-updated"));
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to update status");
    }
  };

  const primaryCount = branches.filter((b) => b.branchType === "PRIMARY" && b.isActive).length;
  const outstationCount = branches.filter((b) => b.branchType === "OUTSTATION" && b.isActive).length;
  const wabaCount = new Set(branches.map((b) => b.wabaPhoneNumber).filter(Boolean)).size;

  return (
    <div className="space-y-4 w-full max-w-6xl mx-auto">
      <SettingsNav
        title="Multi-Branch Locations & Operating Hours"
        description="Manage primary clinics, outstation camp locations, WhatsApp routing numbers, operating hours, and advance booking windows"
        action={
          <Button
            onClick={openCreateModal}
            className="h-8 px-3 text-xs bg-[#2563EB] hover:bg-blue-700 text-white cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            Add Branch
          </Button>
        }
      />

      {/* Compact KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Card className="border-slate-200 shadow-2xs">
          <CardContent className="p-3.5">
            <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              Total Branches
            </div>
            <div className="text-xl font-bold text-slate-900 mt-1">{branches.length}</div>
            <div className="text-[11px] text-slate-400">Configured clinic locations</div>
          </CardContent>
        </Card>
        <Card className="border-slate-200 shadow-2xs">
          <CardContent className="p-3.5">
            <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              Primary Clinics
            </div>
            <div className="text-xl font-bold text-blue-600 mt-1">{primaryCount}</div>
            <div className="text-[11px] text-slate-400">Daily Mon–Sat centers</div>
          </CardContent>
        </Card>
        <Card className="border-slate-200 shadow-2xs">
          <CardContent className="p-3.5">
            <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              Outstation Camps
            </div>
            <div className="text-xl font-bold text-amber-600 mt-1">{outstationCount}</div>
            <div className="text-[11px] text-slate-400">Periodic camp visits</div>
          </CardContent>
        </Card>
        <Card className="border-slate-200 shadow-2xs">
          <CardContent className="p-3.5">
            <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              WABA Numbers
            </div>
            <div className="text-xl font-bold text-emerald-600 mt-1">{wabaCount}</div>
            <div className="text-[11px] text-slate-400">Distinct clinic routing lines</div>
          </CardContent>
        </Card>
      </div>

      {/* Responsive Table (Desktop/Tablet) & Stacked Cards (Mobile) */}
      <Card className="border-slate-200 shadow-2xs overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">Loading clinic branches...</div>
        ) : branches.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No branches configured yet. Click &quot;Add Branch&quot; to register your first clinic location.
          </div>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-slate-100">
              {branches.map((b) => (
                <div key={b.id} className="p-3.5 space-y-2 bg-white">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                        <span>{b.name}</span>
                        {b.isPrimary && (
                          <Badge className="bg-blue-50 text-blue-700 border-blue-200 text-[10px]">
                            HQ Primary
                          </Badge>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                        {b.branchCode} • {b.city}
                      </div>
                    </div>
                    <Badge
                      className={
                        b.branchType === "OUTSTATION"
                          ? "bg-amber-50 text-amber-700 border-amber-200 text-[10px]"
                          : "bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]"
                      }
                    >
                      {b.branchType}
                    </Badge>
                  </div>
                  <div className="text-[11px] text-slate-600 space-y-1">
                    <div className="flex items-center gap-1.5 font-mono">
                      <Phone className="h-3 w-3 text-slate-400" />
                      <span>{b.wabaPhoneNumber || b.phone}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Clock className="h-3 w-3 text-slate-400" />
                      <span>{summarizeHours(b.operatingHoursJson)}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <CalendarRange className="h-3 w-3 text-slate-400" />
                      <span>
                        Window: {b.advanceBookingWindowDays}d ahead
                        {b.visitsPerMonth ? ` • ${b.visitsPerMonth} visits/month` : ""}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openEditModal(b)}
                      className="h-9 px-3 text-xs cursor-pointer"
                    >
                      <Edit3 className="h-3 w-3 mr-1" /> Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleToggleActive(b)}
                      className="h-9 px-3 text-xs text-slate-600 cursor-pointer"
                    >
                      <Power className="h-3 w-3 mr-1" />
                      {b.isActive ? "Deactivate" : "Activate"}
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <TableHead className="text-xs font-semibold text-slate-700">Branch &amp; Code</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Type</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Phone / WABA Line</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Operating Hours</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Booking Rules</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Status</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {branches.map((b) => (
                    <TableRow key={b.id}>
                      <TableCell className="py-2.5 px-4">
                        <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                          <span>{b.name}</span>
                          {b.isPrimary && (
                            <Badge className="bg-blue-50 text-blue-700 border-blue-200 text-[10px]">
                              HQ
                            </Badge>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {b.branchCode} • {b.city} ({b.pincode})
                        </div>
                      </TableCell>
                      <TableCell className="py-2.5 px-4">
                        <Badge
                          className={
                            b.branchType === "OUTSTATION"
                              ? "bg-amber-50 text-amber-700 border-amber-200 text-[10px]"
                              : "bg-blue-50 text-blue-700 border-blue-200 text-[10px]"
                          }
                        >
                          {b.branchType}
                        </Badge>
                      </TableCell>
                      <TableCell className="py-2.5 px-4 font-mono text-xs text-slate-700">
                        <div>{b.phone}</div>
                        {b.wabaPhoneNumber && (
                          <div className="text-[10px] text-emerald-700">WABA: {b.wabaPhoneNumber}</div>
                        )}
                      </TableCell>
                      <TableCell className="py-2.5 px-4 text-xs text-slate-600">
                        {summarizeHours(b.operatingHoursJson)}
                      </TableCell>
                      <TableCell className="py-2.5 px-4 text-xs text-slate-600">
                        <div>Advance: {b.advanceBookingWindowDays} days</div>
                        {b.visitsPerMonth && (
                          <div className="text-[10px] font-semibold text-amber-700">
                            {b.visitsPerMonth} visits / month
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="py-2.5 px-4">
                        {b.isActive ? (
                          <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]">
                            <CheckCircle2 className="h-3 w-3 mr-1" /> Active
                          </Badge>
                        ) : (
                          <Badge className="bg-slate-100 text-slate-500 border-slate-200 text-[10px]">
                            <XCircle className="h-3 w-3 mr-1" /> Inactive
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="py-2.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openEditModal(b)}
                            className="h-7 px-2 text-xs cursor-pointer"
                          >
                            <Edit3 className="h-3 w-3 mr-1" /> Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleToggleActive(b)}
                            className="h-7 px-2 text-xs text-slate-600 hover:text-rose-600 cursor-pointer"
                          >
                            <Power className="h-3 w-3" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </Card>

      {/* Create / Edit Branch Dialog */}
      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-2xl max-h-[90vh] overflow-y-auto p-4 sm:p-5">
          <DialogHeader className="pb-2">
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Building2 className="h-4 w-4 text-[#2563EB]" />
              {editingBranch ? `Edit Branch: ${editingBranch.name}` : "Register New Clinic Branch"}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Configure branch location, operating hours, WABA routing phone, and advance booking limits.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={handleSave}
            onKeyDown={(e) => handleEnterNavigation(e)}
            className="space-y-3.5"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="text-xs font-medium text-slate-700 block mb-1">Branch Name *</label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Visual Eyez India — Noida"
                  className="h-9 text-[13px]"
                  required
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Branch Code *</label>
                <Input
                  value={branchCode}
                  onChange={(e) => setBranchCode(e.target.value.toUpperCase())}
                  placeholder="e.g. NOIDA"
                  className="h-9 text-[13px] font-mono uppercase"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Branch Type</label>
                <select
                  value={branchType}
                  onChange={(e) => setBranchType(e.target.value as "PRIMARY" | "OUTSTATION")}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-[13px]"
                >
                  <option value="PRIMARY">PRIMARY (Daily Clinic)</option>
                  <option value="OUTSTATION">OUTSTATION (Monthly Camp)</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">
                  Advance Booking Window (Days)
                </label>
                <Input
                  type="number"
                  min={1}
                  max={365}
                  value={advanceWindowDays}
                  onChange={(e) => setAdvanceWindowDays(Number(e.target.value))}
                  className="h-9 text-[13px]"
                  required
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">
                  Monthly Visits (Outstation)
                </label>
                <Input
                  type="number"
                  min={1}
                  max={31}
                  value={visitsPerMonth}
                  onChange={(e) => setVisitsPerMonth(e.target.value)}
                  placeholder="e.g. 2 (optional)"
                  className="h-9 text-[13px]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Display Phone *</label>
                <Input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 120 4730505"
                  className="h-9 text-[13px] font-mono"
                  required
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">
                  WABA Routing Number (E.164)
                </label>
                <Input
                  value={wabaPhoneNumber}
                  onChange={(e) => setWabaPhoneNumber(e.target.value)}
                  placeholder="+911204730505"
                  className="h-9 text-[13px] font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="text-xs font-medium text-slate-700 block mb-1">Address Line 1 *</label>
                <Input
                  value={addressLine1}
                  onChange={(e) => setAddressLine1(e.target.value)}
                  placeholder="Clinic street address"
                  className="h-9 text-[13px]"
                  required
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">City *</label>
                <Input
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Noida"
                  className="h-9 text-[13px]"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Pincode *</label>
                <Input
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value)}
                  placeholder="201301"
                  className="h-9 text-[13px] font-mono"
                  required
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">GST State Code</label>
                <Input
                  value={stateCode}
                  onChange={(e) => setStateCode(e.target.value)}
                  maxLength={2}
                  placeholder="09"
                  className="h-9 text-[13px] font-mono"
                />
              </div>
              <div className="col-span-2 sm:col-span-1 flex items-end pb-1.5">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isPrimary}
                    onChange={(e) => setIsPrimary(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                  <span>Primary HQ Branch</span>
                </label>
              </div>
            </div>

            {/* Operating Hours Grid */}
            <div className="pt-2 border-t border-slate-100">
              <div className="text-xs font-semibold text-slate-800 mb-2">
                Branch Operating Hours (Mon–Sun)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
                {DAYS.map((day) => {
                  const cfg = operatingHours[day] || { start: "09:30", end: "19:00", enabled: true };
                  return (
                    <div
                      key={day}
                      className={`p-2 rounded-lg border text-xs ${
                        cfg.enabled ? "bg-white border-slate-200" : "bg-slate-50 border-slate-100 opacity-60"
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="font-semibold capitalize">{day.slice(0, 3)}</span>
                        <input
                          type="checkbox"
                          checked={cfg.enabled}
                          onChange={(e) =>
                            setOperatingHours((prev) => ({
                              ...prev,
                              [day]: { ...cfg, enabled: e.target.checked },
                            }))
                          }
                          className="h-3.5 w-3.5 rounded text-blue-600"
                        />
                      </div>
                      <Input
                        type="time"
                        value={cfg.start}
                        disabled={!cfg.enabled}
                        onChange={(e) =>
                          setOperatingHours((prev) => ({
                            ...prev,
                            [day]: { ...cfg, start: e.target.value },
                          }))
                        }
                        className="h-7 text-[11px] px-1 mb-1 font-mono"
                      />
                      <Input
                        type="time"
                        value={cfg.end}
                        disabled={!cfg.enabled}
                        onChange={(e) =>
                          setOperatingHours((prev) => ({
                            ...prev,
                            [day]: { ...cfg, end: e.target.value },
                          }))
                        }
                        className="h-7 text-[11px] px-1 font-mono"
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsModalOpen(false)}
                className="h-8 text-xs cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={saving}
                className="h-8 text-xs bg-[#2563EB] hover:bg-blue-700 text-white cursor-pointer"
              >
                {saving ? "Saving..." : editingBranch ? "Save Changes" : "Create Branch"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
