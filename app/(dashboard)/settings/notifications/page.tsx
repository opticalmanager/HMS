"use client";

import * as React from "react";
import {
  MessageSquareText,
  Zap,
  Search,
  RotateCcw,
  Save,
  Send,
  CheckCircle2,
  AlertCircle,
  Clock,
  Moon,
  Sparkles,
  User,
  Stethoscope,
  Users,
  ExternalLink,
} from "lucide-react";
import { SettingsNav } from "@/components/shell/SettingsNav";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  NOTIFICATION_CATEGORY_LABELS,
  renderNotificationTemplate,
} from "@/lib/whatsapp/default-notification-catalog";
import type { NotificationCategory } from "@/db/schema/notifications";

interface TemplateItem {
  templateKey: string;
  category: NotificationCategory;
  label: string;
  description: string;
  recipientType: "PATIENT" | "DOCTOR" | "STAFF";
  metaTemplateName: string;
  language: string;
  headerText: string | null;
  bodyTemplate: string;
  footerText: string | null;
  availableVariables: string[];
  sampleValues: Record<string, string>;
  isActive: boolean;
  isCustomized: boolean;
  updatedAt: string | null;
}

interface TriggerItem {
  eventType: string;
  category: NotificationCategory;
  label: string;
  description: string;
  isEnabled: boolean;
  isCore: boolean;
  channels: string[];
  recipientRole: "PATIENT" | "DOCTOR" | "BOTH";
  delayMinutes: number;
  respectQuietHours: boolean;
  templateKey: string;
  updatedAt: string | null;
}

const CATEGORIES: Array<"ALL" | NotificationCategory> = [
  "ALL",
  "APPOINTMENT",
  "DOCTOR_ALERT",
  "CLINICAL_RX",
  "BILLING",
  "REMINDER_FOLLOWUP",
  "WAITLIST_ENQUIRY",
];

function formatWhatsAppPreviewHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\*([^*]+)\*/g, "<strong>$1</strong>")
    .replace(/_([^_]+)_/g, "<em>$1</em>")
    .replace(/\n/g, "<br />");
}

export default function NotificationSettingsPage() {
  const [activeTab, setActiveTab] = React.useState<"templates" | "triggers">(
    "templates"
  );
  const [loading, setLoading] = React.useState(true);
  const [templates, setTemplates] = React.useState<TemplateItem[]>([]);
  const [triggers, setTriggers] = React.useState<TriggerItem[]>([]);

  const [categoryFilter, setCategoryFilter] = React.useState<
    "ALL" | NotificationCategory
  >("ALL");
  const [searchQuery, setSearchQuery] = React.useState("");

  // Template editor state
  const [selectedKey, setSelectedKey] = React.useState<string>(
    "appointment.confirmed"
  );
  const [draftMetaName, setDraftMetaName] = React.useState("");
  const [draftHeader, setDraftHeader] = React.useState("");
  const [draftBody, setDraftBody] = React.useState("");
  const [draftFooter, setDraftFooter] = React.useState("");
  const [draftActive, setDraftActive] = React.useState(true);
  const [savingTemplate, setSavingTemplate] = React.useState(false);

  // Test WhatsApp state
  const [showTestBox, setShowTestBox] = React.useState(false);
  const [testPhone, setTestPhone] = React.useState("");
  const [sendingTest, setSendingTest] = React.useState(false);

  // Saving trigger key
  const [savingTriggerKey, setSavingTriggerKey] = React.useState<string | null>(
    null
  );
  const [toast, setToast] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const bodyTextareaRef = React.useRef<HTMLTextAreaElement | null>(null);

  const showToast = React.useCallback(
    (type: "success" | "error", text: string) => {
      setToast({ type, text });
      setTimeout(() => setToast(null), 3500);
    },
    []
  );

  const loadConfig = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/crm/settings/notifications", {
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) {
        setTemplates(Array.isArray(data.templates) ? data.templates : []);
        setTriggers(Array.isArray(data.triggers) ? data.triggers : []);
      } else {
        showToast("error", data.error || "Failed to load notification settings");
      }
    } catch {
      showToast("error", "Network error loading notification settings");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  React.useEffect(() => {
    void Promise.resolve().then(() => loadConfig());
  }, [loadConfig]);

  const selectedTemplate = React.useMemo(
    () =>
      templates.find((t) => t.templateKey === selectedKey) || templates[0] || null,
    [templates, selectedKey]
  );

  React.useEffect(() => {
    if (!selectedTemplate) return;
    void Promise.resolve().then(() => {
      setDraftMetaName(selectedTemplate.metaTemplateName || "");
      setDraftHeader(selectedTemplate.headerText || "");
      setDraftBody(selectedTemplate.bodyTemplate || "");
      setDraftFooter(selectedTemplate.footerText || "");
      setDraftActive(selectedTemplate.isActive);
    });
  }, [selectedTemplate]);

  const filteredTemplates = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return templates.filter((t) => {
      if (categoryFilter !== "ALL" && t.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        t.label.toLowerCase().includes(q) ||
        t.templateKey.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q)
      );
    });
  }, [templates, categoryFilter, searchQuery]);

  const filteredTriggers = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return triggers.filter((t) => {
      if (categoryFilter !== "ALL" && t.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        t.label.toLowerCase().includes(q) ||
        t.eventType.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q)
      );
    });
  }, [triggers, categoryFilter, searchQuery]);

  const insertVariable = (varName: string) => {
    const token = `{{${varName}}}`;
    const el = bodyTextareaRef.current;
    if (!el) {
      setDraftBody((prev) => `${prev}${prev.endsWith(" ") ? "" : " "}${token}`);
      return;
    }
    const start = el.selectionStart ?? draftBody.length;
    const end = el.selectionEnd ?? draftBody.length;
    const next = draftBody.slice(0, start) + token + draftBody.slice(end);
    setDraftBody(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const handleSaveTemplate = async () => {
    if (!selectedTemplate) return;
    setSavingTemplate(true);
    try {
      const res = await fetch("/api/crm/settings/notifications", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_template",
          templateKey: selectedTemplate.templateKey,
          metaTemplateName: draftMetaName.trim(),
          headerText: draftHeader.trim() || null,
          bodyTemplate: draftBody,
          footerText: draftFooter.trim() || null,
          isActive: draftActive,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) {
        if (Array.isArray(data.templates)) setTemplates(data.templates);
        if (Array.isArray(data.triggers)) setTriggers(data.triggers);
        showToast("success", `"${selectedTemplate.label}" template saved.`);
      } else {
        showToast("error", data.error || "Failed to save template");
      }
    } catch {
      showToast("error", "Network error saving template");
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleResetTemplate = async () => {
    if (!selectedTemplate) return;
    setSavingTemplate(true);
    try {
      const res = await fetch("/api/crm/settings/notifications", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reset_template",
          templateKey: selectedTemplate.templateKey,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) {
        if (Array.isArray(data.templates)) setTemplates(data.templates);
        showToast("success", "Restored default WhatsApp template.");
      } else {
        showToast("error", data.error || "Failed to reset template");
      }
    } catch {
      showToast("error", "Network error resetting template");
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleSendTest = async () => {
    if (!selectedTemplate || !testPhone.trim()) {
      showToast("error", "Enter a valid WhatsApp mobile number to test.");
      return;
    }
    setSendingTest(true);
    try {
      const res = await fetch("/api/crm/settings/notifications/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          templateKey: selectedTemplate.templateKey,
          recipientPhone: testPhone.trim(),
          bodyOverride: renderNotificationTemplate(
            draftBody,
            selectedTemplate.sampleValues || {}
          ),
          headerOverride: draftHeader.trim() || null,
          footerOverride: draftFooter.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) {
        showToast(
          "success",
          `Test WhatsApp queued (${data.dispatch?.sent ?? 0} sent immediately).`
        );
        setShowTestBox(false);
      } else {
        showToast("error", data.error || "Failed to send test WhatsApp");
      }
    } catch {
      showToast("error", "Network error sending test WhatsApp");
    } finally {
      setSendingTest(false);
    }
  };

  const handleUpdateTrigger = async (
    trig: TriggerItem,
    patch: Partial<{
      isEnabled: boolean;
      delayMinutes: number;
      respectQuietHours: boolean;
      templateKey: string;
    }>
  ) => {
    const nextEnabled = patch.isEnabled ?? trig.isEnabled;
    const nextDelay = patch.delayMinutes ?? trig.delayMinutes;
    const nextQuiet = patch.respectQuietHours ?? trig.respectQuietHours;
    const nextTplKey = patch.templateKey ?? trig.templateKey;

    setTriggers((prev) =>
      prev.map((t) =>
        t.eventType === trig.eventType
          ? {
              ...t,
              isEnabled: nextEnabled,
              delayMinutes: nextDelay,
              respectQuietHours: nextQuiet,
              templateKey: nextTplKey,
            }
          : t
      )
    );
    setSavingTriggerKey(trig.eventType);

    try {
      const res = await fetch("/api/crm/settings/notifications", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_trigger",
          eventType: trig.eventType,
          isEnabled: nextEnabled,
          delayMinutes: nextDelay,
          respectQuietHours: nextQuiet,
          templateKey: nextTplKey,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!data.success) {
        showToast("error", data.error || "Failed to update trigger");
        void loadConfig();
      } else {
        if (Array.isArray(data.triggers)) setTriggers(data.triggers);
      }
    } catch {
      showToast("error", "Network error updating trigger");
      void loadConfig();
    } finally {
      setSavingTriggerKey(null);
    }
  };

  const handleBulkPreset = async (mode: "ALL_ON" | "ESSENTIAL_ONLY") => {
    const essentialKeys = new Set([
      "appointment.confirmed",
      "appointment.doctor_notified",
      "appointment.rescheduled",
      "appointment.cancelled",
      "appointment.reschedule_needed",
      "prescription.approved",
      "invoice.issued",
      "payment.received",
    ]);

    const updates = triggers.map((t) => ({
      eventType: t.eventType,
      isEnabled: mode === "ALL_ON" ? true : essentialKeys.has(t.eventType),
    }));

    setTriggers((prev) =>
      prev.map((t) => ({
        ...t,
        isEnabled: mode === "ALL_ON" ? true : essentialKeys.has(t.eventType),
      }))
    );

    try {
      const res = await fetch("/api/crm/settings/notifications", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "bulk_update_triggers",
          updates,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) {
        if (Array.isArray(data.triggers)) setTriggers(data.triggers);
        showToast(
          "success",
          mode === "ALL_ON"
            ? "All smart triggers enabled."
            : "Essential clinical triggers activated."
        );
      }
    } catch {
      showToast("error", "Failed to apply trigger preset");
    }
  };

  const renderedPreviewBody = React.useMemo(() => {
    if (!selectedTemplate) return "";
    return renderNotificationTemplate(
      draftBody,
      selectedTemplate.sampleValues || {}
    );
  }, [draftBody, selectedTemplate]);

  const enabledCount = triggers.filter((t) => t.isEnabled).length;
  const customizedCount = templates.filter((t) => t.isCustomized).length;

  return (
    <div className="space-y-5 max-w-6xl mx-auto pb-10">
      <SettingsNav
        title="WhatsApp Notifications"
        description="Configure clinic-wide WhatsApp message templates and automated event triggers across bookings, updates, Rx, and billing (separate from your Staff Notifications inbox)."
        action={
          <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-100/80 p-1">
            <button
              type="button"
              onClick={() => setActiveTab("templates")}
              className={cn(
                "flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer",
                activeTab === "templates"
                  ? "bg-white text-[#2563EB] shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              <MessageSquareText className="h-3.5 w-3.5" />
              <span>WhatsApp Templates</span>
              <span className="ml-0.5 rounded-full bg-slate-100 px-1.5 py-0.2 text-[10px] font-bold text-slate-700">
                {templates.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("triggers")}
              className={cn(
                "flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer",
                activeTab === "triggers"
                  ? "bg-white text-[#2563EB] shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              <Zap className="h-3.5 w-3.5" />
              <span>Smart Triggers</span>
              <span className="ml-0.5 rounded-full bg-emerald-100 px-1.5 py-0.2 text-[10px] font-bold text-emerald-700">
                {enabledCount}/{triggers.length}
              </span>
            </button>
          </div>
        }
      />

      {toast && (
        <div
          className={cn(
            "flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold shadow-xs",
            toast.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          )}
        >
          {toast.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={cn(
                "px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer",
                categoryFilter === cat
                  ? "bg-[#2563EB] border-[#2563EB] text-white"
                  : "bg-white border-slate-200 text-slate-600 hover:border-slate-300 hover:text-slate-900"
              )}
            >
              {cat === "ALL" ? "All Categories" : NOTIFICATION_CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-64 shrink-0">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              activeTab === "templates"
                ? "Search templates..."
                : "Search event triggers..."
            }
            className="h-8 pl-8 text-xs bg-white border-slate-200"
          />
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-4 h-96 rounded-xl border border-slate-200 bg-white animate-pulse" />
          <div className="lg:col-span-8 h-96 rounded-xl border border-slate-200 bg-white animate-pulse" />
        </div>
      ) : activeTab === "templates" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Directory */}
          <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Templates ({filteredTemplates.length})
              </span>
              <span className="text-[11px] text-slate-500 font-medium">
                {customizedCount} customized
              </span>
            </div>
            <div className="divide-y divide-slate-100 max-h-[680px] overflow-y-auto">
              {filteredTemplates.map((tpl) => {
                const isSelected = selectedTemplate?.templateKey === tpl.templateKey;
                return (
                  <button
                    key={tpl.templateKey}
                    type="button"
                    onClick={() => setSelectedKey(tpl.templateKey)}
                    className={cn(
                      "w-full text-left px-3.5 py-3 transition-colors cursor-pointer flex items-start justify-between gap-2",
                      isSelected
                        ? "bg-blue-50/70 border-l-2 border-l-[#2563EB]"
                        : "hover:bg-slate-50"
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={cn(
                            "h-2 w-2 rounded-full shrink-0",
                            tpl.isActive ? "bg-emerald-500" : "bg-slate-300"
                          )}
                        />
                        <p className="text-xs font-bold text-slate-900 truncate">
                          {tpl.label}
                        </p>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                        {tpl.description}
                      </p>
                      <div className="flex items-center gap-1.5 mt-1.5">
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-600">
                          {tpl.recipientType === "DOCTOR" ? (
                            <Stethoscope className="h-2.5 w-2.5" />
                          ) : (
                            <User className="h-2.5 w-2.5" />
                          )}
                          {tpl.recipientType}
                        </span>
                        {tpl.isCustomized && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200/70">
                            Customized
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Editor + Live WhatsApp Preview */}
          {selectedTemplate && (
            <div className="lg:col-span-8 space-y-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-bold text-slate-900">
                        {selectedTemplate.label}
                      </h2>
                      <Badge
                        variant="outline"
                        className="text-[10px] font-mono bg-slate-50 text-slate-600"
                      >
                        {selectedTemplate.templateKey}
                      </Badge>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {selectedTemplate.description}
                    </p>
                  </div>

                  <label className="inline-flex items-center gap-2 cursor-pointer shrink-0">
                    <span className="text-xs font-semibold text-slate-700">
                      {draftActive ? "Template Active" : "Paused"}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={draftActive}
                      onClick={() => setDraftActive((v) => !v)}
                      className={cn(
                        "relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer",
                        draftActive ? "bg-emerald-600" : "bg-slate-300"
                      )}
                    >
                      <span
                        className={cn(
                          "inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform",
                          draftActive ? "translate-x-4.5" : "translate-x-1"
                        )}
                      />
                    </button>
                  </label>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Meta WABA / Hermes Template Name
                    </label>
                    <Input
                      value={draftMetaName}
                      onChange={(e) => setDraftMetaName(e.target.value)}
                      className="h-8 text-xs font-mono"
                      placeholder="appointment_confirmed"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Header Title (Optional)
                    </label>
                    <Input
                      value={draftHeader}
                      onChange={(e) => setDraftHeader(e.target.value)}
                      className="h-8 text-xs"
                      placeholder="e.g. Appointment Confirmed"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
                    <label className="text-[11px] font-semibold text-slate-700">
                      WhatsApp Message Body (Click a variable chip to insert)
                    </label>
                    <span className="text-[10px] text-slate-400">
                      Supports *bold* and _italic_ WhatsApp formatting
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap mb-2">
                    {selectedTemplate.availableVariables.map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => insertVariable(v)}
                        className="px-2 py-0.5 rounded-md border border-blue-200 bg-blue-50/70 text-[11px] font-mono font-medium text-[#2563EB] hover:bg-blue-100 transition-colors cursor-pointer"
                      >
                        + {`{{${v}}}`}
                      </button>
                    ))}
                  </div>

                  <textarea
                    ref={bodyTextareaRef}
                    value={draftBody}
                    onChange={(e) => setDraftBody(e.target.value)}
                    rows={8}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 leading-relaxed"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Footer Text (Optional)
                  </label>
                  <Input
                    value={draftFooter}
                    onChange={(e) => setDraftFooter(e.target.value)}
                    className="h-8 text-xs"
                    placeholder="e.g. Powered by Clinic Care Desk"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleResetTemplate}
                      disabled={savingTemplate}
                      className="text-xs h-8 gap-1.5"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Reset Default</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setShowTestBox((v) => !v)}
                      className="text-xs h-8 gap-1.5 border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Send Test WhatsApp</span>
                    </Button>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    onClick={handleSaveTemplate}
                    disabled={savingTemplate}
                    className="bg-[#2563EB] hover:bg-blue-700 text-xs h-8 gap-1.5 font-semibold"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>{savingTemplate ? "Saving..." : "Save Template"}</span>
                  </Button>
                </div>

                {showTestBox && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 flex flex-col sm:flex-row sm:items-center gap-2">
                    <Input
                      value={testPhone}
                      onChange={(e) => setTestPhone(e.target.value)}
                      placeholder="Enter 10-digit WhatsApp mobile (e.g. 9876543210)"
                      className="h-8 text-xs bg-white flex-1"
                    />
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleSendTest}
                      disabled={sendingTest}
                      className="bg-emerald-600 hover:bg-emerald-700 text-xs h-8 gap-1.5 shrink-0"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>{sendingTest ? "Sending..." : "Dispatch Test"}</span>
                    </Button>
                  </div>
                )}
              </div>

              {/* Live WhatsApp Bubble Preview */}
              <div className="rounded-xl border border-slate-200 bg-[#ECE5DD] p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-emerald-700" />
                    Live WhatsApp Preview (Sample Data)
                  </span>
                  <span className="text-[10px] font-mono text-slate-500">
                    {draftMetaName}
                  </span>
                </div>

                <div className="max-w-md rounded-xl rounded-tl-xs bg-white p-3.5 shadow-xs border border-black/5 space-y-1.5">
                  {draftHeader.trim() && (
                    <p className="text-xs font-bold text-slate-900">
                      {draftHeader.trim()}
                    </p>
                  )}
                  <div
                    className="text-xs text-slate-800 leading-relaxed"
                    dangerouslySetInnerHTML={{
                      __html: formatWhatsAppPreviewHtml(renderedPreviewBody),
                    }}
                  />
                  {draftFooter.trim() && (
                    <p className="text-[11px] text-slate-400 pt-1">
                      {draftFooter.trim()}
                    </p>
                  )}
                  <div className="flex justify-end pt-0.5">
                    <span className="text-[10px] text-slate-400">10:30 AM ✓✓</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Smart Triggers Workspace */
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-4 flex-wrap text-xs">
              <div>
                <span className="text-slate-500">Active Triggers:</span>{" "}
                <strong className="text-emerald-700 tabular-nums">
                  {enabledCount} / {triggers.length}
                </strong>
              </div>
              <div className="h-3.5 w-px bg-slate-200 hidden sm:block" />
              <div className="text-slate-500">
                Appointment Booked &amp; Doctor Alerts are active by default and govern all WhatsApp / outbox channels.
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleBulkPreset("ESSENTIAL_ONLY")}
                className="h-7 text-[11px] font-semibold"
              >
                Essential Only
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => handleBulkPreset("ALL_ON")}
                className="h-7 text-[11px] font-semibold bg-[#2563EB] hover:bg-blue-700"
              >
                Enable All Triggers
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {filteredTriggers.map((trig) => (
              <div
                key={trig.eventType}
                className={cn(
                  "rounded-xl border bg-white p-4 transition-all flex flex-col justify-between gap-3",
                  trig.isEnabled
                    ? "border-slate-200 shadow-2xs"
                    : "border-slate-200/70 bg-slate-50/60 opacity-85"
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h3 className="text-xs font-bold text-slate-900">
                        {trig.label}
                      </h3>
                      {trig.isCore && (
                        <Badge
                          variant="outline"
                          className="text-[9px] font-bold bg-blue-50 text-[#2563EB] border-blue-200 px-1.5 py-0"
                        >
                          Core
                        </Badge>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      {trig.description}
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={trig.isEnabled}
                    disabled={savingTriggerKey === trig.eventType}
                    onClick={() =>
                      handleUpdateTrigger(trig, { isEnabled: !trig.isEnabled })
                    }
                    className={cn(
                      "relative inline-flex h-5.5 w-10 shrink-0 items-center rounded-full transition-colors cursor-pointer",
                      trig.isEnabled ? "bg-emerald-600" : "bg-slate-300"
                    )}
                  >
                    <span
                      className={cn(
                        "inline-block h-4 w-4 transform rounded-full bg-white transition-transform shadow-2xs",
                        trig.isEnabled ? "translate-x-5" : "translate-x-1"
                      )}
                    />
                  </button>
                </div>

                <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold">
                      WhatsApp
                    </span>
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">
                      {trig.recipientRole === "DOCTOR" ? (
                        <Stethoscope className="h-3 w-3" />
                      ) : trig.recipientRole === "BOTH" ? (
                        <Users className="h-3 w-3" />
                      ) : (
                        <User className="h-3 w-3" />
                      )}
                      {trig.recipientRole}
                    </span>

                    <label className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-200 bg-white text-slate-600">
                      <Clock className="h-3 w-3 text-slate-400" />
                      <select
                        value={trig.delayMinutes}
                        onChange={(e) =>
                          handleUpdateTrigger(trig, {
                            delayMinutes: Number(e.target.value),
                          })
                        }
                        className="bg-transparent text-[11px] font-medium focus:outline-none cursor-pointer"
                      >
                        <option value={0}>Instant</option>
                        <option value={15}>+15 min</option>
                        <option value={30}>+30 min</option>
                        <option value={60}>+60 min</option>
                      </select>
                    </label>

                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateTrigger(trig, {
                          respectQuietHours: !trig.respectQuietHours,
                        })
                      }
                      className={cn(
                        "inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold cursor-pointer transition-colors",
                        trig.respectQuietHours
                          ? "bg-indigo-50 border-indigo-200 text-indigo-700"
                          : "bg-white border-slate-200 text-slate-400 hover:text-slate-600"
                      )}
                      title="Respect clinic quiet hours"
                    >
                      <Moon className="h-2.5 w-2.5" />
                      <span>Quiet Hrs</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedKey(trig.templateKey);
                      setActiveTab("templates");
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563EB] hover:underline cursor-pointer"
                  >
                    <span>Edit Template</span>
                    <ExternalLink className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
