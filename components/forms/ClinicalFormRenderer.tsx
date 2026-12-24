"use client";

import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  ShieldCheck,
  AlertTriangle,
  UserCheck,
  HelpCircle,
  Loader2,
} from "lucide-react";
import SignaturePad from "@/components/ui/signature-pad";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { signatureSvgToDataUrl } from "@/lib/forms/svg-sanitizer";
import type { FormCategory, FormResponsesPayload, FormSectionDef } from "@/db/schema/forms";

export interface ClinicalFormSubmitData {
  responses: FormResponsesPayload;
  assistanceMode: "SELF" | "ASSISTED";
  helperName: string | null;
  helperRelation: string | null;
  signerName: string;
  signerRelation: "SELF" | "PARENT" | "GUARDIAN";
  guideName: string | null;
  guideRole: string | null;
  signatureSvg: string;
}

interface ClinicalFormRendererProps {
  title: string;
  category: FormCategory;
  version: string;
  sections: FormSectionDef[];
  isMinor?: boolean;
  requiresGuardianIfMinor?: boolean;
  defaultPatientName?: string;
  kioskMode?: boolean;
  readOnly?: boolean;
  initialResponses?: FormResponsesPayload | null;
  initialSignerName?: string | null;
  initialSignerRelation?: "SELF" | "PARENT" | "GUARDIAN" | null;
  initialAssistanceMode?: "SELF" | "ASSISTED" | null;
  initialHelperName?: string | null;
  initialHelperRelation?: string | null;
  initialGuideName?: string | null;
  initialGuideRole?: string | null;
  initialSignatureSvg?: string | null;
  signedAt?: string | null;
  contentHashSha256?: string | null;
  submitting?: boolean;
  submitError?: string | null;
  onSubmit?: (data: ClinicalFormSubmitData) => Promise<void> | void;
}

export function ClinicalFormRenderer({
  title,
  category,
  version,
  sections,
  isMinor = false,
  requiresGuardianIfMinor = true,
  defaultPatientName = "",
  kioskMode = false,
  readOnly = false,
  initialResponses,
  initialSignerName,
  initialSignerRelation,
  initialAssistanceMode,
  initialHelperName,
  initialHelperRelation,
  initialGuideName,
  initialGuideRole,
  initialSignatureSvg,
  signedAt,
  contentHashSha256,
  submitting = false,
  submitError = null,
  onSubmit,
}: ClinicalFormRendererProps) {
  const mustBeGuardian = isMinor && requiresGuardianIfMinor;

  const [checks, setChecks] = useState<Record<string, boolean>>(
    () => initialResponses?.checks ?? {}
  );
  const [ratings, setRatings] = useState<Record<string, number>>(
    () => initialResponses?.ratings ?? {}
  );
  const [texts, setTexts] = useState<Record<string, string>>(
    () => initialResponses?.texts ?? {}
  );
  const [radios, setRadios] = useState<Record<string, string>>(
    () => initialResponses?.radios ?? {}
  );

  const [assistanceMode, setAssistanceMode] = useState<"SELF" | "ASSISTED">(
    initialAssistanceMode ?? "SELF"
  );
  const [helperName, setHelperName] = useState(initialHelperName ?? "");
  const [helperRelation, setHelperRelation] = useState(initialHelperRelation ?? "");

  const [signerName, setSignerName] = useState(
    initialSignerName ?? (mustBeGuardian ? "" : defaultPatientName)
  );
  const [signerRelation, setSignerRelation] = useState<"SELF" | "PARENT" | "GUARDIAN">(
    initialSignerRelation ?? (mustBeGuardian ? "PARENT" : "SELF")
  );

  const [guideName, setGuideName] = useState(initialGuideName ?? "");
  const [guideRole, setGuideRole] = useState(initialGuideRole ?? "");
  const [showGuideSection, setShowGuideSection] = useState(
    Boolean(kioskMode || initialGuideName)
  );

  const [signatureSvg, setSignatureSvg] = useState<string | null>(
    initialSignatureSvg ?? null
  );
  const [localError, setLocalError] = useState<string | null>(null);

  const requiredAcknowledgements = useMemo(() => {
    const keys: string[] = [];
    for (const sec of sections) {
      if (sec.type === "acknowledgement_list" && sec.required && sec.items) {
        for (const item of sec.items) {
          if (item.required !== false) {
            keys.push(`${sec.id}.${item.id}`);
          }
        }
      }
    }
    return keys;
  }, [sections]);

  const checkedRequiredCount = useMemo(
    () => requiredAcknowledgements.filter((k) => Boolean(checks[k])).length,
    [requiredAcknowledgements, checks]
  );

  const signatureImgSrc = useMemo(
    () => signatureSvgToDataUrl(initialSignatureSvg || signatureSvg),
    [initialSignatureSvg, signatureSvg]
  );

  const handleToggleCheck = (key: string) => {
    if (readOnly) return;
    setChecks((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSetRating = (key: string, value: number) => {
    if (readOnly) return;
    setRatings((prev) => ({ ...prev, [key]: value }));
  };

  const handleSetText = (key: string, value: string) => {
    if (readOnly) return;
    setTexts((prev) => ({ ...prev, [key]: value }));
  };

  const handleSetRadio = (sectionId: string, optionId: string) => {
    if (readOnly) return;
    setRadios((prev) => ({ ...prev, [sectionId]: optionId }));
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !onSubmit) return;
    setLocalError(null);

    if (checkedRequiredCount < requiredAcknowledgements.length) {
      setLocalError("Please tick all required consent acknowledgement checkboxes above.");
      return;
    }

    for (const sec of sections) {
      if (sec.type === "rating_scale_1_5" && sec.required && sec.items) {
        const missing = sec.items.find((item) => {
          const val = ratings[`${sec.id}.${item.id}`];
          return typeof val !== "number" || val < 1 || val > 5;
        });
        if (missing) {
          setLocalError(`Please rate all questions in "${sec.title}" (1 to 5).`);
          return;
        }
      }
      if (sec.type === "radio_choice" && sec.required && !radios[sec.id]) {
        setLocalError(`Please select an option for "${sec.title}".`);
        return;
      }
    }

    if (mustBeGuardian && signerRelation === "SELF") {
      setLocalError(
        "Because the patient is under 18, a Parent or Legal Guardian must sign this form."
      );
      return;
    }

    if (signerName.trim().length < 2) {
      setLocalError("Please enter the full name of the person signing this form.");
      return;
    }

    if (!signatureSvg) {
      setLocalError("Please draw your signature inside the signature box before submitting.");
      return;
    }

    await onSubmit({
      responses: { checks, ratings, texts, radios },
      assistanceMode,
      helperName: assistanceMode === "ASSISTED" ? helperName.trim() || null : null,
      helperRelation: assistanceMode === "ASSISTED" ? helperRelation.trim() || null : null,
      signerName: signerName.trim(),
      signerRelation,
      guideName: guideName.trim() || null,
      guideRole: guideRole.trim() || null,
      signatureSvg,
    });
  };

  const progressPct =
    requiredAcknowledgements.length > 0
      ? Math.round((checkedRequiredCount / requiredAcknowledgements.length) * 100)
      : 100;

  return (
    <form onSubmit={handleFormSubmit} className="space-y-4">
      {/* Header Summary Bar */}
      <Card className="border-slate-200 shadow-none">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge variant={category === "CONSENT" ? "info" : "success"}>
              {category === "CONSENT" ? "Informed Consent" : "Follow-Up Survey"}
            </Badge>
            <span className="text-[11px] font-medium text-slate-500 tabular-nums">
              Version {version}
            </span>
          </div>
          <CardTitle className="text-base sm:text-lg font-semibold text-slate-900 mt-1.5 leading-snug">
            {title}
          </CardTitle>
          {!readOnly && requiredAcknowledgements.length > 0 && (
            <div className="mt-2.5 space-y-1">
              <div className="flex items-center justify-between text-[11px] text-slate-600">
                <span>Required acknowledgements</span>
                <span className="font-semibold tabular-nums">
                  {checkedRequiredCount}/{requiredAcknowledgements.length}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full bg-blue-600 transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}
        </CardHeader>
      </Card>

      {/* Minor / Legal Guardian Notice */}
      {mustBeGuardian && !readOnly && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
          <div>
            <p className="font-semibold">Parent / Legal Guardian Signature Required</p>
            <p className="mt-0.5 text-amber-800">
              This patient is recorded as a minor (under 18). Please complete and sign as Parent or
              Legal Guardian.
            </p>
          </div>
        </div>
      )}

      {/* Assistance Mode Toggle */}
      <Card className="border-slate-200 shadow-none">
        <CardContent className="p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <Label className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
              <HelpCircle className="h-3.5 w-3.5 text-slate-500" />
              Are you filling out this form by yourself or with help?
            </Label>
            <div className="inline-flex rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                disabled={readOnly}
                onClick={() => setAssistanceMode("SELF")}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer disabled:cursor-default",
                  assistanceMode === "SELF"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                )}
              >
                By Myself
              </button>
              <button
                type="button"
                disabled={readOnly}
                onClick={() => setAssistanceMode("ASSISTED")}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer disabled:cursor-default",
                  assistanceMode === "ASSISTED"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                )}
              >
                With Help
              </button>
            </div>
          </div>

          {assistanceMode === "ASSISTED" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <Label className="mb-1 block text-xs text-slate-600">
                  Name of person helping
                </Label>
                <Input
                  value={helperName}
                  onChange={(e) => setHelperName(e.target.value)}
                  placeholder="Full name"
                  disabled={readOnly}
                  className="h-9 text-xs"
                />
              </div>
              <div>
                <Label className="mb-1 block text-xs text-slate-600">
                  Relationship to patient
                </Label>
                <Input
                  value={helperRelation}
                  onChange={(e) => setHelperRelation(e.target.value)}
                  placeholder="e.g., Parent, Spouse, Caregiver"
                  disabled={readOnly}
                  className="h-9 text-xs"
                />
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Dynamic Form Sections */}
      {sections.map((section) => (
        <Card key={section.id} className="border-slate-200 shadow-none">
          <CardHeader className="pb-2.5">
            <CardTitle className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <span>{section.title}</span>
              {section.required && !readOnly && (
                <span className="text-rose-600 text-xs">*</span>
              )}
            </CardTitle>
            {section.description && (
              <CardDescription className="text-xs text-slate-500">
                {section.description}
              </CardDescription>
            )}
          </CardHeader>

          <CardContent className="space-y-2.5">
            {section.type === "prose" &&
              section.paragraphs?.map((p, idx) => (
                <p key={idx} className="text-xs sm:text-[13px] leading-relaxed text-slate-700">
                  {p}
                </p>
              ))}

            {(section.type === "acknowledgement_list" || section.type === "checkbox_group") &&
              section.items?.map((item) => {
                const key = `${section.id}.${item.id}`;
                const checked = Boolean(checks[key]);
                return (
                  <label
                    key={item.id}
                    className={cn(
                      "flex items-start gap-3 rounded-xl border p-3 text-xs sm:text-[13px] leading-relaxed transition-colors select-none",
                      readOnly ? "cursor-default" : "cursor-pointer",
                      checked
                        ? section.type === "acknowledgement_list"
                          ? "border-emerald-300 bg-emerald-50/40 text-slate-900"
                          : "border-blue-300 bg-blue-50/40 text-slate-900"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={readOnly}
                      onChange={() => handleToggleCheck(key)}
                      className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span>{item.label}</span>
                  </label>
                );
              })}

            {section.type === "rating_scale_1_5" &&
              section.items?.map((item) => {
                const key = `${section.id}.${item.id}`;
                const current = ratings[key] ?? 0;
                return (
                  <div
                    key={item.id}
                    className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3"
                  >
                    <span className="text-xs sm:text-[13px] text-slate-800">{item.label}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {[1, 2, 3, 4, 5].map((num) => (
                        <button
                          key={num}
                          type="button"
                          disabled={readOnly}
                          onClick={() => handleSetRating(key, num)}
                          className={cn(
                            "h-10 w-10 sm:h-9 sm:w-9 rounded-lg border text-xs font-bold tabular-nums transition-colors cursor-pointer disabled:cursor-default",
                            current === num
                              ? "border-blue-600 bg-blue-600 text-white"
                              : "border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50"
                          )}
                        >
                          {num}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}

            {section.type === "radio_choice" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {section.items?.map((item) => {
                  const selected = radios[section.id] === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={readOnly}
                      onClick={() => handleSetRadio(section.id, item.id)}
                      className={cn(
                        "flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-xs sm:text-[13px] font-medium transition-colors cursor-pointer disabled:cursor-default min-h-[44px]",
                        selected
                          ? "border-blue-600 bg-blue-50 text-blue-900"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      )}
                    >
                      <span
                        className={cn(
                          "h-4 w-4 shrink-0 rounded-full border-2 flex items-center justify-center",
                          selected ? "border-blue-600" : "border-slate-300"
                        )}
                      >
                        {selected && <span className="h-2 w-2 rounded-full bg-blue-600" />}
                      </span>
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {section.type === "text_fields" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {section.fields?.map((field) => {
                  const key = `${section.id}.${field.id}`;
                  const val = texts[key] ?? "";
                  return (
                    <div
                      key={field.id}
                      className={field.type === "textarea" ? "sm:col-span-2" : ""}
                    >
                      <Label className="mb-1 block text-xs text-slate-600">{field.label}</Label>
                      {field.type === "textarea" ? (
                        <Textarea
                          value={val}
                          onChange={(e) => handleSetText(key, e.target.value)}
                          placeholder={field.placeholder}
                          disabled={readOnly}
                          rows={3}
                          className="text-xs sm:text-[13px]"
                        />
                      ) : (
                        <Input
                          type={field.type || "text"}
                          value={val}
                          onChange={(e) => handleSetText(key, e.target.value)}
                          placeholder={field.placeholder}
                          disabled={readOnly}
                          className="h-10 sm:h-9 text-xs sm:text-[13px]"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      ))}

      {/* Signer & Signature Section (Kokonut SignaturePad) */}
      <Card className="border-slate-200 shadow-none">
        <CardHeader className="pb-2.5">
          <CardTitle className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
            <UserCheck className="h-4 w-4 text-blue-600" />
            <span>
              {mustBeGuardian
                ? "Parent / Legal Guardian Declaration & Signature"
                : "Patient / Guardian Declaration & Signature"}
            </span>
          </CardTitle>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label className="mb-1 block text-xs text-slate-600">
                Full Name of Signer *
              </Label>
              <Input
                value={signerName}
                onChange={(e) => setSignerName(e.target.value)}
                placeholder={mustBeGuardian ? "Parent / Guardian full name" : "Full name"}
                disabled={readOnly}
                required
                className="h-10 sm:h-9 text-xs sm:text-[13px]"
              />
            </div>

            <div>
              <Label className="mb-1 block text-xs text-slate-600">Relationship *</Label>
              <div className="grid grid-cols-3 gap-1.5">
                {(["SELF", "PARENT", "GUARDIAN"] as const).map((rel) => {
                  const disabledOpt = readOnly || (mustBeGuardian && rel === "SELF");
                  return (
                    <button
                      key={rel}
                      type="button"
                      disabled={disabledOpt}
                      onClick={() => setSignerRelation(rel)}
                      className={cn(
                        "rounded-lg border py-2 text-xs font-semibold capitalize transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                        signerRelation === rel
                          ? "border-blue-600 bg-blue-600 text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      )}
                    >
                      {rel === "SELF" ? "Self" : rel === "PARENT" ? "Parent" : "Guardian"}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {readOnly && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
              <span>
                Mode: <strong className="text-slate-900">{assistanceMode === "ASSISTED" ? "Assisted" : "Self-Filled"}</strong>
              </span>
              {assistanceMode === "ASSISTED" && helperName && (
                <span>
                  · Helped by: <strong className="text-slate-900">{helperName}</strong>
                  {helperRelation ? ` (${helperRelation})` : ""}
                </span>
              )}
              {isMinor && (
                <Badge variant="warning" className="text-[10px] py-0">
                  Minor Patient
                </Badge>
              )}
            </div>
          )}

          {readOnly ? (
            <div className="space-y-2">
              <Label className="text-xs text-slate-600">Verified Digital Signature</Label>
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 flex items-center justify-center min-h-[140px]">
                {signatureImgSrc ? (
                  <img
                    src={signatureImgSrc}
                    alt="Verified digital signature"
                    className="max-h-36 w-auto object-contain"
                  />
                ) : (
                  <span className="text-xs text-slate-400">No signature image</span>
                )}
              </div>
              {(signedAt || contentHashSha256) && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11px] text-emerald-800">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                    Signed {signedAt ? new Date(signedAt).toLocaleString("en-IN") : ""}
                  </span>
                  {contentHashSha256 && (
                    <span className="font-mono text-[10px] text-emerald-700">
                      SHA-256: {contentHashSha256.slice(0, 16)}…
                    </span>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center sm:items-start space-y-2">
              <Label className="text-xs text-slate-600 self-start">
                Draw Signature Below (finger, stylus, or mouse) *
              </Label>
              <SignaturePad
                onChange={setSignatureSvg}
                label="Patient or guardian signature"
                className="max-w-full sm:max-w-[460px]"
              />
            </div>
          )}

          {/* Optional Guide / Facilitator Declaration (for clinic counter / tablet kiosk) */}
          <div className="border-t border-slate-100 pt-3">
            {!showGuideSection && !readOnly ? (
              <button
                type="button"
                onClick={() => setShowGuideSection(true)}
                className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                + Clinic staff assisted? Add Guide / Facilitator acknowledgement
              </button>
            ) : (showGuideSection || guideName) ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-slate-50 border border-slate-200 p-3">
                <div className="sm:col-span-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  For Office Use — Guide / Facilitator Declaration
                </div>
                <div>
                  <Label className="mb-1 block text-xs text-slate-600">Guide Name</Label>
                  <Input
                    value={guideName}
                    onChange={(e) => setGuideName(e.target.value)}
                    placeholder="Staff / Counselor name"
                    disabled={readOnly}
                    className="h-9 text-xs bg-white"
                  />
                </div>
                <div>
                  <Label className="mb-1 block text-xs text-slate-600">Role / Designation</Label>
                  <Input
                    value={guideRole}
                    onChange={(e) => setGuideRole(e.target.value)}
                    placeholder="e.g., Optometrist, Coordinator"
                    disabled={readOnly}
                    className="h-9 text-xs bg-white"
                  />
                </div>
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* Error Message */}
      {(localError || submitError) && !readOnly && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
          {localError || submitError}
        </div>
      )}

      {/* Submit Action */}
      {!readOnly && (
        <div className="sticky bottom-3 z-10">
          <Button
            type="submit"
            disabled={submitting}
            className="w-full h-12 text-sm font-semibold shadow-lg rounded-xl"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Submitting securely…
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4" />
                {category === "CONSENT" ? "Submit Signed Consent Form" : "Submit Follow-Up Form"}
              </>
            )}
          </Button>
        </div>
      )}
    </form>
  );
}
