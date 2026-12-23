"use client";

import * as React from "react";
import {
  Plus,
  Edit3,
  Upload,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Building2,
  ShieldCheck,
  Star,
  Ban,
} from "lucide-react";
import { SettingsNav } from "@/components/shell/SettingsNav";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { INDIAN_STATES } from "@/lib/indian-states";
import { toast } from "sonner";

export interface BillingEntityDTO {
  id: string;
  organizationId: string;
  name: string;
  legalName: string | null;
  code: string;
  invoicePrefix: string;
  nextInvoiceSeq: number;
  logoUrl: string | null;
  isGstEnabled: boolean;
  defaultGstMode: "exempt" | "exclude" | "include";
  gstin: string | null;
  stateCode: string;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  pincode: string | null;
  phone: string | null;
  email: string | null;
  bannerTitle: string | null;
  isDefault: boolean;
  isActive: boolean;
  sortOrder: number;
}

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

interface EntityFormState {
  name: string;
  legalName: string;
  code: string;
  invoicePrefix: string;
  isGstEnabled: boolean;
  defaultGstMode: "exempt" | "exclude" | "include";
  gstin: string;
  stateCode: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  pincode: string;
  phone: string;
  email: string;
  bannerTitle: string;
  isDefault: boolean;
  isActive: boolean;
}

const EMPTY_FORM: EntityFormState = {
  name: "",
  legalName: "",
  code: "",
  invoicePrefix: "",
  isGstEnabled: true,
  defaultGstMode: "exclude",
  gstin: "",
  stateCode: "09",
  addressLine1: "",
  addressLine2: "",
  city: "",
  pincode: "",
  phone: "",
  email: "",
  bannerTitle: "TAX INVOICE",
  isDefault: false,
  isActive: true,
};

export default function BillingEntitiesSettingsPage() {
  const [entities, setEntities] = React.useState<BillingEntityDTO[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<BillingEntityDTO | null>(null);
  const [form, setForm] = React.useState<EntityFormState>(EMPTY_FORM);
  const [saving, setSaving] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [uploadingId, setUploadingId] = React.useState<string | null>(null);

  const loadEntities = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/crm/settings/billing-entities?includeInactive=true");
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && Array.isArray(data.entities)) {
        setEntities(data.entities);
      }
    } catch {
      toast.error("Failed to load billing entities");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadEntities();
  }, [loadEntities]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (entity: BillingEntityDTO) => {
    setEditing(entity);
    setForm({
      name: entity.name,
      legalName: entity.legalName || "",
      code: entity.code,
      invoicePrefix: entity.invoicePrefix,
      isGstEnabled: entity.isGstEnabled,
      defaultGstMode: entity.defaultGstMode,
      gstin: entity.gstin || "",
      stateCode: entity.stateCode || "09",
      addressLine1: entity.addressLine1 || "",
      addressLine2: entity.addressLine2 || "",
      city: entity.city || "",
      pincode: entity.pincode || "",
      phone: entity.phone || "",
      email: entity.email || "",
      bannerTitle: entity.bannerTitle || (entity.isGstEnabled ? "TAX INVOICE" : "OPD BILL"),
      isDefault: entity.isDefault,
      isActive: entity.isActive,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!form.name.trim()) {
      setFormError("Display name is required.");
      return;
    }
    if (!form.code.trim() || !form.invoicePrefix.trim()) {
      setFormError("Entity code and invoice prefix are required.");
      return;
    }
    const cleanGstin = form.gstin.trim().toUpperCase();
    if (cleanGstin && !GSTIN_REGEX.test(cleanGstin)) {
      setFormError("Invalid 15-character Indian GSTIN format.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        legalName: form.legalName.trim() || null,
        code: form.code.trim().toUpperCase(),
        invoicePrefix: form.invoicePrefix.trim().toUpperCase(),
        isGstEnabled: form.isGstEnabled,
        defaultGstMode: form.isGstEnabled ? form.defaultGstMode : "exempt",
        gstin: cleanGstin || null,
        stateCode: form.stateCode || "09",
        addressLine1: form.addressLine1.trim() || null,
        addressLine2: form.addressLine2.trim() || null,
        city: form.city.trim() || null,
        pincode: form.pincode.trim() || null,
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        bannerTitle: form.bannerTitle.trim() || null,
        isDefault: form.isDefault,
        isActive: form.isActive,
      };

      const url = editing
        ? `/api/crm/settings/billing-entities/${editing.id}`
        : "/api/crm/settings/billing-entities";
      const method = editing ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to save billing entity");
      }

      toast.success(
        editing ? `Updated ${form.name}` : `Added billing entity ${form.name}`
      );
      setModalOpen(false);
      await loadEntities();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to save entity");
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = async (entityId: string, file: File) => {
    setUploadingId(entityId);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`/api/crm/settings/billing-entities/${entityId}/logo`, {
        method: "POST",
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to upload logo");
      }
      toast.success("Entity logo updated");
      await loadEntities();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Logo upload failed");
    } finally {
      setUploadingId(null);
    }
  };

  const handleDeactivate = async (entity: BillingEntityDTO) => {
    try {
      const res = await fetch(`/api/crm/settings/billing-entities/${entity.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !entity.isActive, isDefault: false }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update status");
      }
      toast.success(
        entity.isActive ? `${entity.name} deactivated` : `${entity.name} activated`
      );
      await loadEntities();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed");
    }
  };

  const currentYear = new Date().getFullYear();

  return (
    <div className="space-y-5">
      <SettingsNav
        title="Billing Entities & Sister Organizations"
        description="Manage separate billing entities (e.g. Visual Eyez non-GST clinical & Re Vision GST optical), custom logos, invoice prefixes, and GST details."
        action={
          <Button
            type="button"
            size="sm"
            onClick={openCreate}
            className="h-8 gap-1.5 rounded-lg bg-[#2563EB] text-xs font-semibold hover:bg-blue-700"
          >
            <Plus className="h-3.5 w-3.5" /> Add Billing Entity
          </Button>
        }
      />

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="crm-shimmer h-44 rounded-xl" />
          <div className="crm-shimmer h-44 rounded-xl" />
        </div>
      ) : entities.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <Building2 className="mx-auto h-8 w-8 text-slate-400" />
          <h3 className="mt-3 text-sm font-semibold text-slate-900">
            No custom billing entities yet
          </h3>
          <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
            By default, billing uses your primary Clinic Profile. Add sister organizations
            (such as a separate GST optical entity alongside a non-GST clinical entity) to
            switch seamlessly on the Billing page.
          </p>
          <Button
            type="button"
            size="sm"
            onClick={openCreate}
            className="mt-4 h-8 gap-1.5 rounded-lg bg-[#2563EB] text-xs font-semibold hover:bg-blue-700"
          >
            <Plus className="h-3.5 w-3.5" /> Create First Entity
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {entities.map((entity) => {
            const nextNo = `${entity.invoicePrefix}-${currentYear}-${String(
              entity.nextInvoiceSeq
            ).padStart(4, "0")}`;
            const stateObj = INDIAN_STATES.find((s) => s.code === entity.stateCode);
            const addressPreview = [
              entity.addressLine1,
              entity.addressLine2,
              entity.city,
              entity.pincode,
            ]
              .filter(Boolean)
              .join(", ");

            return (
              <div
                key={entity.id}
                className={`flex flex-col justify-between rounded-xl border bg-white p-5 shadow-2xs transition-colors ${
                  entity.isActive ? "border-slate-200" : "border-slate-200 bg-slate-50 opacity-75"
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-1.5">
                        {entity.logoUrl ? (
                          <img
                            src={entity.logoUrl}
                            alt={entity.name}
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <Building2 className="h-6 w-6 text-slate-400" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="truncate text-sm font-bold text-slate-900">
                            {entity.name}
                          </h3>
                          <Badge variant="outline" className="font-mono text-[10px]">
                            {entity.code}
                          </Badge>
                          {entity.isDefault && (
                            <Badge className="bg-blue-50 text-[#2563EB] border border-blue-200 text-[10px] gap-1">
                              <Star className="h-2.5 w-2.5" /> Default
                            </Badge>
                          )}
                          {!entity.isActive && (
                            <Badge variant="outline" className="text-[10px] text-slate-500">
                              Inactive
                            </Badge>
                          )}
                        </div>
                        {entity.legalName && (
                          <p className="mt-0.5 truncate text-xs text-slate-500">
                            {entity.legalName}
                          </p>
                        )}
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          {entity.isGstEnabled ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                              <ShieldCheck className="h-3 w-3" />
                              GST Enabled ({entity.defaultGstMode.toUpperCase()})
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                              <Ban className="h-3 w-3" />
                              GST Exempt (Non-GST)
                            </span>
                          )}
                          <span className="font-mono text-[10px] text-slate-500">
                            Next: {nextNo}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2 rounded-lg border border-slate-100 bg-slate-50/70 p-3 text-xs sm:grid-cols-2">
                    <div>
                      <span className="text-[11px] font-medium text-slate-500">GSTIN</span>
                      <p className="font-mono font-semibold text-slate-800">
                        {entity.gstin || (entity.isGstEnabled ? "Not set" : "Not applicable")}
                      </p>
                    </div>
                    <div>
                      <span className="text-[11px] font-medium text-slate-500">State</span>
                      <p className="font-medium text-slate-800">
                        {stateObj ? `${stateObj.code} - ${stateObj.name}` : entity.stateCode}
                      </p>
                    </div>
                    <div>
                      <span className="text-[11px] font-medium text-slate-500">Phone</span>
                      <p className="text-slate-800 tabular-nums">{entity.phone || "—"}</p>
                    </div>
                    <div>
                      <span className="text-[11px] font-medium text-slate-500">Banner Title</span>
                      <p className="font-medium text-slate-800">
                        {entity.bannerTitle || (entity.isGstEnabled ? "TAX INVOICE" : "OPD BILL")}
                      </p>
                    </div>
                    {addressPreview && (
                      <div className="sm:col-span-2">
                        <span className="text-[11px] font-medium text-slate-500">Address</span>
                        <p className="text-slate-700">{addressPreview}</p>
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                    {uploadingId === entity.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                    ) : (
                      <Upload className="h-3.5 w-3.5 text-slate-500" />
                    )}
                    {entity.logoUrl ? "Change Logo" : "Upload Logo"}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      className="hidden"
                      disabled={uploadingId === entity.id}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void handleLogoUpload(entity.id, file);
                        e.target.value = "";
                      }}
                    />
                  </label>

                  <div className="flex items-center gap-1.5">
                    {(() => {
                      const activeCount = entities.filter((e) => e.isActive).length;
                      const isOnlyActive = entity.isActive && activeCount <= 1;
                      return (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isOnlyActive}
                          title={
                            isOnlyActive
                              ? "At least one active billing entity is required"
                              : undefined
                          }
                          onClick={() => handleDeactivate(entity)}
                          className="h-8 rounded-lg text-xs text-slate-600 disabled:opacity-50"
                        >
                          {entity.isActive ? "Deactivate" : "Activate"}
                        </Button>
                      );
                    })()}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => openEdit(entity)}
                      className="h-8 gap-1 rounded-lg border-blue-200 text-xs font-semibold text-[#2563EB] hover:bg-blue-50"
                    >
                      <Edit3 className="h-3.5 w-3.5" /> Edit
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900">
              {editing ? `Edit ${editing.name}` : "Add Billing Entity / Sister Organization"}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Configure billing identity, invoice prefix, and GST defaults. Historical invoices
              always preserve a snapshot of the entity details at issue time.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Display Name *
                </label>
                <Input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Re Vision"
                  className="h-9 text-xs"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Legal Name (Optional)
                </label>
                <Input
                  value={form.legalName}
                  onChange={(e) => setForm({ ...form, legalName: e.target.value })}
                  placeholder="e.g. Re Vision Opticals Pvt Ltd"
                  className="h-9 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Entity Code *
                </label>
                <Input
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                  placeholder="e.g. RV"
                  className="h-9 font-mono text-xs uppercase"
                  maxLength={16}
                  required
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Invoice Prefix *
                </label>
                <Input
                  value={form.invoicePrefix}
                  onChange={(e) =>
                    setForm({ ...form, invoicePrefix: e.target.value.toUpperCase() })
                  }
                  placeholder="e.g. RV"
                  className="h-9 font-mono text-xs uppercase"
                  maxLength={12}
                  required
                />
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-semibold text-slate-900">Enable GST Billing</div>
                  <div className="text-[11px] text-slate-500">
                    Keep OFF for non-GST clinical services (Visual Eyez), ON for GST optical
                    products (Re Vision).
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={form.isGstEnabled}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      isGstEnabled: e.target.checked,
                      defaultGstMode: e.target.checked ? "exclude" : "exempt",
                      bannerTitle: e.target.checked ? "TAX INVOICE" : "OPD BILL",
                    })
                  }
                  className="h-4 w-4 accent-[#2563EB]"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-slate-700">
                    Default GST Mode
                  </label>
                  <select
                    value={form.isGstEnabled ? form.defaultGstMode : "exempt"}
                    disabled={!form.isGstEnabled}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        defaultGstMode: e.target.value as "exempt" | "exclude" | "include",
                      })
                    }
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs disabled:bg-slate-100"
                  >
                    <option value="exempt">Exempt (0% Non-GST)</option>
                    <option value="exclude">GST Exclusive</option>
                    <option value="include">GST Inclusive</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-700">State</label>
                  <select
                    value={form.stateCode}
                    onChange={(e) => setForm({ ...form, stateCode: e.target.value })}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs"
                  >
                    {INDIAN_STATES.map((st) => (
                      <option key={st.code} value={st.code}>
                        {st.code} - {st.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-medium text-slate-700">
                    GSTIN {form.isGstEnabled ? "(Recommended for Tax Invoice)" : "(Optional)"}
                  </label>
                  <Input
                    value={form.gstin}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase();
                      setForm((prev) => ({
                        ...prev,
                        gstin: val,
                        stateCode:
                          val.length >= 2 && /^\d{2}/.test(val)
                            ? val.slice(0, 2)
                            : prev.stateCode,
                      }));
                    }}
                    placeholder="09AAAAA0000A1Z5"
                    maxLength={15}
                    className="h-9 font-mono text-xs uppercase"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Banner Title</label>
                <Input
                  value={form.bannerTitle}
                  onChange={(e) => setForm({ ...form, bannerTitle: e.target.value })}
                  placeholder="OPD BILL or TAX INVOICE"
                  className="h-9 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Phone</label>
                <Input
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="Contact number"
                  className="h-9 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Email</label>
                <Input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="billing@entity.com"
                  className="h-9 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">City</label>
                <Input
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  placeholder="Noida"
                  className="h-9 text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block font-semibold text-slate-700">Address Line 1</label>
                <Input
                  value={form.addressLine1}
                  onChange={(e) => setForm({ ...form, addressLine1: e.target.value })}
                  placeholder="Building, street, locality"
                  className="h-9 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Address Line 2</label>
                <Input
                  value={form.addressLine2}
                  onChange={(e) => setForm({ ...form, addressLine2: e.target.value })}
                  placeholder="Landmark / Floor"
                  className="h-9 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Pincode</label>
                <Input
                  value={form.pincode}
                  onChange={(e) => setForm({ ...form, pincode: e.target.value })}
                  placeholder="201301"
                  maxLength={10}
                  className="h-9 text-xs tabular-nums"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isDefault}
                onChange={(e) => setForm({ ...form, isDefault: e.target.checked })}
                className="h-4 w-4 accent-[#2563EB]"
              />
              Set as default billing entity on /billing
            </label>

            {formError && (
              <div className="flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs font-medium text-rose-700">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setModalOpen(false)}
                className="h-8 rounded-lg text-xs"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={saving}
                className="h-8 gap-1.5 rounded-lg bg-[#2563EB] text-xs font-semibold hover:bg-blue-700"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                {editing ? "Save Changes" : "Create Entity"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
