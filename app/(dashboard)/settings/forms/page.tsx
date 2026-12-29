"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  FileSignature,
  ClipboardCheck,
  Eye,
  Save,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Tag,
} from "lucide-react";
import { SettingsNav } from "@/components/shell/SettingsNav";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ClinicalFormRenderer } from "@/components/forms/ClinicalFormRenderer";
import { cn } from "@/lib/utils";
import type { FormCategory, FormSectionDef } from "@/db/schema/forms";

interface FormTemplateRow {
  id: string;
  slug: string;
  category: FormCategory;
  conditionKey: string;
  title: string;
  shortTitle: string;
  version: string;
  description: string;
  sectionsJson: FormSectionDef[];
  linkedAppointmentTypeCodes: string[];
  requiresSignature: boolean;
  requiresGuardianIfMinor: boolean;
  isActive: boolean;
  submissionCount: number;
  submittedCount: number;
}

export default function SettingsFormsPage() {
  const [templates, setTemplates] = useState<FormTemplateRow[]>([]);
  const [activeTab, setActiveTab] = useState<FormCategory>("CONSENT");
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [codesDraft, setCodesDraft] = useState<Record<string, string>>({});
  const [previewTemplate, setPreviewTemplate] = useState<FormTemplateRow | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadTemplates = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/crm/forms/templates", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load form templates");
      const rows: FormTemplateRow[] = data.templates || [];
      setTemplates(rows);
      const drafts: Record<string, string> = {};
      for (const t of rows) {
        drafts[t.id] = (t.linkedAppointmentTypeCodes || []).join(", ");
      }
      setCodesDraft(drafts);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load templates");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTemplates();
  }, [loadTemplates]);

  const consentCount = useMemo(
    () => templates.filter((t) => t.category === "CONSENT").length,
    [templates]
  );
  const followUpCount = useMemo(
    () => templates.filter((t) => t.category === "FOLLOW_UP").length,
    [templates]
  );
  const visible = useMemo(
    () => templates.filter((t) => t.category === activeTab),
    [templates, activeTab]
  );

  const handleToggleActive = async (tpl: FormTemplateRow) => {
    setSavingId(tpl.id);
    setFeedback(null);
    setError(null);
    try {
      const res = await fetch("/api/crm/forms/templates", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: tpl.id, isActive: !tpl.isActive }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Update failed");
      setTemplates((prev) =>
        prev.map((t) => (t.id === tpl.id ? { ...t, isActive: !t.isActive } : t))
      );
      setFeedback(`${tpl.shortTitle} ${!tpl.isActive ? "enabled" : "disabled"}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update template");
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveCodes = async (tpl: FormTemplateRow) => {
    setSavingId(tpl.id);
    setFeedback(null);
    setError(null);
    const parsedCodes = (codesDraft[tpl.id] || "")
      .split(",")
      .map((c) => c.trim().toUpperCase())
      .filter(Boolean);
    try {
      const res = await fetch("/api/crm/forms/templates", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: tpl.id, linkedAppointmentTypeCodes: parsedCodes }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Update failed");
      setTemplates((prev) =>
        prev.map((t) =>
          t.id === tpl.id ? { ...t, linkedAppointmentTypeCodes: parsedCodes } : t
        )
      );
      setFeedback(`Auto-match codes updated for ${tpl.shortTitle}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save codes");
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-5 max-w-6xl mx-auto pb-8">
      <SettingsNav
        title="Consent & Follow-Up Forms"
        description="Informed Consent forms and post-visit Follow-Up satisfaction surveys can both be sent via WhatsApp e-sign link (no sign-in required) or filled on a clinic tablet."
      />

      {/* Feedback / Error */}
      {feedback && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
          <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Segmented Category Tabs */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveTab("CONSENT")}
          className={cn(
            "inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-xs font-semibold transition-colors cursor-pointer",
            activeTab === "CONSENT"
              ? "border-blue-600 bg-blue-600 text-white"
              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          )}
        >
          <FileSignature className="h-3.5 w-3.5" />
          Consent Forms ({consentCount})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("FOLLOW_UP")}
          className={cn(
            "inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-xs font-semibold transition-colors cursor-pointer",
            activeTab === "FOLLOW_UP"
              ? "border-blue-600 bg-blue-600 text-white"
              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          )}
        >
          <ClipboardCheck className="h-3.5 w-3.5" />
          Follow-Up Forms ({followUpCount})
        </button>
      </div>

      {/* Template Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-48 rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visible.map((tpl) => {
            const busy = savingId === tpl.id;
            return (
              <Card key={tpl.id} className={cn("border-slate-200 shadow-none", !tpl.isActive && "opacity-70")}>
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={tpl.category === "CONSENT" ? "info" : "success"}>
                          {tpl.category === "CONSENT" ? "Consent" : "Follow-Up"}
                        </Badge>
                        <Badge variant="secondary" className="tabular-nums">
                          v{tpl.version}
                        </Badge>
                        <Badge variant={tpl.isActive ? "outline" : "destructive"}>
                          {tpl.isActive ? "Active" : "Disabled"}
                        </Badge>
                        {tpl.category === "CONSENT" && (
                          <Badge variant="secondary" className="text-[10px]">
                            WhatsApp E-Sign
                          </Badge>
                        )}
                      </div>
                      <CardTitle className="text-sm font-semibold text-slate-900">
                        {tpl.shortTitle}
                      </CardTitle>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-bold text-slate-900 tabular-nums">
                        {tpl.submittedCount}
                      </p>
                      <p className="text-[10px] text-slate-500">signed</p>
                    </div>
                  </div>
                  <CardDescription className="text-xs line-clamp-2 mt-1">
                    {tpl.description}
                  </CardDescription>
                </CardHeader>

                <CardContent className="space-y-3 pt-0">
                  <div className="space-y-1">
                    <label className="flex items-center gap-1 text-[11px] font-medium text-slate-600">
                      <Tag className="h-3 w-3 text-slate-400" />
                      Auto-Match Appointment Type Codes (comma-separated)
                    </label>
                    <div className="flex gap-1.5">
                      <Input
                        value={codesDraft[tpl.id] ?? ""}
                        onChange={(e) =>
                          setCodesDraft((prev) => ({ ...prev, [tpl.id]: e.target.value }))
                        }
                        placeholder="e.g., MYOPIA, ORTHOK"
                        className="h-8 text-xs font-mono"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => void handleSaveCodes(tpl)}
                        className="h-8 shrink-0"
                      >
                        {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
                        Save
                      </Button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => setPreviewTemplate(tpl)}
                    >
                      <Eye className="h-3 w-3" />
                      Preview Form
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      disabled={busy}
                      onClick={() => void handleToggleActive(tpl)}
                    >
                      {tpl.isActive ? "Disable" : "Enable"}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Live Preview Dialog */}
      <Dialog
        open={Boolean(previewTemplate)}
        onOpenChange={(open) => !open && setPreviewTemplate(null)}
      >
        <DialogContent className="max-w-3xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base">
              Preview — {previewTemplate?.shortTitle}
            </DialogTitle>
          </DialogHeader>
          {previewTemplate && (
            <ClinicalFormRenderer
              title={previewTemplate.title}
              category={previewTemplate.category}
              version={previewTemplate.version}
              sections={previewTemplate.sectionsJson}
              defaultPatientName="Sample Patient"
              onSubmit={() => {
                setPreviewTemplate(null);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
