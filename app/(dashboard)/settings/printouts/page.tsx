"use client";

import * as React from "react";
import Link from "next/link";
import { PrintoutEngine } from "@/components/print/PrintoutEngine";
import { PrintOrderModal, type PrintOrderItem } from "@/components/print/PrintOrderModal";
import { DeclarationModal } from "@/components/print/DeclarationModal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Printer,
  ZoomIn,
  ZoomOut,
  FileText,
  Search,
  ImagePlus,
  X,
  Menu,
  Pencil,
  Eye,
  Braces,
  ChevronLeft,
  ChevronRight,
  Download,
} from "lucide-react";
import {
  DEFAULT_PRINT_CONFIGS,
  BILLING_PRINT_TEMPLATE_TYPES,
  VISUAL_EYEZ_LOGO_URL,
  RE_VISION_LOGO_URL,
  DEFAULT_LABEL_ORDER,
  DISPLAY_OPTION_FLAGS,
  PRINT_TEMPLATE_TYPES,
  SELECT_FIELD_ITEMS,
  TEMPLATE_VARIABLES,
  normalizePrintConfig,
  type DefaultPrintConfig,
  type PrintTemplateCustomConfig,
  type PrintTemplateType,
} from "@/lib/print-defaults";
import { cn } from "@/lib/utils";

const TEMPLATE_TABS: Array<{ id: PrintTemplateType; label: string; badge?: string }> = [
  { id: "opd_treatment", label: "OPD Treatment" },
  { id: "opd_case_paper", label: "OPD Case Paper" },
  { id: "opd_consent_form", label: "OPD Consent Form" },
  { id: "ipd_document", label: "IPD Document", badge: "2 Pg" },
  { id: "ipd_treatment", label: "IPD Treatment" },
  { id: "ipd_initial_assessment", label: "IPD Initial Assessment" },
  { id: "lab_order", label: "Lab/Pharmacy Order" },
  { id: "opd_billing", label: "OPD Bill" },
  { id: "opd_deposit", label: "OPD Deposit" },
  { id: "opd_receipt", label: "OPD Receipt" },
  { id: "thermal_print", label: "Thermal Bill", badge: "80mm" },
];

const MARGIN_OPTIONS = ["0", "0.1", "0.25", "0.5", "0.75", "1.0", "1.25", "1.5", "2.0"];
const FONT_FAMILIES = ["Calibri", "Inter", "Arial", "Times New Roman", "Courier New"];
const FONT_SIZES = [8, 9, 10, 11, 12, 13, 14, 15];
const IMAGE_HEIGHT_OPTIONS = ["0.75", "1.0", "1.25", "1.5", "2.0", "2.5"];

export default function PrintoutsSettingsPage() {
  const [selectedTemplate, setSelectedTemplate] = React.useState<PrintTemplateType>("opd_treatment");
  const [configs, setConfigs] = React.useState<Record<PrintTemplateType, DefaultPrintConfig>>(() => {
    const init = {} as Record<PrintTemplateType, DefaultPrintConfig>;
    for (const t of PRINT_TEMPLATE_TYPES) {
      init[t] = normalizePrintConfig(t);
    }
    return init;
  });

  const [templateSearchOpen, setTemplateSearchOpen] = React.useState(false);
  const [templateSearch, setTemplateSearch] = React.useState("");
  const [zoom, setZoom] = React.useState<number>(0.79);
  const [showThumbnails, setShowThumbnails] = React.useState<boolean>(true);
  const [editMode, setEditMode] = React.useState<boolean>(true);
  const [showVariables, setShowVariables] = React.useState<boolean>(true);
  const [activePage, setActivePage] = React.useState<number | "all">(1);
  const [focusedField, setFocusedField] = React.useState<{ kind: "text" | "sample"; key: string } | null>(null);
  const [copiedToken, setCopiedToken] = React.useState<string | null>(null);

  const [saving, setSaving] = React.useState<boolean>(false);
  const [savedSuccess, setSavedSuccess] = React.useState<boolean>(false);
  const [orderModalMode, setOrderModalMode] = React.useState<"print" | "label" | null>(null);
  const [declarationModalOpen, setDeclarationModalOpen] = React.useState<boolean>(false);

  const tabsScrollRef = React.useRef<HTMLDivElement>(null);
  const headerFileRef = React.useRef<HTMLInputElement>(null);
  const footerFileRef = React.useRef<HTMLInputElement>(null);

  const currentConfig = configs[selectedTemplate] || DEFAULT_PRINT_CONFIGS[selectedTemplate];
  const custom = currentConfig.customConfig || {};
  const totalPages = selectedTemplate === "ipd_document" ? 2 : 1;

  const handleSelectTemplate = (templateId: PrintTemplateType) => {
    setSelectedTemplate(templateId);
    setActivePage(templateId === "ipd_document" ? 1 : "all");
  };

  // Load saved configurations from API on mount
  React.useEffect(() => {
    async function loadSettings() {
      try {
        const res = await fetch("/api/crm/print-settings");
        if (res.ok) {
          const json = await res.json();
          if (json.success && json.data) {
            setConfigs((prev) => {
              const next = { ...prev };
              for (const t of PRINT_TEMPLATE_TYPES) {
                if (json.data[t]) {
                  next[t] = normalizePrintConfig(t, json.data[t]);
                }
              }
              return next;
            });
          }
        }
      } catch {
        // Fallback to defaults
      }
    }
    loadSettings();
  }, []);

  const updateCurrentConfig = (updates: Partial<DefaultPrintConfig>) => {
    setConfigs((prev) => ({
      ...prev,
      [selectedTemplate]: {
        ...prev[selectedTemplate],
        ...updates,
      },
    }));
    setSavedSuccess(false);
  };

  const updateCustomConfig = (updates: Partial<PrintTemplateCustomConfig>) => {
    setConfigs((prev) => {
      const curr = prev[selectedTemplate];
      return {
        ...prev,
        [selectedTemplate]: {
          ...curr,
          customConfig: {
            ...(curr.customConfig || {}),
            ...updates,
          },
        },
      };
    });
    setSavedSuccess(false);
  };

  const handleEditableTextChange = (key: string, value: string) => {
    updateCustomConfig({
      editableTexts: {
        ...(custom.editableTexts || {}),
        [key]: value,
      },
    });
  };

  const handleSampleValueChange = (key: string, value: string) => {
    updateCustomConfig({
      sampleValues: {
        ...(custom.sampleValues || {}),
        [key]: value,
      },
    });
  };

  const handleInsertVariable = (token: string) => {
    if (focusedField && focusedField.kind === "text") {
      const currentVal = custom.editableTexts?.[focusedField.key] ?? "";
      handleEditableTextChange(focusedField.key, currentVal ? `${currentVal} ${token}` : token);
      return;
    }
    navigator.clipboard?.writeText(token).catch(() => {});
    setCopiedToken(token);
    setTimeout(() => setCopiedToken(null), 1500);
  };

  const handleImageUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    target: "headerImageUrl" | "footerImageUrl"
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        updateCurrentConfig({ [target]: reader.result });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/crm/print-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...currentConfig,
          templateType: selectedTemplate,
        }),
      });
      if (res.ok) {
        setSavedSuccess(true);
        setTimeout(() => setSavedSuccess(false), 3000);
      }
    } catch {
      setSavedSuccess(true);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!confirm("Reset this print template to default settings?")) return;
    try {
      await fetch(`/api/crm/print-settings?templateType=${selectedTemplate}`, {
        method: "DELETE",
      });
    } catch {
      // Ignored
    }
    setConfigs((prev) => ({
      ...prev,
      [selectedTemplate]: normalizePrintConfig(selectedTemplate),
    }));
  };

  const handleToggleDisplayOption = (key: string, checked: boolean) => {
    if (key === "displaySignature") {
      updateCurrentConfig({ displaySignature: checked });
    } else if (key === "displayPatientDetailsInColumns") {
      updateCurrentConfig({ displayPatientDetailsInColumns: checked });
    } else {
      updateCustomConfig({ [key]: checked });
    }
  };

  const getDisplayOptionValue = (key: string): boolean => {
    if (key === "displaySignature") return Boolean(currentConfig.displaySignature);
    if (key === "displayPatientDetailsInColumns") {
      return Boolean(currentConfig.displayPatientDetailsInColumns);
    }
    return Boolean(custom[key]);
  };

  const toggleSelectField = (fieldKey: string) => {
    updateCurrentConfig({
      visibleFields: {
        ...(currentConfig.visibleFields || {}),
        [fieldKey]: !currentConfig.visibleFields?.[fieldKey],
      },
    });
  };

  const orderItems: PrintOrderItem[] =
    orderModalMode === "label"
      ? (custom.labelOrder || DEFAULT_LABEL_ORDER).map((id) => {
          const found = SELECT_FIELD_ITEMS.find((f) => f.key === id);
          return {
            id,
            label: found?.label || id,
            visible: currentConfig.visibleFields?.[id] ?? true,
          };
        })
      : (currentConfig.printOrder || []).map((id) => ({
          id,
          label: id
            .replace(/([A-Z])/g, " $1")
            .replace(/^./, (str) => str.toUpperCase())
            .trim(),
          visible: currentConfig.visibleFields?.[id] ?? true,
        }));

  const handleSaveOrder = (newItems: PrintOrderItem[]) => {
    const updatedOrder = newItems.map((item) => item.id);
    const updatedVisible = { ...(currentConfig.visibleFields || {}) };
    newItems.forEach((item) => {
      updatedVisible[item.id] = item.visible;
    });

    if (orderModalMode === "label") {
      updateCurrentConfig({
        visibleFields: updatedVisible,
        customConfig: {
          ...custom,
          labelOrder: updatedOrder,
        },
      });
    } else {
      updateCurrentConfig({
        printOrder: updatedOrder,
        visibleFields: updatedVisible,
      });
    }
  };

  const filteredTabs = TEMPLATE_TABS.filter((tab) =>
    tab.label.toLowerCase().includes(templateSearch.toLowerCase().trim())
  );

  const activeTabMeta = TEMPLATE_TABS.find((t) => t.id === selectedTemplate);

  return (
    <div className="print:space-y-0">
      {/* Top Searchable Selector + Horizontal Template Tabs (Matches Reference Screenshot) */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden shadow-xs print:border-none print:shadow-none">
        <div className="px-3 pt-2.5 pb-1.5 border-b border-slate-200 flex flex-wrap items-center gap-2.5 print:hidden">
          <Link
            href="/settings"
            className="h-8 w-8 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center text-slate-600 hover:text-slate-900 shrink-0"
            title="Back to System Settings"
            aria-label="Back to System Settings"
          >
            <ChevronLeft className="h-4 w-4" />
          </Link>
          {/* Searchable Template Picker Dropdown */}
          <div className="relative w-64">
            <button
              type="button"
              onClick={() => setTemplateSearchOpen((v) => !v)}
              className="w-full h-8 px-2.5 rounded-md border border-slate-300 bg-white flex items-center justify-between text-xs font-medium text-slate-800 hover:border-slate-400 cursor-pointer"
            >
              <span className="flex items-center gap-2 truncate">
                <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <span className="truncate">{activeTabMeta?.label || currentConfig.title}</span>
              </span>
              <span className="text-[10px] text-slate-400">▼</span>
            </button>

            {templateSearchOpen && (
              <div className="absolute left-0 top-9 w-72 bg-white border border-slate-200 rounded-lg shadow-xl z-50 p-1.5 space-y-1">
                <Input
                  value={templateSearch}
                  onChange={(e) => setTemplateSearch(e.target.value)}
                  placeholder="Search 11 templates..."
                  className="h-7 text-xs"
                  autoFocus
                />
                <div className="max-h-60 overflow-y-auto divide-y divide-slate-50">
                  {filteredTabs.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        handleSelectTemplate(tab.id);
                        setTemplateSearchOpen(false);
                        setTemplateSearch("");
                      }}
                      className={cn(
                        "w-full text-left px-2.5 py-1.5 text-xs rounded flex items-center justify-between cursor-pointer",
                        selectedTemplate === tab.id
                          ? "bg-blue-50 text-blue-700 font-semibold"
                          : "text-slate-700 hover:bg-slate-50"
                      )}
                    >
                      <span>{tab.label}</span>
                      {tab.badge && (
                        <span className="text-[10px] px-1.5 py-0.2 bg-slate-100 text-slate-600 rounded font-mono">
                          {tab.badge}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="text-[11px] text-slate-500 hidden md:flex items-center gap-2 ml-auto">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-medium border border-blue-200">
              11 PDF Formats Loaded
            </span>
            <span>Click any highlighted text or variable inside the document to edit directly</span>
          </div>
        </div>

        {/* Scrollable 11-Template Tab Strip */}
        <div className="flex items-center border-b border-slate-200 bg-white px-1 print:hidden">
          <button
            type="button"
            onClick={() => tabsScrollRef.current?.scrollBy({ left: -220, behavior: "smooth" })}
            className="p-1.5 text-slate-400 hover:text-slate-700 shrink-0 cursor-pointer"
            aria-label="Scroll tabs left"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <div
            ref={tabsScrollRef}
            className="flex-1 flex items-center gap-1 overflow-x-auto scrollbar-none"
          >
            {TEMPLATE_TABS.map((tab) => {
              const isActive = selectedTemplate === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSelectTemplate(tab.id)}
                  className={cn(
                    "px-3.5 py-2 text-xs font-semibold whitespace-nowrap border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer",
                    isActive
                      ? "border-[#1E40AF] text-[#1E40AF] bg-blue-50/30"
                      : "border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                  )}
                >
                  <span>{tab.label}</span>
                  {tab.badge && (
                    <span
                      className={cn(
                        "text-[9px] px-1 py-0.2 rounded font-mono",
                        isActive ? "bg-blue-100 text-blue-800" : "bg-slate-100 text-slate-600"
                      )}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => tabsScrollRef.current?.scrollBy({ left: 220, behavior: "smooth" })}
            className="p-1.5 text-slate-400 hover:text-slate-700 shrink-0 cursor-pointer"
            aria-label="Scroll tabs right"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        {/* ===================================================================== */}
        {/* MAIN 2-PANE STUDIO: LEFT PAGE SETUP (340px) + RIGHT DARK PDF VIEWER   */}
        {/* ===================================================================== */}
        <div className="flex flex-col lg:flex-row h-[calc(100vh-9.5rem)] min-h-[640px] print:h-auto print:block">
          {/* LEFT PANE: HEALTHRAY PAGE SETUP SIDEBAR */}
          <aside className="w-full lg:w-[335px] shrink-0 border-r border-slate-200 bg-white flex flex-col print:hidden">
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
              {/* Page Setup Header */}
              <div className="flex items-center gap-2 text-slate-900">
                <Printer className="h-4 w-4 text-slate-700" />
                <h3 className="text-sm font-bold">Page Setup</h3>
              </div>

              {/* Printer */}
              <div>
                <Input
                  value={custom.printerName || ""}
                  onChange={(e) => updateCustomConfig({ printerName: e.target.value })}
                  placeholder="Printer"
                  className="h-8 text-xs"
                />
              </div>

              {/* Margin 2x2 Grid */}
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-slate-700">Margin</div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="text-[10px] text-slate-400 block mb-0.5">Left</span>
                    <select
                      value={currentConfig.marginLeft}
                      onChange={(e) => updateCurrentConfig({ marginLeft: e.target.value })}
                      className="w-full h-8 px-2 text-xs border border-slate-300 rounded bg-white"
                    >
                      {MARGIN_OPTIONS.map((m) => (
                        <option key={m} value={m}>{m} inches</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block mb-0.5">Right</span>
                    <select
                      value={currentConfig.marginRight}
                      onChange={(e) => updateCurrentConfig({ marginRight: e.target.value })}
                      className="w-full h-8 px-2 text-xs border border-slate-300 rounded bg-white"
                    >
                      {MARGIN_OPTIONS.map((m) => (
                        <option key={m} value={m}>{m} inches</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block mb-0.5">Top</span>
                    <select
                      value={currentConfig.marginTop}
                      onChange={(e) => updateCurrentConfig({ marginTop: e.target.value })}
                      className="w-full h-8 px-2 text-xs border border-slate-300 rounded bg-white"
                    >
                      {MARGIN_OPTIONS.map((m) => (
                        <option key={m} value={m}>{m} inches</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block mb-0.5">Bottom</span>
                    <select
                      value={currentConfig.marginBottom}
                      onChange={(e) => updateCurrentConfig({ marginBottom: e.target.value })}
                      className="w-full h-8 px-2 text-xs border border-slate-300 rounded bg-white"
                    >
                      {MARGIN_OPTIONS.map((m) => (
                        <option key={m} value={m}>{m} inches</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Page & Column Type Card */}
              <div className="border border-slate-200 rounded-lg p-2.5 space-y-2.5">
                <div>
                  <span className="text-[10px] text-slate-400 block mb-0.5">Page Size</span>
                  <select
                    value={currentConfig.pageSize}
                    onChange={(e) =>
                      updateCurrentConfig({ pageSize: e.target.value as "A4" | "A5" | "3in" })
                    }
                    className="w-full h-8 px-2 text-xs border border-slate-300 rounded bg-white"
                  >
                    <option value="A4">Page 1 (A4 Standard)</option>
                    <option value="A5">Page 1 (A5 Pad)</option>
                    <option value="3in">3-Inch (80mm Thermal)</option>
                  </select>
                </div>

                <div>
                  <span className="text-[11px] font-medium text-slate-700 block mb-1">
                    Page 1 Column Type
                  </span>
                  <div className="flex items-center gap-5 text-xs">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="columnType"
                        checked={currentConfig.columnType === "single"}
                        onChange={() => updateCurrentConfig({ columnType: "single" })}
                        className="accent-[#1E40AF]"
                      />
                      <span>Single</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="columnType"
                        checked={currentConfig.columnType === "double"}
                        onChange={() => updateCurrentConfig({ columnType: "double" })}
                        className="accent-[#1E40AF]"
                      />
                      <span>Double</span>
                    </label>
                  </div>
                </div>

                {currentConfig.columnType === "double" && currentConfig.pageSize !== "3in" && (
                  <div className="pt-1 border-t border-slate-100 space-y-1">
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>Column Split</span>
                      <span className="font-mono font-bold text-blue-700">
                        {currentConfig.columnWidth}% / {100 - currentConfig.columnWidth}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={15}
                      max={85}
                      step={1}
                      value={currentConfig.columnWidth || 50}
                      onChange={(e) =>
                        updateCurrentConfig({ columnWidth: parseInt(e.target.value, 10) })
                      }
                      className="w-full accent-[#1E40AF] h-1.5 cursor-pointer"
                    />
                  </div>
                )}
              </div>

              {/* Font Size & Font Family */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-[10px] text-slate-400 block mb-0.5">Font Size</span>
                  <select
                    value={currentConfig.fontSize}
                    onChange={(e) =>
                      updateCurrentConfig({ fontSize: parseInt(e.target.value, 10) })
                    }
                    className="w-full h-8 px-2 text-xs border border-slate-300 rounded bg-white"
                  >
                    {FONT_SIZES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block mb-0.5">Font Family</span>
                  <select
                    value={currentConfig.fontFamily}
                    onChange={(e) => updateCurrentConfig({ fontFamily: e.target.value })}
                    className="w-full h-8 px-2 text-xs border border-slate-300 rounded bg-white"
                  >
                    {FONT_FAMILIES.map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Line Spacing */}
              <div>
                <span className="text-[10px] text-slate-400 block mb-0.5">Line Spacing (pt)</span>
                <div className="flex items-center border border-slate-300 rounded bg-white pr-2">
                  <Input
                    type="number"
                    min={0}
                    max={15}
                    value={currentConfig.lineSpacing}
                    onChange={(e) =>
                      updateCurrentConfig({ lineSpacing: parseInt(e.target.value, 10) || 0 })
                    }
                    className="h-8 text-xs border-0 shadow-none focus-visible:ring-0"
                  />
                  <span className="text-xs text-slate-500">pt</span>
                </div>
              </div>

              {/* Print Order Link */}
              <div>
                <button
                  type="button"
                  onClick={() => setOrderModalMode("print")}
                  className="text-xs font-semibold text-[#1E40AF] hover:underline cursor-pointer text-left"
                >
                  Click here to Set Print order of OPD Menu
                </button>
              </div>

              {/* Header & Logo Controls */}
              <div className="space-y-2.5 text-xs text-slate-800">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={currentConfig.displayDoctorDetails}
                    onChange={(e) =>
                      updateCurrentConfig({ displayDoctorDetails: e.target.checked })
                    }
                    className="h-3.5 w-3.5 rounded accent-[#1E40AF]"
                  />
                  <span>Display Doctor Details</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={currentConfig.displayHeader}
                    onChange={(e) => updateCurrentConfig({ displayHeader: e.target.checked })}
                    className="h-3.5 w-3.5 rounded accent-[#1E40AF]"
                  />
                  <span>Display Header</span>
                </label>

                <div className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-700 block">
                    Include logo from Practice Details
                  </span>
                  <div className="flex items-center gap-5">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="includeLogo"
                        checked={currentConfig.includeLogo === true}
                        onChange={() => updateCurrentConfig({ includeLogo: true })}
                        className="accent-[#1E40AF]"
                      />
                      <span>Yes</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="includeLogo"
                        checked={currentConfig.includeLogo === false}
                        onChange={() => updateCurrentConfig({ includeLogo: false })}
                        className="accent-[#1E40AF]"
                      />
                      <span>No</span>
                    </label>
                  </div>
                </div>

                {/* Header Image Upload */}
                <div className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-700 block">Header Image</span>
                  <input
                    ref={headerFileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleImageUpload(e, "headerImageUrl")}
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => headerFileRef.current?.click()}
                      className="h-10 w-10 rounded-lg bg-[#1E40AF] hover:bg-blue-800 text-white flex items-center justify-center cursor-pointer shadow-xs shrink-0"
                      title="Upload Header / Logo Image"
                    >
                      <ImagePlus className="h-4 w-4" />
                    </button>
                    {currentConfig.headerImageUrl && (
                      <div className="relative border border-slate-200 rounded p-1 bg-slate-50 flex-1 flex items-center justify-between">
                        <img
                          src={currentConfig.headerImageUrl}
                          alt="Header Preview"
                          className="h-8 object-contain"
                        />
                        <button
                          type="button"
                          onClick={() => updateCurrentConfig({ headerImageUrl: null })}
                          className="p-0.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                          title="Remove Header Image"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        updateCurrentConfig({
                          headerImageUrl: VISUAL_EYEZ_LOGO_URL,
                          includeLogo: true,
                        })
                      }
                      className={`px-2 py-0.5 rounded border text-[10px] font-semibold cursor-pointer transition-colors ${
                        currentConfig.headerImageUrl === VISUAL_EYEZ_LOGO_URL
                          ? "border-blue-600 bg-blue-50 text-blue-700"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      Visual Eyez Logo
                    </button>
                    {BILLING_PRINT_TEMPLATE_TYPES.has(selectedTemplate) && (
                      <button
                        type="button"
                        onClick={() =>
                          updateCurrentConfig({
                            headerImageUrl: RE_VISION_LOGO_URL,
                            includeLogo: true,
                          })
                        }
                        className={`px-2 py-0.5 rounded border text-[10px] font-semibold cursor-pointer transition-colors ${
                          currentConfig.headerImageUrl === RE_VISION_LOGO_URL
                            ? "border-blue-600 bg-blue-50 text-blue-700"
                            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        RE-Vision Logo
                      </button>
                    )}
                  </div>
                </div>

                {/* Display Footer + Footer Image */}
                <label className="flex items-center gap-2 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={currentConfig.displayFooter}
                    onChange={(e) => updateCurrentConfig({ displayFooter: e.target.checked })}
                    className="h-3.5 w-3.5 rounded accent-[#1E40AF]"
                  />
                  <span>Display Footer</span>
                </label>

                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold text-slate-700 block">Footer Image</span>
                  <input
                    ref={footerFileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleImageUpload(e, "footerImageUrl")}
                  />
                  {currentConfig.footerImageUrl ? (
                    <div className="relative border border-slate-200 rounded p-1.5 bg-white">
                      <button
                        type="button"
                        onClick={() => updateCurrentConfig({ footerImageUrl: null })}
                        className="absolute right-1 top-1 p-0.5 rounded bg-white/90 text-slate-500 hover:text-rose-600 cursor-pointer"
                        title="Remove Footer Image"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                      <img
                        src={currentConfig.footerImageUrl}
                        alt="Footer Banner"
                        className="w-full h-14 object-contain"
                      />
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => footerFileRef.current?.click()}
                      className="h-9 px-3 rounded border border-dashed border-slate-300 text-xs text-slate-600 hover:border-blue-500 hover:text-blue-700 flex items-center gap-1.5 cursor-pointer"
                    >
                      <ImagePlus className="h-3.5 w-3.5" />
                      Upload Footer Image
                    </button>
                  )}

                  <div>
                    <span className="text-[10px] text-slate-400 block mb-0.5">Image height</span>
                    <select
                      value={custom.footerImageHeight || "1.25"}
                      onChange={(e) => updateCustomConfig({ footerImageHeight: e.target.value })}
                      className="w-28 h-8 px-2 text-xs border border-slate-300 rounded bg-white"
                    >
                      {IMAGE_HEIGHT_OPTIONS.map((h) => (
                        <option key={h} value={h}>{h} inches</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* All Display Option Checkboxes (Screenshots 2 & 3) */}
              <div className="space-y-2 pt-1 border-t border-slate-100 text-xs text-slate-800">
                {DISPLAY_OPTION_FLAGS.map((opt) => (
                  <label key={opt.key} className="flex items-start gap-2 cursor-pointer leading-snug">
                    <input
                      type="checkbox"
                      checked={getDisplayOptionValue(opt.key)}
                      onChange={(e) => handleToggleDisplayOption(opt.key, e.target.checked)}
                      className="h-3.5 w-3.5 mt-0.5 rounded accent-[#1E40AF] shrink-0"
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}

                {/* Financial / Barcode Toggles */}
                <label className="flex items-start gap-2 cursor-pointer leading-snug">
                  <input
                    type="checkbox"
                    checked={currentConfig.displayBarcode}
                    onChange={(e) => updateCurrentConfig({ displayBarcode: e.target.checked })}
                    className="h-3.5 w-3.5 mt-0.5 rounded accent-[#1E40AF] shrink-0"
                  />
                  <span>Display Barcode</span>
                </label>

                <label className="flex items-start gap-2 cursor-pointer leading-snug">
                  <input
                    type="checkbox"
                    checked={currentConfig.displayOperatorName}
                    onChange={(e) => updateCurrentConfig({ displayOperatorName: e.target.checked })}
                    className="h-3.5 w-3.5 mt-0.5 rounded accent-[#1E40AF] shrink-0"
                  />
                  <span>Display Operator Name</span>
                </label>

                <label className="flex items-start gap-2 cursor-pointer leading-snug">
                  <input
                    type="checkbox"
                    checked={currentConfig.displayHsnCode}
                    onChange={(e) => updateCurrentConfig({ displayHsnCode: e.target.checked })}
                    className="h-3.5 w-3.5 mt-0.5 rounded accent-[#1E40AF] shrink-0"
                  />
                  <span>Display HSN/SAC Code</span>
                </label>
              </div>

              {/* Set Label Order Link */}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setOrderModalMode("label")}
                  className="text-xs font-semibold text-[#1E40AF] hover:underline cursor-pointer text-left"
                >
                  Click Here To Set Label Order
                </button>
              </div>

              {/* Select Fields (2-Column Variable Grid — Screenshots 3 & 4) */}
              <div className="space-y-2 pb-2">
                <div className="text-xs font-bold text-slate-900">Select Fields</div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs text-slate-800">
                  {SELECT_FIELD_ITEMS.map((field) => (
                    <label
                      key={field.key}
                      className="flex items-start gap-1.5 cursor-pointer leading-tight"
                      title={`Variable: ${field.variable}`}
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(currentConfig.visibleFields?.[field.key])}
                        onChange={() => toggleSelectField(field.key)}
                        className="h-3.5 w-3.5 mt-0.5 rounded accent-[#1E40AF] shrink-0"
                      />
                      <span>{field.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            {/* Sticky Bottom Bar: Default + Save */}
            <div className="p-3 border-t border-slate-200 bg-white flex items-center justify-center gap-3 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleReset}
                className="h-8 px-5 text-xs font-semibold cursor-pointer"
              >
                Default
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleSave}
                disabled={saving}
                className="h-8 px-6 text-xs font-semibold bg-[#1E40AF] hover:bg-blue-800 text-white cursor-pointer"
              >
                {savedSuccess ? "Saved!" : saving ? "Saving..." : "Save"}
              </Button>
            </div>
          </aside>

          {/* RIGHT PANE: DARK PDF STUDIO + INLINE VARIABLE & CONTENT EDITOR */}
          <section className="flex-1 min-w-0 bg-[#2A2D32] flex flex-col overflow-hidden print:bg-transparent print:overflow-visible print:block">
            {/* Dark Viewer Toolbar */}
            <div className="h-11 bg-[#202124] border-b border-slate-700/70 px-3 flex items-center justify-between gap-2 text-xs text-slate-200 shrink-0 print:hidden">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setShowThumbnails((v) => !v)}
                  className="p-1.5 rounded hover:bg-slate-700 text-slate-300 cursor-pointer"
                  title="Toggle page thumbnails"
                >
                  <Menu className="h-4 w-4" />
                </button>
                <span className="font-semibold text-white truncate max-w-[160px]">
                  {activeTabMeta?.label || currentConfig.title}
                </span>
                <span className="text-[11px] text-slate-400 font-mono px-2 border-l border-slate-700">
                  {activePage === "all" ? `1 / ${totalPages}` : `${activePage} / ${totalPages}`}
                </span>
              </div>

              {/* Center Zoom & Edit/Preview Mode Controls */}
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 bg-slate-800 rounded px-1.5 py-0.5 border border-slate-700">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.45, parseFloat((z - 0.1).toFixed(2))))}
                    className="p-1 hover:text-white cursor-pointer"
                    title="Zoom Out"
                  >
                    <ZoomOut className="h-3.5 w-3.5" />
                  </button>
                  <span className="font-mono text-[11px] w-11 text-center">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(1.4, parseFloat((z + 0.1).toFixed(2))))}
                    className="p-1 hover:text-white cursor-pointer"
                    title="Zoom In"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Edit Template & Variables vs Final Preview Toggle */}
                <div className="flex items-center bg-slate-800 p-0.5 rounded border border-slate-700">
                  <button
                    type="button"
                    onClick={() => setEditMode(true)}
                    className={cn(
                      "px-2.5 py-1 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors",
                      editMode ? "bg-[#2563EB] text-white" : "text-slate-300 hover:text-white"
                    )}
                  >
                    <Pencil className="h-3 w-3" />
                    <span>Edit & Inputs</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditMode(false)}
                    className={cn(
                      "px-2.5 py-1 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors",
                      !editMode ? "bg-[#2563EB] text-white" : "text-slate-300 hover:text-white"
                    )}
                  >
                    <Eye className="h-3 w-3" />
                    <span>Final Preview</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setShowVariables((v) => !v)}
                  className={cn(
                    "px-2 py-1 rounded text-[11px] font-mono border flex items-center gap-1 cursor-pointer transition-colors",
                    showVariables
                      ? "bg-indigo-600/30 border-indigo-400 text-indigo-200"
                      : "bg-slate-800 border-slate-700 text-slate-400 hover:text-white"
                  )}
                  title="Show/Hide {{variables}} inside template"
                >
                  <Braces className="h-3 w-3" />
                  <span>Vars</span>
                </button>
              </div>

              {/* Right Quick Actions */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setDeclarationModalOpen(true)}
                  className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-200 flex items-center gap-1 cursor-pointer"
                  title="Edit Declaration / Disclaimer"
                >
                  <FileText className="h-3 w-3" />
                  <span className="hidden xl:inline">Declaration</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="p-1.5 rounded hover:bg-slate-700 text-slate-200 cursor-pointer"
                  title="Download / Print PDF"
                >
                  <Download className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="p-1.5 rounded hover:bg-slate-700 text-slate-200 cursor-pointer"
                  title="Print"
                >
                  <Printer className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Interactive Template Variables Bar (Visible in Edit Mode) */}
            {editMode && showVariables && (
              <div className="bg-[#1B1D21] border-b border-slate-700/70 px-3 py-1.5 flex items-center gap-2 overflow-x-auto scrollbar-none shrink-0 print:hidden">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 shrink-0">
                  {focusedField?.kind === "text"
                    ? `Insert into "${focusedField.key}":`
                    : "Variables (click to copy / insert):"}
                </span>
                {copiedToken && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 shrink-0">
                    Copied {copiedToken}
                  </span>
                )}
                <div className="flex items-center gap-1">
                  {TEMPLATE_VARIABLES.slice(0, 18).map((v) => (
                    <button
                      key={v.token}
                      type="button"
                      onClick={() => handleInsertVariable(v.token)}
                      title={`${v.label} (Sample: ${v.defaultSample})`}
                      className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-indigo-600/40 border border-slate-700 hover:border-indigo-400 text-[10px] font-mono text-indigo-200 whitespace-nowrap cursor-pointer transition-colors"
                    >
                      {v.token}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Inner Workspace: Miniature Thumbnail Strip + Scrollable Paper */}
            <div className="flex-1 flex min-h-0 overflow-hidden print:block print:overflow-visible">
              {/* Left Thumbnail Sidebar */}
              {showThumbnails && (
                <div className="w-28 shrink-0 bg-[#1B1D20] border-r border-slate-700/60 p-3 space-y-4 overflow-y-auto print:hidden hidden sm:block">
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => {
                    const isActive = activePage === pageNum || (activePage === "all" && pageNum === 1);
                    return (
                      <button
                        key={pageNum}
                        type="button"
                        onClick={() => setActivePage(totalPages > 1 ? pageNum : "all")}
                        className="w-full flex flex-col items-center gap-1.5 cursor-pointer group"
                      >
                        <div
                          className={cn(
                            "w-20 h-28 bg-white rounded-xs overflow-hidden relative shadow-md transition-all",
                            isActive
                              ? "ring-2 ring-blue-500"
                              : "opacity-75 group-hover:opacity-100"
                          )}
                        >
                          <div className="origin-top-left scale-[0.105] pointer-events-none">
                            <PrintoutEngine
                              templateType={selectedTemplate}
                              config={currentConfig}
                              activePage={pageNum}
                              zoom={1}
                            />
                          </div>
                        </div>
                        <span className="text-[11px] font-mono text-slate-300">{pageNum}</span>
                      </button>
                    );
                  })}
                  {totalPages > 1 && (
                    <button
                      type="button"
                      onClick={() => setActivePage("all")}
                      className={cn(
                        "w-full py-1 rounded text-[10px] font-medium border cursor-pointer",
                        activePage === "all"
                          ? "bg-blue-600 border-blue-500 text-white"
                          : "bg-slate-800 border-slate-700 text-slate-300 hover:text-white"
                      )}
                    >
                      All Pages
                    </button>
                  )}
                </div>
              )}

              {/* Paper Viewport */}
              <div
                data-print-viewport
                className="flex-1 overflow-auto p-6 flex justify-center items-start bg-[#323639] print:p-0 print:bg-white print:overflow-visible print:block"
              >
                <PrintoutEngine
                  templateType={selectedTemplate}
                  config={currentConfig}
                  zoom={zoom}
                  editable={editMode}
                  showVariables={showVariables}
                  activePage={activePage}
                  onEditableTextChange={handleEditableTextChange}
                  onSampleValueChange={handleSampleValueChange}
                  onFieldFocus={setFocusedField}
                />
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* Print Order / Label Order Modal */}
      <PrintOrderModal
        open={orderModalMode !== null}
        onOpenChange={(open) => !open && setOrderModalMode(null)}
        title={
          orderModalMode === "label"
            ? `Set Label Order - ${currentConfig.title}`
            : `Set Print Order - ${currentConfig.title}`
        }
        items={orderItems}
        onSave={handleSaveOrder}
      />

      {/* Declaration Modal */}
      <DeclarationModal
        open={declarationModalOpen}
        onOpenChange={setDeclarationModalOpen}
        declaration={
          selectedTemplate === "opd_consent_form"
            ? custom.editableTexts?.declarationParagraph1 || ""
            : currentConfig.footerText || ""
        }
        onSave={(text) => {
          if (selectedTemplate === "opd_consent_form") {
            handleEditableTextChange("declarationParagraph1", text);
          } else {
            updateCurrentConfig({ footerText: text });
          }
        }}
      />
    </div>
  );
}
