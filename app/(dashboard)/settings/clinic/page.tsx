"use client";

import * as React from "react";
import Link from "next/link";
import {
  Building2,
  Clock,
  PhoneCall,
  Save,
  CheckCircle2,
  AlertCircle,
  KeyRound,
  Shield,
  FileSpreadsheet,
  Globe,
  Upload,
  Trash2,
  MapPin,
  Phone,
  Mail,
  ExternalLink,
} from "lucide-react";
import { SettingsNav } from "@/components/shell/SettingsNav";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { validateGstin, getStateFromGstin } from "@/utils/gstin";

const DAYS_OF_WEEK = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

interface ClinicBranchSummary {
  id: string;
  name: string;
  branchCode: string;
  branchType: "PRIMARY" | "OUTSTATION";
  isPrimary: boolean;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  pincode: string;
  phone: string;
  email: string | null;
  gstin: string | null;
  isActive: boolean;
}

export default function ClinicSettingsPage() {
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [uploadingLogo, setUploadingLogo] = React.useState(false);

  // Organization identity & branding state
  const [clinicName, setClinicName] = React.useState("");
  const [legalName, setLegalName] = React.useState("");
  const [clinicCode, setClinicCode] = React.useState("");
  const [primaryContactPhone, setPrimaryContactPhone] = React.useState("");
  const [primaryContactEmail, setPrimaryContactEmail] = React.useState("");
  const [logoUrl, setLogoUrl] = React.useState<string | null>(null);
  const [branches, setBranches] = React.useState<ClinicBranchSummary[]>([]);

  // Clinic profile form state
  const [timezone, setTimezone] = React.useState("Asia/Kolkata");
  const [defaultSlotMinutes, setDefaultSlotMinutes] = React.useState(15);
  const [invoicePrefix, setInvoicePrefix] = React.useState("INV");
  const [gstin, setGstin] = React.useState("");
  const [wabaId, setWabaId] = React.useState("");
  const [broadcastWebhookUrl, setBroadcastWebhookUrl] = React.useState("");
  const [broadcastApiKey, setBroadcastApiKey] = React.useState("");
  const [hasBroadcastApiKey, setHasBroadcastApiKey] = React.useState(false);

  const [workingHours, setWorkingHours] = React.useState<
    Record<string, { start: string; end: string; enabled: boolean }>
  >({
    monday: { start: "09:00", end: "18:00", enabled: true },
    tuesday: { start: "09:00", end: "18:00", enabled: true },
    wednesday: { start: "09:00", end: "18:00", enabled: true },
    thursday: { start: "09:00", end: "18:00", enabled: true },
    friday: { start: "09:00", end: "18:00", enabled: true },
    saturday: { start: "09:00", end: "14:00", enabled: true },
    sunday: { start: "10:00", end: "13:00", enabled: false },
  });

  const isGstinValid = React.useMemo(() => (!gstin ? true : validateGstin(gstin)), [gstin]);
  const gstinState = React.useMemo(() => (gstin ? getStateFromGstin(gstin) : null), [gstin]);

  React.useEffect(() => {
    let active = true;
    async function loadProfile() {
      try {
        const res = await fetch("/api/crm/settings/clinic");
        const data = await res.json();
        if (!active) return;
        if (data.success && data.organization) {
          const org = data.organization;
          setClinicName(org.name || "");
          setLegalName(org.legalName || "");
          setClinicCode(org.code || "");
          setPrimaryContactPhone(org.primaryContactPhone || "");
          setPrimaryContactEmail(org.primaryContactEmail || "");
          setLogoUrl(org.logoUrl || null);
        }
        if (data.success && Array.isArray(data.branches)) {
          setBranches(data.branches);
        }
        if (data.success && data.profile) {
          const p = data.profile;
          setTimezone(p.timezone || "Asia/Kolkata");
          setDefaultSlotMinutes(p.defaultSlotMinutes || 15);
          setInvoicePrefix(p.invoicePrefix || "INV");
          setGstin(p.gstin || "");
          setWabaId(p.wabaId || "");
          setBroadcastWebhookUrl(p.broadcastWebhookUrl || "");
          setHasBroadcastApiKey(p.hasBroadcastApiKey);
          if (p.workingHoursJson) {
            setWorkingHours((prev) => ({ ...prev, ...p.workingHoursJson }));
          }
        }
      } catch {
        if (active) toast.error("Failed to load clinic settings");
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadProfile();
    return () => {
      active = false;
    };
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (gstin && !isGstinValid) {
      toast.error("Please provide a valid 15-character GSTIN or leave blank");
      return;
    }

    try {
      setSaving(true);
      const payload: Record<string, unknown> = {
        clinicName: clinicName.trim() || undefined,
        legalName: legalName.trim() || null,
        code: clinicCode.trim() || null,
        primaryContactPhone: primaryContactPhone.trim() || null,
        primaryContactEmail: primaryContactEmail.trim() || null,
        timezone,
        defaultSlotMinutes: Number(defaultSlotMinutes),
        invoicePrefix,
        gstin: gstin.trim() || null,
        wabaId: wabaId.trim() || null,
        broadcastWebhookUrl: broadcastWebhookUrl.trim() || null,
        workingHoursJson: workingHours,
      };

      if (broadcastApiKey.trim()) {
        payload.broadcastApiKey = broadcastApiKey.trim();
      }

      const res = await fetch("/api/crm/settings/clinic", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update settings");
      }

      toast.success("Clinic settings saved successfully");
      setBroadcastApiKey("");
      if (data.profile) {
        setHasBroadcastApiKey(data.profile.hasBroadcastApiKey);
      }
      window.dispatchEvent(new Event("clinic-branding-updated"));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Error saving settings";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const formData = new FormData();
    formData.append("file", file);

    try {
      setUploadingLogo(true);
      const res = await fetch("/api/crm/settings/clinic/logo", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to upload clinic logo");
      }
      setLogoUrl(data.logoUrl);
      toast.success("Clinic logo updated");
      window.dispatchEvent(new Event("clinic-branding-updated"));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Logo upload failed");
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleRemoveLogo = async () => {
    try {
      setUploadingLogo(true);
      const res = await fetch("/api/crm/settings/clinic/logo", {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to remove logo");
      }
      setLogoUrl(null);
      toast.success("Clinic logo removed");
      window.dispatchEvent(new Event("clinic-branding-updated"));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to remove logo");
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleHourChange = (
    day: string,
    field: "start" | "end" | "enabled",
    val: string | boolean
  ) => {
    setWorkingHours((prev) => ({
      ...prev,
      [day]: {
        ...prev[day],
        [field]: val,
      },
    }));
  };

  return (
    <div className="space-y-4 max-w-6xl mx-auto">
      {/* Unified Settings Navigation Header */}
      <SettingsNav
        title="Clinic Settings & Operational Profile"
        description="Configure clinic operating parameters, working hours, and third-party integrations"
      />

      {loading ? (
        <div className="p-8 text-center text-sm text-slate-500">Loading clinic settings...</div>
      ) : (
        <form onSubmit={handleSave} className="space-y-4">
          {/* Clinic Identity & Logo Card */}
          <Card className="border-slate-200 shadow-2xs">
            <CardHeader className="p-3.5 pb-2">
              <CardTitle className="text-sm font-semibold flex items-center gap-2 text-slate-800">
                <Building2 className="h-4 w-4 text-blue-600" />
                Clinic Identity &amp; Brand Logo
              </CardTitle>
              <CardDescription className="text-xs">
                Primary clinic name, contact details, and logo displayed across the app header &amp; printouts
              </CardDescription>
            </CardHeader>
            <CardContent className="p-3.5 pt-1 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="h-16 w-40 rounded-lg border border-slate-200 bg-white flex items-center justify-center p-2 overflow-hidden shrink-0">
                  {logoUrl ? (
                    <img
                      src={logoUrl}
                      alt={clinicName || "Clinic Logo"}
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <span className="text-[11px] font-medium text-slate-400">
                      No Logo Uploaded
                    </span>
                  )}
                </div>
                <div className="space-y-1.5 flex-1">
                  <div className="text-xs font-semibold text-slate-800">
                    Clinic Logo (PNG, JPG, WebP, or SVG • Max 2 MB)
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Shown at the top of the left navigation panel instead of the default icon.
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <label className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors">
                      <Upload className="h-3.5 w-3.5" />
                      <span>{uploadingLogo ? "Uploading..." : logoUrl ? "Change Logo" : "Upload Logo"}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                        onChange={handleLogoUpload}
                        disabled={uploadingLogo}
                        className="hidden"
                      />
                    </label>
                    {logoUrl && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={uploadingLogo}
                        onClick={handleRemoveLogo}
                        className="h-8 text-xs text-rose-600 border-rose-200 hover:bg-rose-50 gap-1"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </Button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-700 block mb-1">
                    Clinic Name *
                  </label>
                  <Input
                    value={clinicName}
                    onChange={(e) => setClinicName(e.target.value)}
                    className="h-9 text-[13px]"
                    placeholder="e.g. Visual Eyez India"
                    required
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-700 block mb-1">
                    Legal / Registered Entity Name
                  </label>
                  <Input
                    value={legalName}
                    onChange={(e) => setLegalName(e.target.value)}
                    className="h-9 text-[13px]"
                    placeholder="e.g. Visual Eyez Care Pvt. Ltd."
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-700 block mb-1">
                    Clinic Short Code
                  </label>
                  <Input
                    value={clinicCode}
                    onChange={(e) => setClinicCode(e.target.value.toUpperCase())}
                    className="h-9 text-[13px] font-mono uppercase"
                    placeholder="e.g. VISUAL"
                    maxLength={20}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-700 block mb-1">
                    Primary Contact Phone
                  </label>
                  <Input
                    value={primaryContactPhone}
                    onChange={(e) => setPrimaryContactPhone(e.target.value)}
                    className="h-9 text-[13px]"
                    placeholder="+91 9205240505"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-slate-700 block mb-1">
                    Primary Contact Email
                  </label>
                  <Input
                    type="email"
                    value={primaryContactEmail}
                    onChange={(e) => setPrimaryContactEmail(e.target.value)}
                    className="h-9 text-[13px]"
                    placeholder="care@visualeyez.in"
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Clinic Branches & Addresses Summary Card */}
          <Card className="border-slate-200 shadow-2xs">
            <CardHeader className="p-3.5 pb-2 flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm font-semibold flex items-center gap-2 text-slate-800">
                  <MapPin className="h-4 w-4 text-emerald-600" />
                  Clinic Branches &amp; Addresses ({branches.length})
                </CardTitle>
                <CardDescription className="text-xs">
                  Active clinic locations, contact numbers, and branch GSTINs
                </CardDescription>
              </div>
              <Link
                href="/settings/branches"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-blue-600 hover:bg-blue-50"
              >
                Manage Branches
                <ExternalLink className="h-3 w-3" />
              </Link>
            </CardHeader>
            <CardContent className="p-3.5 pt-1">
              {branches.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                  No clinic branches configured yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {branches.map((br) => (
                    <div
                      key={br.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-bold text-slate-900 truncate">
                          {br.name}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <Badge variant="outline" className="font-mono text-[10px]">
                            {br.branchCode}
                          </Badge>
                          {br.isPrimary && (
                            <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px]">
                              Primary
                            </Badge>
                          )}
                        </div>
                      </div>
                      <div className="text-[11px] text-slate-600">
                        {[br.addressLine1, br.addressLine2, br.city, br.pincode]
                          .filter(Boolean)
                          .join(", ")}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3 w-3 text-slate-400" />
                          {br.phone}
                        </span>
                        {br.email && (
                          <span className="inline-flex items-center gap-1">
                            <Mail className="h-3 w-3 text-slate-400" />
                            {br.email}
                          </span>
                        )}
                        {br.gstin && (
                          <span className="font-mono text-[10px] text-slate-600">
                            GSTIN: {br.gstin}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* General Profile Card */}
            <Card className="border-slate-200 shadow-2xs">
              <CardHeader className="p-3.5 pb-2">
                <CardTitle className="text-sm font-semibold flex items-center gap-2 text-slate-800">
                  <Clock className="h-4 w-4 text-blue-600" />
                  Operational Parameters
                </CardTitle>
                <CardDescription className="text-xs">
                  Timezone, appointment cadence, and billing numbering
                </CardDescription>
              </CardHeader>
              <CardContent className="p-3.5 pt-0 space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-medium text-slate-700 block mb-1">
                      Clinic Timezone
                    </label>
                    <Input
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                      className="h-9 text-[13px]"
                      placeholder="Asia/Kolkata"
                      required
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-700 block mb-1">
                      Slot Duration (Mins)
                    </label>
                    <Input
                      type="number"
                      min={5}
                      max={120}
                      value={defaultSlotMinutes}
                      onChange={(e) => setDefaultSlotMinutes(Number(e.target.value))}
                      className="h-9 text-[13px]"
                      required
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-medium text-slate-700 block mb-1">
                      Invoice Prefix
                    </label>
                    <Input
                      value={invoicePrefix}
                      onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())}
                      className="h-9 text-[13px] uppercase"
                      maxLength={10}
                      required
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-700 block mb-1">
                      GSTIN (Optional)
                    </label>
                    <Input
                      value={gstin}
                      onChange={(e) => setGstin(e.target.value.toUpperCase())}
                      className="h-9 text-[13px] uppercase font-mono"
                      placeholder="27AAAAA0000A1Z5"
                      maxLength={15}
                    />
                    {gstin && !isGstinValid && (
                      <p className="text-[11px] text-red-500 mt-1 flex items-center gap-1">
                        <AlertCircle className="h-3 w-3" /> Invalid GSTIN format
                      </p>
                    )}
                    {gstin && isGstinValid && (
                      <p className="text-[11px] text-emerald-600 mt-1 flex items-center gap-1">
                        <CheckCircle2 className="h-3 w-3" /> State: {gstinState}
                      </p>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* WhatsApp Integration Card */}
            <Card className="border-slate-200 shadow-2xs">
              <CardHeader className="p-3.5 pb-2">
                <CardTitle className="text-sm font-semibold flex items-center justify-between text-slate-800">
                  <span className="flex items-center gap-2">
                    <PhoneCall className="h-4 w-4 text-emerald-600" />
                    WhatsApp Business (WABA) Integration
                  </span>
                  {hasBroadcastApiKey ? (
                    <Badge className="bg-emerald-100 text-emerald-700 border-emerald-200 text-[10px]">
                      Encrypted Key Stored
                    </Badge>
                  ) : (
                    <Badge className="bg-amber-100 text-amber-700 border-amber-200 text-[10px]">
                      Key Not Configured
                    </Badge>
                  )}
                </CardTitle>
                <CardDescription className="text-xs">
                  Automated appointment notifications and patient reminders via Meta Cloud API
                </CardDescription>
              </CardHeader>
              <CardContent className="p-3.5 pt-0 space-y-3">
                <div>
                  <label className="text-xs font-medium text-slate-700 block mb-1">
                    WhatsApp Business Account (WABA) ID
                  </label>
                  <Input
                    value={wabaId}
                    onChange={(e) => setWabaId(e.target.value)}
                    className="h-9 text-[13px] font-mono"
                    placeholder="e.g. 109283746501928"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-700 block mb-1">
                    Broadcast Webhook Callback URL
                  </label>
                  <Input
                    type="url"
                    value={broadcastWebhookUrl}
                    onChange={(e) => setBroadcastWebhookUrl(e.target.value)}
                    className="h-9 text-[13px] font-mono"
                    placeholder="https://api.yourclinic.com/webhooks/whatsapp"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-700 block mb-1">
                    Broadcast API Secret Key
                  </label>
                  <Input
                    type="password"
                    value={broadcastApiKey}
                    onChange={(e) => setBroadcastApiKey(e.target.value)}
                    className="h-9 text-[13px] font-mono"
                    placeholder={hasBroadcastApiKey ? "•••••••••••••••• (Leave blank to keep unchanged)" : "Paste WABA API Key"}
                  />
                  <p className="text-[10px] text-slate-400 mt-1 flex items-center gap-1">
                    <Shield className="h-3 w-3 text-slate-400" />
                    Stored encrypted at rest with AES-256-GCM. Never logged in telemetry.
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Working Hours Card */}
          <Card className="border-slate-200 shadow-2xs">
            <CardHeader className="p-3.5 pb-2">
              <CardTitle className="text-sm font-semibold flex items-center gap-2 text-slate-800">
                <Clock className="h-4 w-4 text-blue-600" />
                Clinic Working Hours
              </CardTitle>
              <CardDescription className="text-xs">
                Weekly opening and closing windows for OPD slot generation
              </CardDescription>
            </CardHeader>
            <CardContent className="p-3.5 pt-0">
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-2.5">
                {DAYS_OF_WEEK.map((day) => {
                  const d = workingHours[day] || { start: "09:00", end: "18:00", enabled: true };
                  return (
                    <div
                      key={day}
                      className={`p-2.5 rounded-lg border text-xs transition-colors ${
                        d.enabled ? "bg-white border-slate-200" : "bg-slate-50 border-slate-100 opacity-60"
                      }`}
                    >
                      <div className="flex items-center justify-between mb-2">
                        <span className="font-semibold capitalize text-slate-800">{day.slice(0, 3)}</span>
                        <label className="flex items-center gap-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={d.enabled}
                            onChange={(e) => handleHourChange(day, "enabled", e.target.checked)}
                            className="rounded border-slate-300 text-blue-600 h-3.5 w-3.5"
                          />
                          <span className="text-[10px] text-slate-500">Open</span>
                        </label>
                      </div>
                      <div className="space-y-1.5">
                        <div>
                          <span className="text-[10px] text-slate-400 block">Start</span>
                          <Input
                            type="time"
                            value={d.start}
                            disabled={!d.enabled}
                            onChange={(e) => handleHourChange(day, "start", e.target.value)}
                            className="h-7 text-xs px-1.5 font-mono"
                          />
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block">End</span>
                          <Input
                            type="time"
                            value={d.end}
                            disabled={!d.enabled}
                            onChange={(e) => handleHourChange(day, "end", e.target.value)}
                            className="h-7 text-xs px-1.5 font-mono"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          {/* Action Footer */}
          <div className="flex items-center justify-end gap-3 pt-2">
            <Button
              type="submit"
              disabled={saving}
              className="h-9 px-4 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
            >
              <Save className="h-3.5 w-3.5 mr-1.5" />
              {saving ? "Saving Changes..." : "Save Clinic Settings"}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
