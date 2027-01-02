"use client";

import * as React from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Printer, SlidersHorizontal, ChevronDown, CheckSquare } from "lucide-react";
import Link from "next/link";
import { PrintoutEngine, type MockPrintData } from "./PrintoutEngine";
import { PrintPortal } from "./PrintPortal";
import {
  DEFAULT_PRINT_CONFIGS,
  normalizePrintConfig,
  type DefaultPrintConfig,
  type PrintTemplateType,
} from "@/lib/print-defaults";
import { cn } from "@/lib/utils";

interface UniversalPrintModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  templateType: PrintTemplateType;
  title?: string;
  data?: Partial<MockPrintData>;
  availableTemplates?: Array<{ id: PrintTemplateType; label: string }>;
}

const OPD_PRINT_SECTIONS = [
  { key: "header", label: "Clinic Header", type: "top" as const },
  { key: "patientDetails", label: "Patient Details", type: "vf" as const },
  { key: "vitals", label: "Vital Signs", type: "top" as const },
  { key: "allergies", label: "Allergies", type: "vf" as const },
  { key: "complaints", label: "Chief Complaints", type: "vf" as const },
  { key: "diagnosis", label: "Diagnosis", type: "vf" as const },
  { key: "clinicalFindings", label: "Clinical Forms Workup", type: "vf" as const },
  { key: "investigations", label: "Investigations", type: "vf" as const },
  { key: "medicines", label: "Medications (Rx)", type: "vf" as const },
  { key: "therapies", label: "Therapies", type: "vf" as const },
  { key: "advice", label: "Advice", type: "vf" as const },
  { key: "followUp", label: "Follow-Up", type: "vf" as const },
  { key: "barcode", label: "Barcode", type: "top" as const },
  { key: "footer", label: "Footer & Sign", type: "top" as const },
] as const;

export function UniversalPrintModal({
  open,
  onOpenChange,
  templateType: initialTemplate,
  title,
  data,
  availableTemplates,
}: UniversalPrintModalProps) {
  const [activeTemplate, setActiveTemplate] = React.useState<PrintTemplateType>(initialTemplate);
  const [config, setConfig] = React.useState<DefaultPrintConfig>(
    () => DEFAULT_PRINT_CONFIGS[initialTemplate] || DEFAULT_PRINT_CONFIGS.opd_treatment
  );
  const [sectionsOpen, setSectionsOpen] = React.useState(true);
  const [hiddenForms, setHiddenForms] = React.useState<Record<string, boolean>>({});
  const [hiddenFormSections, setHiddenFormSections] = React.useState<Record<string, boolean>>({});
  const [hiddenFormFields, setHiddenFormFields] = React.useState<Record<string, boolean>>({});
  const [hiddenSections, setHiddenSections] = React.useState<Record<string, boolean>>({});
  const [hiddenFindings, setHiddenFindings] = React.useState<Record<string, boolean>>({});

  React.useEffect(() => {
    const timer = window.setTimeout(() => setActiveTemplate(initialTemplate), 0);
    return () => window.clearTimeout(timer);
  }, [initialTemplate]);

  React.useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      setHiddenForms({});
      setHiddenFormSections({});
      setHiddenFormFields({});
      setHiddenSections({});
      setHiddenFindings({});
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open, initialTemplate]);

  React.useEffect(() => {
    async function fetchConfig() {
      try {
        const res = await fetch(`/api/crm/print-settings?templateType=${activeTemplate}`);
        if (res.ok) {
          const json = await res.json();
          if (json.success && json.data) {
            setConfig(normalizePrintConfig(activeTemplate, json.data));
            return;
          }
        }
      } catch {
        // Fallback
      }
      setConfig(DEFAULT_PRINT_CONFIGS[activeTemplate] || DEFAULT_PRINT_CONFIGS.opd_treatment);
    }

    if (open) {
      fetchConfig();
    }
  }, [activeTemplate, open]);

  const supportsSectionSelector =
    activeTemplate === "opd_case_paper" || activeTemplate === "opd_treatment";

  const allWorkupForms = React.useMemo(
    () =>
      (data?.workupForms || []).filter(
        (wf) =>
          Boolean(wf.summary?.trim()) ||
          wf.findings.length > 0 ||
          Boolean(wf.sections && wf.sections.length > 0)
      ),
    [data?.workupForms]
  );

  const checkedWorkupForms = React.useMemo(
    () => allWorkupForms.filter((wf) => !hiddenForms[wf.reason]),
    [allWorkupForms, hiddenForms]
  );

  const findingItems = React.useMemo(() => {
    if (allWorkupForms.length > 0) {
      return checkedWorkupForms.flatMap((wf) => wf.findings);
    }
    return (data?.clinicalFindings || []).filter(
      (f) => Boolean(f.label?.trim()) && Boolean(f.value?.trim())
    );
  }, [allWorkupForms.length, checkedWorkupForms, data?.clinicalFindings]);

  const applicableSections = React.useMemo(() => {
    if (!supportsSectionSelector) return [];
    const hasCustom = Boolean(data && Object.keys(data).length > 0);
    return OPD_PRINT_SECTIONS.filter((sec) => {
      if (!hasCustom) return true;
      switch (sec.key) {
        case "header":
        case "patientDetails":
        case "footer":
        case "barcode":
          return true;
        case "vitals":
          return Boolean(
            data?.vitals &&
              Object.values(data.vitals).some((v) => Boolean(v && String(v).trim()))
          );
        case "allergies":
          return Boolean(data?.allergies && data.allergies.length > 0);
        case "complaints":
          return Boolean(
            (data?.complaints && data.complaints.length > 0) ||
              allWorkupForms.some((wf) => Boolean(wf.complaints?.length))
          );
        case "diagnosis":
          return Boolean(
            data?.diagnosis?.trim() ||
              allWorkupForms.some((wf) => Boolean(wf.diagnosis?.trim()))
          );
        case "clinicalFindings":
          return (
            allWorkupForms.length > 0 ||
            Boolean(data?.workupSummary?.trim()) ||
            findingItems.length > 0
          );
        case "investigations":
          return Boolean(
            (data?.investigations && data.investigations.length > 0) ||
              allWorkupForms.some((wf) => Boolean(wf.investigations?.length))
          );
        case "medicines":
          return Boolean(data?.medicines && data.medicines.length > 0);
        case "therapies":
          return Boolean(
            (data?.therapies && data.therapies.length > 0) ||
              allWorkupForms.some((wf) => Boolean(wf.therapies?.length))
          );
        case "advice":
          return Boolean(
            (data?.advice && data.advice.length > 0) ||
              allWorkupForms.some((wf) => Boolean(wf.advice?.length))
          );
        case "followUp":
          return Boolean(
            data?.followUp?.trim() ||
              allWorkupForms.some((wf) => Boolean(wf.followUp?.trim()))
          );
        default:
          return true;
      }
    });
  }, [supportsSectionSelector, data, findingItems.length, allWorkupForms]);

  const isSectionChecked = (key: string): boolean => !hiddenSections[key];

  const toggleForm = (reason: string) => {
    setHiddenForms((prev) => ({ ...prev, [reason]: !prev[reason] }));
  };

  const toggleFormSection = (reason: string, secId: string) => {
    const key = `${reason}::${secId}`;
    setHiddenFormSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleFormField = (reason: string, secId: string, itemId: string) => {
    const key = `${reason}::${secId}::${itemId}`;
    setHiddenFormFields((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const selectAllForms = () => {
    setHiddenForms({});
    setHiddenFormSections({});
    setHiddenFormFields({});
  };

  const clearAllForms = () => {
    const nextForms: Record<string, boolean> = {};
    for (const wf of allWorkupForms) {
      nextForms[wf.reason] = true;
    }
    setHiddenForms(nextForms);
  };

  const toggleSection = (key: string) => {
    setHiddenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleFinding = (label: string) => {
    setHiddenFindings((prev) => ({ ...prev, [label]: !prev[label] }));
  };

  const selectAllSections = () => {
    setHiddenForms({});
    setHiddenFormSections({});
    setHiddenFormFields({});
    setHiddenSections({});
    setHiddenFindings({});
  };

  const clearAllSections = () => {
    const nextSec: Record<string, boolean> = {};
    for (const sec of applicableSections) {
      if (sec.key !== "header") nextSec[sec.key] = true;
    }
    const nextFindings: Record<string, boolean> = {};
    for (const f of findingItems) {
      nextFindings[f.label] = true;
    }
    setHiddenSections(nextSec);
    setHiddenFindings(nextFindings);
  };

  const effectiveConfig = React.useMemo<DefaultPrintConfig>(() => {
    if (!supportsSectionSelector) return config;
    const nextVf: Record<string, boolean> = { ...(config.visibleFields || {}) };
    for (const sec of OPD_PRINT_SECTIONS) {
      if (sec.type === "vf" && hiddenSections[sec.key]) {
        nextVf[sec.key] = false;
      }
    }
    return {
      ...config,
      displayHeader: hiddenSections.header ? false : config.displayHeader,
      displayVitals: hiddenSections.vitals ? false : config.displayVitals,
      displayBarcode: hiddenSections.barcode ? false : config.displayBarcode,
      displayFooter: hiddenSections.footer ? false : config.displayFooter,
      displaySignature: hiddenSections.footer ? false : config.displaySignature,
      visibleFields: nextVf,
    };
  }, [supportsSectionSelector, config, hiddenSections]);

  const effectiveData = React.useMemo<Partial<MockPrintData> | undefined>(() => {
    if (!data || !supportsSectionSelector) return data;
    if (allWorkupForms.length > 0) {
      const activeForms = checkedWorkupForms
        .map((wf) => {
          const filteredSections = (wf.sections || [])
            .filter((sec) => !hiddenFormSections[`${wf.reason}::${sec.id}`])
            .map((sec) => {
              if (sec.kind === "kv" && sec.items) {
                const items = sec.items.filter(
                  (it) => !hiddenFormFields[`${wf.reason}::${sec.id}::${it.id}`]
                );
                return items.length > 0 ? { ...sec, items } : null;
              }
              return sec;
            })
            .filter((sec): sec is NonNullable<typeof sec> => Boolean(sec));

          const filteredFindings = wf.findings.filter(
            (f) =>
              !hiddenFindings[`${wf.reason}::${f.label}`] &&
              !hiddenFindings[f.label]
          );

          return {
            ...wf,
            sections: filteredSections,
            findings: filteredFindings,
          };
        })
        .filter(
          (wf) =>
            (wf.sections && wf.sections.length > 0) ||
            wf.findings.length > 0 ||
            Boolean(wf.summary?.trim())
        );
      const anyFormHasComplaints = allWorkupForms.some((wf) => Boolean(wf.complaints?.length));
      const anyFormHasDiagnosis = allWorkupForms.some((wf) => Boolean(wf.diagnosis?.trim()));
      const anyFormHasAdvice = allWorkupForms.some((wf) => Boolean(wf.advice?.length));
      const anyFormHasInvestigations = allWorkupForms.some((wf) =>
        Boolean(wf.investigations?.length)
      );
      const anyFormHasTherapies = allWorkupForms.some((wf) => Boolean(wf.therapies?.length));
      const anyFormHasFollowUp = allWorkupForms.some((wf) => Boolean(wf.followUp?.trim()));

      const mergedComplaints = Array.from(
        new Set(activeForms.flatMap((wf) => wf.complaints || []).filter(Boolean))
      );
      const mergedDiagnosis = Array.from(
        new Set(
          activeForms
            .map((wf) => wf.diagnosis?.trim())
            .filter((d): d is string => Boolean(d))
        )
      ).join(" | ");
      const mergedAdvice = Array.from(
        new Set(activeForms.flatMap((wf) => wf.advice || []).filter(Boolean))
      );
      const mergedInvestigations = Array.from(
        new Set(activeForms.flatMap((wf) => wf.investigations || []).filter(Boolean))
      );
      const mergedTherapies = activeForms.flatMap((wf) => wf.therapies || []);
      const mergedFollowUp =
        activeForms.find((wf) => Boolean(wf.followUp?.trim()))?.followUp || "";

      return {
        ...data,
        workupForms: activeForms,
        clinicalFindings: activeForms.flatMap((wf) => wf.findings),
        complaints: anyFormHasComplaints
          ? mergedComplaints
          : activeForms.length === 0
          ? []
          : data.complaints,
        diagnosis: anyFormHasDiagnosis
          ? mergedDiagnosis
          : activeForms.length === 0
          ? ""
          : data.diagnosis,
        advice: anyFormHasAdvice
          ? mergedAdvice
          : activeForms.length === 0
          ? []
          : data.advice,
        investigations: anyFormHasInvestigations
          ? mergedInvestigations
          : activeForms.length === 0
          ? []
          : data.investigations,
        therapies: anyFormHasTherapies
          ? mergedTherapies
          : activeForms.length === 0
          ? []
          : data.therapies,
        followUp: anyFormHasFollowUp
          ? mergedFollowUp
          : activeForms.length === 0
          ? ""
          : data.followUp,
      };
    }
    if (!data.clinicalFindings) return data;
    return {
      ...data,
      clinicalFindings: data.clinicalFindings.filter((f) => !hiddenFindings[f.label]),
    };
  }, [
    data,
    supportsSectionSelector,
    allWorkupForms,
    checkedWorkupForms,
    hiddenFindings,
    hiddenFormSections,
    hiddenFormFields,
  ]);

  const handlePrint = () => {
    window.print();
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          className={cn(
            "max-h-[94vh] flex flex-col overflow-hidden p-0 print:p-0 print:border-none print:shadow-none print:max-w-none",
            supportsSectionSelector ? "max-w-6xl w-[95vw]" : "max-w-4xl"
          )}
        >
          {/* Header Controls (Hidden during print) */}
          <DialogHeader className="px-5 py-3 border-b border-slate-200 bg-slate-50 flex flex-row items-center justify-between shrink-0 print:hidden">
            <div className="flex items-center gap-2">
              <Printer className="h-4 w-4 text-[#2563EB]" />
              <DialogTitle className="text-sm font-bold text-slate-900">
                {title || config.title || "Clinical Print Document"}
              </DialogTitle>
            </div>

            <div className="flex items-center gap-2 pr-6 flex-wrap justify-end">
              {availableTemplates && availableTemplates.length > 1 && (
                <div className="flex items-center bg-slate-200/70 p-0.5 rounded-md text-xs">
                  {availableTemplates.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => setActiveTemplate(t.id)}
                      className={`px-2 py-1 rounded text-xs font-medium cursor-pointer transition-colors ${
                        activeTemplate === t.id
                          ? "bg-white text-blue-700 font-bold shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              )}

              {supportsSectionSelector && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSectionsOpen((v) => !v)}
                  className={cn(
                    "h-8 text-xs gap-1 font-medium cursor-pointer",
                    sectionsOpen
                      ? "border-blue-300 bg-blue-50 text-blue-700"
                      : "border-slate-200 bg-white text-slate-700"
                  )}
                >
                  <CheckSquare className="h-3.5 w-3.5" />
                  <span>
                    {allWorkupForms.length > 0
                      ? `Forms (${checkedWorkupForms.length}/${allWorkupForms.length})`
                      : "Sections"}
                  </span>
                  <ChevronDown
                    className={cn(
                      "h-3 w-3 transition-transform",
                      sectionsOpen && "rotate-180"
                    )}
                  />
                </Button>
              )}

              <Link
                href="/settings/printouts"
                target="_blank"
                className="text-xs text-slate-500 hover:text-blue-600 flex items-center gap-1 font-medium px-2 py-1 rounded hover:bg-slate-200/50 transition-colors"
                title="Customize print layout in Settings"
              >
                <SlidersHorizontal className="h-3 w-3" />
                <span>Settings</span>
              </Link>

              <Button
                type="button"
                size="sm"
                onClick={handlePrint}
                className="h-8 text-xs gap-1.5 bg-[#2563EB] hover:bg-blue-700 text-white font-medium cursor-pointer shadow-xs"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Page
              </Button>
            </div>
          </DialogHeader>

          <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
            {/* Interactive Print Forms, Sections & Fields Selector (OPD forms only, hidden during print) */}
            {supportsSectionSelector && sectionsOpen && (
              <aside className="w-full lg:w-80 xl:w-96 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 bg-white p-3.5 space-y-3 overflow-y-auto max-h-64 lg:max-h-none print:hidden">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-slate-700">
                      Document Sections
                    </span>
                    <div className="flex items-center gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={selectAllSections}
                        className="font-semibold text-blue-600 hover:underline cursor-pointer"
                      >
                        Select All
                      </button>
                      <span className="text-slate-300">|</span>
                      <button
                        type="button"
                        onClick={clearAllSections}
                        className="font-semibold text-slate-500 hover:text-slate-800 hover:underline cursor-pointer"
                      >
                        Header Only
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    {applicableSections.map((sec) => {
                      const checked = isSectionChecked(sec.key);
                      return (
                        <label
                          key={sec.key}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer select-none transition-colors",
                            checked
                              ? "border-blue-300 bg-blue-50/75 text-blue-800 font-semibold"
                              : "border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100"
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSection(sec.key)}
                            className="h-3 w-3 rounded border-slate-300 text-blue-600 focus:ring-blue-500 shrink-0"
                          />
                          <span className="truncate">{sec.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {allWorkupForms.length > 0 && (
                  <div className="pt-2.5 border-t border-slate-200 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wide text-slate-800">
                        OPD Forms &amp; Fields ({checkedWorkupForms.length}/{allWorkupForms.length})
                      </span>
                      <div className="flex items-center gap-2 text-[11px]">
                        <button
                          type="button"
                          onClick={selectAllForms}
                          className="font-semibold text-blue-600 hover:underline cursor-pointer"
                        >
                          All Forms
                        </button>
                        <span className="text-slate-300">|</span>
                        <button
                          type="button"
                          onClick={clearAllForms}
                          className="font-semibold text-slate-500 hover:text-slate-800 hover:underline cursor-pointer"
                        >
                          Clear
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      {allWorkupForms.map((wf) => {
                        const formChecked = !hiddenForms[wf.reason];
                        const sections = wf.sections || [];
                        return (
                          <div
                            key={wf.reason}
                            className={cn(
                              "rounded-lg border p-2 transition-colors",
                              formChecked
                                ? "border-blue-300 bg-blue-50/35"
                                : "border-slate-200 bg-slate-50/70"
                            )}
                          >
                            <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
                              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                                <input
                                  type="checkbox"
                                  checked={formChecked}
                                  onChange={() => toggleForm(wf.reason)}
                                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                                />
                                <span>{wf.title}</span>
                              </span>
                              <span className="rounded bg-white border border-slate-200 px-1.5 py-0.5 text-[10px] font-mono text-slate-600">
                                {sections.length > 0 ? `${sections.length} sec` : wf.findings.length}
                              </span>
                            </label>

                            {formChecked && sections.length > 0 && (
                              <div className="mt-2 pl-3 space-y-1.5 border-l-2 border-blue-200">
                                {sections.map((sec) => {
                                  const secKey = `${wf.reason}::${sec.id}`;
                                  const secChecked = !hiddenFormSections[secKey];
                                  return (
                                    <div key={sec.id} className="space-y-1">
                                      <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-800 cursor-pointer select-none">
                                        <input
                                          type="checkbox"
                                          checked={secChecked}
                                          onChange={() => toggleFormSection(wf.reason, sec.id)}
                                          className="h-3 w-3 rounded border-slate-300 text-blue-600 focus:ring-blue-500 shrink-0"
                                        />
                                        <span>{sec.title}</span>
                                      </label>

                                      {secChecked &&
                                        sec.kind === "kv" &&
                                        sec.items &&
                                        sec.items.length > 1 && (
                                          <div className="flex flex-wrap gap-1 pl-4">
                                            {sec.items.map((item) => {
                                              const itemKey = `${wf.reason}::${sec.id}::${item.id}`;
                                              const itemChecked = !hiddenFormFields[itemKey];
                                              return (
                                                <label
                                                  key={item.id}
                                                  className={cn(
                                                    "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] cursor-pointer select-none transition-colors",
                                                    itemChecked
                                                      ? "border-slate-300 bg-white text-slate-700 font-medium"
                                                      : "border-slate-200 bg-slate-100 text-slate-400 line-through"
                                                  )}
                                                >
                                                  <input
                                                    type="checkbox"
                                                    checked={itemChecked}
                                                    onChange={() =>
                                                      toggleFormField(wf.reason, sec.id, item.id)
                                                    }
                                                    className="h-2.5 w-2.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                                                  />
                                                  <span>{item.label}</span>
                                                </label>
                                              );
                                            })}
                                          </div>
                                        )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {formChecked && sections.length === 0 && wf.findings.length > 0 && (
                              <div className="mt-2 pl-3 flex flex-wrap gap-1 border-l-2 border-blue-200">
                                {wf.findings.map((f) => {
                                  const fKey = `${wf.reason}::${f.label}`;
                                  const fChecked = !hiddenFindings[fKey];
                                  return (
                                    <label
                                      key={fKey}
                                      className={cn(
                                        "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] cursor-pointer select-none",
                                        fChecked
                                          ? "border-slate-300 bg-white text-slate-700 font-medium"
                                          : "border-slate-200 bg-slate-100 text-slate-400 line-through"
                                      )}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={fChecked}
                                        onChange={() => toggleFinding(fKey)}
                                        className="h-2.5 w-2.5 rounded border-slate-300 text-blue-600"
                                      />
                                      <span>{f.label}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {allWorkupForms.length === 0 &&
                  isSectionChecked("clinicalFindings") &&
                  findingItems.length > 0 && (
                    <div className="pt-2 border-t border-slate-200">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                        Workup Fields Included
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {findingItems.map((item) => {
                          const checked = !hiddenFindings[item.label];
                          return (
                            <label
                              key={item.label}
                              className={cn(
                                "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10.5px] cursor-pointer select-none transition-colors",
                                checked
                                  ? "border-slate-300 bg-white text-slate-800 font-medium"
                                  : "border-slate-200 bg-slate-50 text-slate-400 line-through"
                              )}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleFinding(item.label)}
                                className="h-2.5 w-2.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                              />
                              <span>{item.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
              </aside>
            )}

            {/* Viewport Canvas */}
            <div
              data-print-viewport
              className="flex-1 min-w-0 p-4 sm:p-6 pb-10 bg-slate-100 overflow-y-auto overflow-x-auto flex justify-center items-start print:p-0 print:bg-white print:max-h-none print:overflow-visible print:block"
            >
              <PrintoutEngine
                templateType={activeTemplate}
                config={effectiveConfig}
                data={effectiveData}
                zoom={supportsSectionSelector ? 0.85 : 0.9}
              />
            </div>
          </div>
        </DialogContent>
      </Dialog>
      <PrintPortal open={open}>
        <PrintoutEngine
          id="printout-paper-print"
          templateType={activeTemplate}
          config={effectiveConfig}
          data={effectiveData}
          zoom={1}
        />
      </PrintPortal>
    </>
  );
}
