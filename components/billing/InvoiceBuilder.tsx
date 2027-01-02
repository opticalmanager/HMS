"use client";

import { useClinicLetterhead } from "@/hooks/useClinicLetterhead";
import * as React from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  Plus,
  Trash2,
  Printer,
  CheckCircle,
  Search,
  UserCheck,
  Loader2,
  CornerDownLeft,
  MapPin,
  Wallet,
  AlertCircle,
  ChevronDown,
  Calendar,
  X,
  User,
  Glasses,
  Save,
  Sparkles,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { formatCurrencyINR } from "@/utils/formatting";
import { useActiveBranch } from "@/hooks/useActiveBranch";
import {
  INDIAN_STATES,
  computeLineItemGst,
  extractStateCode,
  round2,
  type GstMode,
} from "@/lib/indian-states";
import { UniversalPrintModal } from "@/components/print/UniversalPrintModal";
import type { InvoiceItem, Invoice, PaymentMode, Patient, InventoryItem } from "@/types/hms";
import { StaffMentionInput, type StaffMentionOption } from "@/components/notifications/StaffMentionInput";
import { dispatchStaffMentions } from "@/lib/notifications/dispatch-client";
import { toast } from "sonner";
import { buildBillLines } from "@/lib/eva/bill-prefill";
import type { SpokenBillItem } from "@/modules/ai/copilot/tool-registry";
import type { DraftBill } from "@/lib/billing/draft-bill";
import { announceFormsChanged } from "@/lib/eva/forms-changed";
import type { UnsavedBill } from "@/lib/validations/eva-conversation";
import { useStaffAccess } from "@/hooks/useStaffAccess";

interface BillingPreferences {
  placeOfSupply: string;
  gstMode: GstMode;
  paymentOption: "full" | "partial" | "unpaid";
  paymentMode: PaymentMode;
}

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getInitials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || "")
      .join("") || "P"
  );
}

const PREFS_STORAGE_KEY = "hms_billing_preferences_v1";
const PREFS_EVENT = "hms-billing-prefs-changed";

function subscribeBillingPreferences(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = () => callback();
  window.addEventListener("storage", handler);
  window.addEventListener(PREFS_EVENT, handler);
  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener(PREFS_EVENT, handler);
  };
}

function getBillingPreferencesSnapshot(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(PREFS_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function getBillingPreferencesServerSnapshot(): string {
  return "";
}

function parseBillingPreferences(raw: string, defaultStateCode: string): BillingPreferences {
  const defaultState =
    INDIAN_STATES.find((s) => s.code === defaultStateCode) || INDIAN_STATES[0];
  const fallback: BillingPreferences = {
    placeOfSupply: `${defaultState.code} - ${defaultState.name}`,
    gstMode: "exclude",
    paymentOption: "full",
    paymentMode: "upi",
  };
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Partial<BillingPreferences>;
    return {
      placeOfSupply: parsed.placeOfSupply || fallback.placeOfSupply,
      gstMode:
        parsed.gstMode === "include" || parsed.gstMode === "exempt" || parsed.gstMode === "exclude"
          ? parsed.gstMode
          : fallback.gstMode,
      paymentOption:
        parsed.paymentOption === "partial" ||
        parsed.paymentOption === "unpaid" ||
        parsed.paymentOption === "full"
          ? parsed.paymentOption
          : fallback.paymentOption,
      paymentMode: parsed.paymentMode || fallback.paymentMode,
    };
  } catch {
    return fallback;
  }
}

interface BuilderLineItem extends InvoiceItem {
  discount: number;
}

interface BillingRecommendation {
  key: string;
  source: "inventory" | "service";
  title: string;
  description: string;
  category: InvoiceItem["category"];
  unitPrice: number;
  gstRate: number;
  subtitle: string;
  badgeLabel: string;
  stockQty?: number;
  sku?: string;
  batchNumber?: string;
  branchCode?: string;
  gstIncluded?: boolean;
  searchText: string;
}

function mapCatalogCategoryToInvoiceCategory(rawCategory: string): InvoiceItem["category"] {
  const c = rawCategory.trim().toLowerCase();
  if (c === "consultation") return "consultation";
  if (c === "lab" || c === "diagnostic" || c === "lab_test") {
    return "lab_test";
  }
  if (c === "medicine" || c === "optical") return "medicine";
  return "procedure";
}

export interface InvoiceBillingEntity {
  id: string;
  name: string;
  legalName?: string | null;
  code: string;
  invoicePrefix: string;
  logoUrl?: string | null;
  isGstEnabled: boolean;
  defaultGstMode: "exempt" | "exclude" | "include";
  gstin?: string | null;
  stateCode: string;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  pincode?: string | null;
  phone?: string | null;
  email?: string | null;
  bannerTitle?: string | null;
  nextInvoiceSeq?: number;
  isDefault?: boolean;
}

/** A dictated bill, filled in for a person to check. It never issues the invoice. */
export interface BillPrefill {
  nonce: string;
  patientId?: string;
  /** The bill is for a different patient than the one on screen, so earlier items are cleared. */
  startNew: boolean;
  items: SpokenBillItem[];
  addToExisting?: boolean;
  discountPercent?: number;
  paymentMode?: PaymentMode;
  onApplied: (warnings: string[]) => void;
}

interface InvoiceBuilderProps {
  prefill?: BillPrefill | null;
  patientId?: string;
  patientName?: string;
  patientPhone?: string;
  uhid?: string;
  patientAge?: number | string;
  patientGender?: string;
  patientAddress?: string;
  appointmentId?: string;
  doctorName?: string;
  initialConsultationFee?: number;
  selectedEntity?: InvoiceBillingEntity | null;
  onInvoiceCreated?: (invoice: Invoice) => void;
  /** A saved draft to continue. Give the builder a new `key` to open a different one. */
  draft?: DraftBill | null;
  onDraftSaved?: (draft: { id: string; invoiceNumber: string }) => void;
  /** Shown inside another page: stay there after issuing instead of opening the invoice page. */
  embedded?: boolean;
  /** False while the form is mounted but hidden, so its keyboard shortcuts stay off. */
  active?: boolean;
  /** Entries from before that no bill has yet. They are put back once, into an unchanged form. */
  unsaved?: UnsavedBill | null;
  /** Gets the entries that no bill has yet, or null when everything on screen is saved. */
  onEdited?: (bill: UnsavedBill | null) => void;
}

export function InvoiceBuilder({
  patientId = "",
  patientName = "",
  patientPhone = "",
  uhid = "",
  patientAge = "",
  patientGender = "",
  patientAddress = "",
  appointmentId = "",
  doctorName = "",
  initialConsultationFee,
  selectedEntity = null,
  prefill = null,
  onInvoiceCreated,
  draft = null,
  onDraftSaved,
  embedded = false,
  active = true,
  unsaved = null,
  onEdited,
}: InvoiceBuilderProps) {
  const router = useRouter();
  const { activeBranchId } = useActiveBranch();
  // The first two digits of a GSTIN are the state. It decides between CGST + SGST and IGST.
  const { gstin } = useClinicLetterhead({ id: activeBranchId });
  const clinicStateCode = INDIAN_STATES.some((s) => s.code === gstin.slice(0, 2))
    ? gstin.slice(0, 2)
    : "09";
  const { access } = useStaffAccess();
  // The server checks this again; until access has loaded the button stays usable.
  const canIssue = !access || access.role === "owner" || access.controls.canIssueInvoices === true;

  const [selectedPatient, setSelectedPatient] = React.useState<{
    forPropPatientId: string;
    patient: Patient;
  } | null>(null);
  const [showPatientSearchOverride, setShowPatientSearchOverride] = React.useState<{
    key: string;
    open: boolean;
  } | null>(null);
  const [patientSearch, setPatientSearch] = React.useState("");
  const [dbPatientResults, setDbPatientResults] = React.useState<Patient[]>([]);
  const [searchingPatients, setSearchingPatients] = React.useState(false);
  const [highlightedIdx, setHighlightedIdx] = React.useState(0);
  const [searchFocused, setSearchFocused] = React.useState(false);
  const [templatePrintOpen, setTemplatePrintOpen] = React.useState(false);

  const activePickedPatient =
    selectedPatient && selectedPatient.forPropPatientId === patientId
      ? selectedPatient.patient
      : null;
  const currentPatientId = activePickedPatient?.id ?? patientId;
  const currentPatientName = activePickedPatient?.fullName ?? patientName;
  const currentPatientPhone = activePickedPatient?.phone ?? patientPhone;
  const currentUhid = activePickedPatient?.uhid ?? uhid;
  const currentAge = activePickedPatient?.age ?? patientAge;
  const currentGender = activePickedPatient?.gender ?? patientGender;
  const currentAddress = activePickedPatient?.address ?? patientAddress;

  const patientSearchKey = `${patientId}|${activePickedPatient?.id ?? ""}`;
  const showPatientSearch =
    showPatientSearchOverride && showPatientSearchOverride.key === patientSearchKey
      ? showPatientSearchOverride.open
      : !currentPatientName;

  const setShowPatientSearch = React.useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      setShowPatientSearchOverride((prev) => {
        const baseOpen =
          prev && prev.key === patientSearchKey ? prev.open : !currentPatientName;
        const resolved = typeof next === "function" ? next(baseOpen) : next;
        return { key: patientSearchKey, open: resolved };
      });
    },
    [patientSearchKey, currentPatientName]
  );

  // Remembered Preferences (Place of Supply, GST Mode, Payment Option & Mode)
  const rawStoredPrefs = React.useSyncExternalStore(
    subscribeBillingPreferences,
    getBillingPreferencesSnapshot,
    getBillingPreferencesServerSnapshot
  );
  const parsedPrefs = React.useMemo(
    () => parseBillingPreferences(rawStoredPrefs, clinicStateCode),
    [rawStoredPrefs, clinicStateCode]
  );

  const entityKey = selectedEntity?.id ?? "default";
  const [prefOverrides, setPrefOverrides] = React.useState<{
    entityKey: string;
    placeOfSupply?: string;
    gstMode?: GstMode;
    paymentOption?: "full" | "partial" | "unpaid";
    paymentMode?: PaymentMode;
  }>(() =>
    draft
      ? {
          entityKey: draft.billingEntityId ?? entityKey,
          placeOfSupply: draft.placeOfSupply,
          gstMode: draft.gstMode,
          paymentOption: draft.paymentOption,
          paymentMode: draft.paymentMode,
        }
      : { entityKey: "" }
  );

  const entityPlaceOfSupply = React.useMemo(() => {
    if (!selectedEntity) return undefined;
    const st = INDIAN_STATES.find((s) => s.code === selectedEntity.stateCode);
    return st ? `${st.code} - ${st.name}` : undefined;
  }, [selectedEntity]);

  const entityGstMode: GstMode | undefined = selectedEntity
    ? selectedEntity.isGstEnabled
      ? selectedEntity.defaultGstMode
      : "exempt"
    : undefined;

  const placeOfSupply =
    (prefOverrides.entityKey === entityKey ? prefOverrides.placeOfSupply : undefined) ??
    entityPlaceOfSupply ??
    parsedPrefs.placeOfSupply;

  const gstMode =
    (prefOverrides.entityKey === entityKey ? prefOverrides.gstMode : undefined) ??
    entityGstMode ??
    parsedPrefs.gstMode;

  const paymentOption = prefOverrides.paymentOption ?? parsedPrefs.paymentOption;
  const paymentMode = prefOverrides.paymentMode ?? parsedPrefs.paymentMode;

  const setPlaceOfSupply = React.useCallback(
    (value: string) => {
      setPrefOverrides((prev) => ({
        ...prev,
        entityKey,
        placeOfSupply: value,
        gstMode: prev.entityKey === entityKey ? prev.gstMode : undefined,
      }));
    },
    [entityKey]
  );

  const setGstMode = React.useCallback(
    (value: GstMode) => {
      setPrefOverrides((prev) => ({
        ...prev,
        entityKey,
        gstMode: value,
        placeOfSupply: prev.entityKey === entityKey ? prev.placeOfSupply : undefined,
      }));
    },
    [entityKey]
  );

  const setPaymentOption = React.useCallback((value: "full" | "partial" | "unpaid") => {
    setPrefOverrides((prev) => ({ ...prev, paymentOption: value }));
  }, []);

  const setPaymentMode = React.useCallback((value: PaymentMode) => {
    setPrefOverrides((prev) => ({ ...prev, paymentMode: value }));
  }, []);

  const [invoiceDate, setInvoiceDate] = React.useState<string>(
    () => draft?.invoiceDate ?? getLocalTodayIso()
  );
  const [stateDropdownOpen, setStateDropdownOpen] = React.useState(false);
  const [stateHighlightIdx, setStateHighlightIdx] = React.useState(0);
  const [partialPaidInput, setPartialPaidInput] = React.useState<string>("");
  const [transactionRef, setTransactionRef] = React.useState<string>("");
  const [mentionedStaff, setMentionedStaff] = React.useState<StaffMentionOption[]>([]);

  const patientSearchRef = React.useRef<HTMLInputElement>(null);
  const invoiceDateRef = React.useRef<HTMLInputElement>(null);
  const placeOfSupplyRef = React.useRef<HTMLInputElement>(null);
  const gstModeRef = React.useRef<HTMLSelectElement>(null);

  const savePreferences = React.useCallback(
    (next: Partial<BillingPreferences>) => {
      if (typeof window === "undefined") return;
      const merged: BillingPreferences = {
        placeOfSupply: selectedEntity ? parsedPrefs.placeOfSupply : (next.placeOfSupply ?? placeOfSupply),
        gstMode: selectedEntity ? parsedPrefs.gstMode : (next.gstMode ?? gstMode),
        paymentOption: next.paymentOption ?? paymentOption,
        paymentMode: next.paymentMode ?? paymentMode,
      };
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(merged));
      window.dispatchEvent(new Event(PREFS_EVENT));
    },
    [selectedEntity, parsedPrefs, placeOfSupply, gstMode, paymentOption, paymentMode]
  );

  // Filtered Indian states for searchable Place of Supply dropdown
  const filteredStates = React.useMemo(() => {
    const q = placeOfSupply.trim().toLowerCase();
    if (!q) return INDIAN_STATES;
    return INDIAN_STATES.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.code.includes(q) ||
        `${s.code} - ${s.name}`.toLowerCase().includes(q)
    );
  }, [placeOfSupply]);

  // Fetch matching registered patients from PostgreSQL
  React.useEffect(() => {
    if (!showPatientSearch) return;
    const q = patientSearch.trim();
    if (!q && !searchFocused) return;

    let active = true;
    const timer = window.setTimeout(() => {
      setSearchingPatients(true);
      const url = q ? `/api/crm/patients?query=${encodeURIComponent(q)}` : "/api/crm/patients";
      fetch(url)
        .then((res) => res.json())
        .then((data) => {
          if (!active) return;
          if (data.success && Array.isArray(data.patients)) {
            setDbPatientResults(data.patients);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (active) setSearchingPatients(false);
        });
    }, q ? 150 : 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [patientSearch, showPatientSearch, searchFocused]);

  const patientSuggestions = React.useMemo(() => {
    const q = patientSearch.trim().toLowerCase();
    const combined: Patient[] = [];
    const seenIds = new Set<string>();
    const seenKeys = new Set<string>();

    const pushIfNew = (p: Patient) => {
      const dedupeKey = `${(p.uhid || "").toLowerCase()}|${(p.phone || "").replace(/\D/g, "").slice(-10)}`;
      if (seenIds.has(p.id) || (dedupeKey !== "|" && seenKeys.has(dedupeKey))) return;
      seenIds.add(p.id);
      if (dedupeKey !== "|") seenKeys.add(dedupeKey);
      combined.push(p);
    };

    for (const p of dbPatientResults) pushIfNew(p);

    if (!q) {
      return searchFocused ? combined.slice(0, 8) : [];
    }

    return combined
      .filter(
        (p) =>
          p.fullName?.toLowerCase().includes(q) ||
          p.phone?.toLowerCase().includes(q) ||
          p.uhid?.toLowerCase().includes(q)
      )
      .slice(0, 10);
  }, [patientSearch, dbPatientResults, searchFocused]);

  const activePatientHighlightIdx =
    patientSuggestions.length === 0
      ? 0
      : Math.min(highlightedIdx, patientSuggestions.length - 1);

  const handleSelectPatient = (p: Patient) => {
    setSelectedPatient({ forPropPatientId: patientId, patient: p });
    setPatientSearch("");
    setShowPatientSearchOverride({
      key: `${patientId}|${p.id}`,
      open: false,
    });
    setSearchFocused(false);
    window.setTimeout(() => invoiceDateRef.current?.focus(), 0);
  };

  const defaultInitialItems = React.useMemo<BuilderLineItem[]>(() => {
    const fee = initialConsultationFee || 500;
    return [
      {
        id: patientId && initialConsultationFee ? `consult-${patientId}` : "init-1",
        description: doctorName ? `OPD Consultation — ${doctorName}` : "OPD Consultation Fee",
        category: "consultation",
        quantity: 1,
        unitPrice: fee,
        gstRate: 0,
        discount: 0,
        amount: fee,
      },
    ];
  }, [patientId, doctorName, initialConsultationFee]);

  const [editedItems, setEditedItems] = React.useState<BuilderLineItem[] | null>(
    draft?.items ?? null
  );
  const items = editedItems ?? defaultInitialItems;

  const setItems = React.useCallback(
    (updater: React.SetStateAction<BuilderLineItem[]>) => {
      setEditedItems((prev) => {
        const base = prev ?? defaultInitialItems;
        return typeof updater === "function" ? updater(base) : updater;
      });
    },
    [defaultInitialItems]
  );

  const [newItem, setNewItem] = React.useState<{
    description: string;
    category: InvoiceItem["category"];
    quantity: number;
    unitPrice: number;
    gstRate: number;
    discount: number;
  }>({
    description: "",
    category: "consultation",
    quantity: 1,
    unitPrice: 0,
    gstRate: 0,
    discount: 0,
  });
  const [newQtyInput, setNewQtyInput] = React.useState<string | null>(null);
  const [rowQtyInputs, setRowQtyInputs] = React.useState<Record<string, string>>({});
  const [lineEntryError, setLineEntryError] = React.useState<string | null>(null);

  const entryDescRef = React.useRef<HTMLInputElement>(null);
  const entryQtyRef = React.useRef<HTMLInputElement>(null);
  const entryRateRef = React.useRef<HTMLInputElement>(null);
  const entryDiscRef = React.useRef<HTMLInputElement>(null);
  const entryGstRef = React.useRef<HTMLInputElement>(null);
  const itemDropdownRef = React.useRef<HTMLDivElement>(null);

  const [inventoryCatalog, setInventoryCatalog] = React.useState<InventoryItem[]>([]);
  const [tariffCatalog, setTariffCatalog] = React.useState<
    Array<{
      id: string;
      name: string;
      category: string;
      price: string | number;
      taxRate: string | number;
      hsnSacCode?: string | null;
      isActive?: boolean;
    }>
  >([]);
  const [catalogLoaded, setCatalogLoaded] = React.useState(false);
  const [itemSuggestOpen, setItemSuggestOpen] = React.useState(false);
  const [itemHighlightIdx, setItemHighlightIdx] = React.useState(0);
  const [selectedRecommendationMeta, setSelectedRecommendationMeta] = React.useState<string | null>(
    null
  );
  const [dropdownRect, setDropdownRect] = React.useState<{
    left: number;
    top: number;
    width: number;
    openUp: boolean;
  } | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    const branchParam = activeBranchId ?? "ALL";

    Promise.allSettled([
      fetch(`/api/crm/inventory?branchId=${encodeURIComponent(branchParam)}`, {
        cache: "no-store",
      }).then((r) => (r.ok ? r.json() : null)),
      fetch(`/api/crm/catalog/tariffs?limit=200`, {
        cache: "no-store",
      }).then((r) => (r.ok ? r.json() : null)),
    ]).then(([invRes, tariffRes]) => {
      if (cancelled) return;
      if (invRes.status === "fulfilled" && invRes.value?.success) {
        setInventoryCatalog((invRes.value.items as InventoryItem[]) ?? []);
      }
      if (tariffRes.status === "fulfilled" && tariffRes.value?.success) {
        setTariffCatalog(tariffRes.value.tariffs ?? []);
      }
      setCatalogLoaded(true);
    });

    return () => {
      cancelled = true;
    };
  }, [activeBranchId]);

  const serviceRecommendations = React.useMemo<BillingRecommendation[]>(() => {
    const out: BillingRecommendation[] = [];
    const seenNames = new Set<string>();

    for (const tariff of tariffCatalog) {
      if (tariff.isActive === false) continue;
      const keyName = tariff.name.trim().toLowerCase();
      if (!keyName || seenNames.has(keyName)) continue;
      seenNames.add(keyName);

      const price = Number(tariff.price) || 0;
      const gst = Number(tariff.taxRate) || 0;
      const cat = mapCatalogCategoryToInvoiceCategory(tariff.category);
      out.push({
        key: `tariff-${tariff.id}`,
        source: "service",
        title: tariff.name,
        description: tariff.name,
        category: cat,
        unitPrice: price,
        gstRate: gst,
        subtitle: [tariff.category, tariff.hsnSacCode ? `HSN/SAC ${tariff.hsnSacCode}` : null]
          .filter(Boolean)
          .join(" · "),
        badgeLabel: "Service",
        searchText: `${tariff.name} ${tariff.category} ${tariff.hsnSacCode ?? ""}`.toLowerCase(),
      });
    }

    return out;
  }, [tariffCatalog]);

  const allRecommendations = React.useMemo<BillingRecommendation[]>(() => {
    const inventoryRecs: BillingRecommendation[] = inventoryCatalog.map((item) => {
      const hasBatch = Boolean(item.batchNumber && item.batchNumber !== "N/A");
      const formattedDesc = hasBatch ? `${item.name} (${item.batchNumber})` : item.name;
      const catLabel =
        item.category === "sunglass"
          ? "Sunglass"
          : item.category === "frame"
            ? "Frame"
            : item.category === "lens"
              ? "Lens"
              : item.category === "contact_lens"
                ? "Contact Lens"
                : item.category === "accessory"
                  ? "Accessory"
                  : item.category === "software"
                    ? "Software"
                    : "Optical";

      const isSoftware = item.category === "software";

      return {
        key: `inv-${item.id}`,
        source: "inventory",
        title: item.name,
        description: formattedDesc,
        category: isSoftware ? "procedure" : "medicine",
        unitPrice: item.sellingPrice,
        gstRate: item.gstRate,
        subtitle: [
          hasBatch ? item.batchNumber : null,
          item.sku,
          isSoftware ? `${item.gstRate}% GST Included` : null,
          item.manufacturer,
          item.genericName,
        ]
          .filter(Boolean)
          .join(" · "),
        badgeLabel: catLabel,
        stockQty: item.quantityInStock,
        sku: item.sku,
        batchNumber: item.batchNumber,
        branchCode: item.branchCode,
        gstIncluded: isSoftware,
        searchText: [
          item.name,
          item.batchNumber,
          item.sku,
          item.manufacturer ?? "",
          item.genericName ?? "",
          item.rackLocation ?? "",
          item.category,
          item.branchCode ?? "",
        ]
          .join(" ")
          .toLowerCase(),
      };
    });

    return [...serviceRecommendations, ...inventoryRecs];
  }, [serviceRecommendations, inventoryCatalog]);

  // Fill a dictated bill once the clinic's price list is loaded, so prices come from it.
  const appliedPrefillRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!prefill || !catalogLoaded || appliedPrefillRef.current === prefill.nonce) return;
    appliedPrefillRef.current = prefill.nonce;
    const { lines, warnings } = buildBillLines({
      spoken: prefill.items,
      catalog: [
        ...tariffCatalog
          .filter((t) => t.isActive !== false)
          .map((t) => ({
            title: t.name,
            category: mapCatalogCategoryToInvoiceCategory(t.category),
            unitPrice: Number(t.price) || 0,
            gstRate: Number(t.taxRate) || 0,
          })),
        ...inventoryCatalog.map((i) => ({
          title: i.name,
          category: "medicine" as const,
          unitPrice: i.sellingPrice,
          gstRate: i.gstRate,
        })),
      ],
      current: prefill.startNew ? defaultInitialItems : items,
      untouched: prefill.startNew || editedItems === null,
      addToExisting: prefill.addToExisting,
      discountPercent: prefill.discountPercent,
      idPrefix: `eva-${prefill.nonce}`,
    });
    const mode = prefill.paymentMode;
    const { onApplied } = prefill;
    queueMicrotask(() => {
      setItems(lines);
      if (mode) setPaymentMode(mode);
      onApplied(warnings);
    });
  }, [
    prefill,
    catalogLoaded,
    tariffCatalog,
    inventoryCatalog,
    defaultInitialItems,
    items,
    editedItems,
    setItems,
    setPaymentMode,
  ]);

  const itemSuggestions = React.useMemo<BillingRecommendation[]>(() => {
    const q = newItem.description.trim().toLowerCase();
    if (!q) {
      return allRecommendations.slice(0, 20);
    }
    const tokens = q.split(/\s+/).filter(Boolean);
    const scored: Array<{ rec: BillingRecommendation; score: number }> = [];

    for (const rec of allRecommendations) {
      const matchesAll = tokens.every((t) => rec.searchText.includes(t));
      if (!matchesAll) continue;

      let score = 0;
      const titleLower = rec.title.toLowerCase();
      const batchLower = (rec.batchNumber ?? "").toLowerCase();
      const skuLower = (rec.sku ?? "").toLowerCase();

      if (titleLower === q || batchLower === q || skuLower === q) score += 100;
      else if (titleLower.startsWith(q) || batchLower.startsWith(q) || skuLower.startsWith(q)) {
        score += 60;
      } else {
        score += 20;
      }

      if (rec.source === "inventory") {
        score += (rec.stockQty ?? 0) > 0 ? 15 : -10;
      } else {
        score += 10;
      }

      scored.push({ rec, score });
    }

    scored.sort((a, b) => b.score - a.score || a.rec.title.localeCompare(b.rec.title));
    return scored.slice(0, 25).map((s) => s.rec);
  }, [allRecommendations, newItem.description]);

  const clampedItemHighlightIdx =
    itemSuggestions.length === 0 ? 0 : Math.min(itemHighlightIdx, itemSuggestions.length - 1);

  const updateDropdownPosition = React.useCallback(() => {
    const el = entryDescRef.current;
    if (!el || typeof window === "undefined") return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < 290 && rect.top > 290;
    setDropdownRect({
      left: rect.left,
      top: openUp ? rect.top - 4 : rect.bottom + 4,
      width: Math.max(rect.width, 430),
      openUp,
    });
  }, []);

  React.useEffect(() => {
    if (!itemSuggestOpen) return;
    updateDropdownPosition();
    const onViewportChange = () => updateDropdownPosition();
    window.addEventListener("scroll", onViewportChange, true);
    window.addEventListener("resize", onViewportChange);
    return () => {
      window.removeEventListener("scroll", onViewportChange, true);
      window.removeEventListener("resize", onViewportChange);
    };
  }, [itemSuggestOpen, updateDropdownPosition, itemSuggestions.length]);

  const handlePickRecommendation = (rec: BillingRecommendation) => {
    if (rec.gstIncluded && gstMode !== "include") {
      setGstMode("include");
      savePreferences({ gstMode: "include" });
    }
    setNewItem({
      description: rec.description,
      category: rec.category,
      quantity: 1,
      unitPrice: rec.unitPrice,
      gstRate: rec.gstRate,
      discount: 0,
    });
    setNewQtyInput("1");
    setSelectedRecommendationMeta(
      rec.source === "inventory"
        ? `${rec.badgeLabel} (${rec.sku ?? rec.batchNumber ?? "Optical"}) · Stock: ${
            rec.stockQty ?? 0
          } · Rate ${formatCurrencyINR(rec.unitPrice)} · ${
            rec.gstIncluded ? `GST ${rec.gstRate}% Included` : `GST ${rec.gstRate}%`
          }`
        : `Service · Rate ${formatCurrencyINR(rec.unitPrice)} · GST ${rec.gstRate}%`
    );
    setItemSuggestOpen(false);
    setItemHighlightIdx(0);
    setLineEntryError(null);
    window.setTimeout(() => entryQtyRef.current?.focus(), 0);
  };

  const handleSelectServiceFromCatalog = (serviceKey: string) => {
    const rec = serviceRecommendations.find((s) => s.key === serviceKey);
    if (rec) {
      handlePickRecommendation(rec);
    }
  };

  // Real-time GST & Totals Engine
  const computedLines = React.useMemo(() => {
    return items.map((item) => {
      const calc = computeLineItemGst({
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        discount: item.discount,
        gstRate: item.gstRate,
        gstMode,
      });
      return {
        ...item,
        calc,
      };
    });
  }, [items, gstMode]);

  const totals = React.useMemo(() => {
    let grossSubtotal = 0;
    let discountTotal = 0;
    let taxableTotal = 0;
    let taxTotal = 0;
    let grandTotal = 0;

    for (const row of computedLines) {
      grossSubtotal += row.calc.grossAmount;
      discountTotal += row.calc.discount;
      taxableTotal += row.calc.taxableValue;
      taxTotal += row.calc.gstAmount;
      grandTotal += row.calc.lineTotal;
    }

    const posCode = extractStateCode(placeOfSupply);
    const clinicCode = selectedEntity?.stateCode || clinicStateCode;
    const isInterState = Boolean(posCode && clinicCode && posCode !== clinicCode);

    return {
      grossSubtotal: round2(grossSubtotal),
      discountTotal: round2(discountTotal),
      taxableTotal: round2(taxableTotal),
      taxTotal: round2(taxTotal),
      grandTotal: round2(grandTotal),
      isInterState,
    };
  }, [computedLines, placeOfSupply, selectedEntity?.stateCode, clinicStateCode]);

  const paidNowAmount = React.useMemo(() => {
    if (paymentOption === "full") return totals.grandTotal;
    if (paymentOption === "unpaid") return 0;
    const parsed = parseFloat(partialPaidInput);
    if (isNaN(parsed) || parsed < 0) return 0;
    return Math.min(totals.grandTotal, round2(parsed));
  }, [paymentOption, partialPaidInput, totals.grandTotal]);

  const balanceDueAmount = Math.max(0, round2(totals.grandTotal - paidNowAmount));

  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [successToast, setSuccessToast] = React.useState("");
  const [createdInvoice, setCreatedInvoice] = React.useState<Invoice | null>(null);
  const [isSavingDraft, setIsSavingDraft] = React.useState(false);
  const [savedDraft, setSavedDraft] = React.useState<{
    id: string;
    invoiceNumber: string;
    updatedAt: string;
    billingEntityId: string | null;
  } | null>(draft);
  const isBusy = isSubmitting || isSavingDraft;

  // What a person or Eva entered is kept with the conversation until a bill has it.
  const entries = React.useMemo<Omit<UnsavedBill, "draft">>(
    () => ({
      items:
        editedItems?.map(
          (
            {
              id,
              description,
              category,
              quantity,
              unitPrice,
              gstRate,
              discount,
              amount,
              testOrderId,
              carePlanId,
              prescriptionId,
              prescriptionItem,
            },
            index
          ) => ({
            id: id ?? `line-${index}`,
            description,
            category,
            quantity,
            unitPrice,
            gstRate,
            discount,
            amount,
            ...(testOrderId ? { testOrderId } : {}),
            ...(carePlanId ? { carePlanId } : {}),
            ...(prescriptionId && prescriptionItem !== undefined
              ? { prescriptionId, prescriptionItem }
              : {}),
          })
        ) ?? null,
      settings: prefOverrides,
      invoiceDate,
      partialPaid: partialPaidInput,
      transactionRef,
    }),
    [editedItems, prefOverrides, invoiceDate, partialPaidInput, transactionRef]
  );
  const entriesKey = JSON.stringify(entries);
  const [savedKey, setSavedKey] = React.useState(entriesKey);
  const [isLinked, setIsLinked] = React.useState(false);
  const isOfThisDraft =
    unsaved === null ||
    (unsaved.draft?.id === savedDraft?.id && unsaved.draft?.updatedAt === savedDraft?.updatedAt);
  if (onEdited && !isLinked) {
    setIsLinked(true);
    if (unsaved && isOfThisDraft && entriesKey === savedKey) {
      setEditedItems(unsaved.items);
      setPrefOverrides(unsaved.settings);
      setInvoiceDate(unsaved.invoiceDate);
      setPartialPaidInput(unsaved.partialPaid);
      setTransactionRef(unsaved.transactionRef);
    }
  }
  const [wasDropped] = React.useState(!isOfThisDraft);
  React.useEffect(() => {
    if (wasDropped) {
      toast.info(
        "This bill was saved on another screen after your last entries here, so the saved bill is shown."
      );
    }
  }, [wasDropped]);

  const isAllSaved =
    entriesKey === savedKey || createdInvoice !== null || currentPatientId !== patientId;
  const savedDraftId = savedDraft?.id;
  const savedDraftAt = savedDraft?.updatedAt;
  React.useEffect(() => {
    if (!onEdited || !isLinked) return;
    onEdited(
      isAllSaved
        ? null
        : {
            ...(JSON.parse(entriesKey) as Omit<UnsavedBill, "draft">),
            draft: savedDraftId && savedDraftAt ? { id: savedDraftId, updatedAt: savedDraftAt } : null,
          }
    );
  }, [onEdited, isLinked, isAllSaved, entriesKey, savedDraftId, savedDraftAt]);

  const previewBillNo = createdInvoice?.invoiceNumber
    ? createdInvoice.invoiceNumber
    : savedDraft && (!selectedEntity || savedDraft.billingEntityId === selectedEntity.id)
    ? savedDraft.invoiceNumber
    : selectedEntity
    ? `${selectedEntity.invoicePrefix}-${new Date().getFullYear()}-${String(
        Math.max(1, selectedEntity.nextInvoiceSeq ?? 1)
      ).padStart(4, "0")}`
    : "";

  const addItem = () => {
    if (!newItem.description.trim()) {
      setLineEntryError("Enter an item or service description before adding.");
      entryDescRef.current?.focus();
      return;
    }
    if (newItem.unitPrice <= 0) {
      setLineEntryError("Enter a unit rate greater than ₹0.");
      entryRateRef.current?.focus();
      return;
    }
    setLineEntryError(null);
    const calc = computeLineItemGst({
      quantity: newItem.quantity,
      unitPrice: newItem.unitPrice,
      discount: newItem.discount,
      gstRate: gstMode === "exempt" ? 0 : newItem.gstRate,
      gstMode,
    });
    setItems((prev) => [
      ...prev,
      {
        id: `item-${Date.now()}-${prev.length}`,
        description: newItem.description.trim(),
        category: newItem.category,
        quantity: newItem.quantity,
        unitPrice: newItem.unitPrice,
        gstRate: gstMode === "exempt" ? 0 : newItem.gstRate,
        discount: newItem.discount,
        amount: calc.lineTotal,
      },
    ]);
    setNewItem({
      description: "",
      category: "procedure",
      quantity: 1,
      unitPrice: 0,
      gstRate: 0,
      discount: 0,
    });
    setNewQtyInput(null);
    setSelectedRecommendationMeta(null);
    setItemSuggestOpen(false);
    window.setTimeout(() => entryDescRef.current?.focus(), 0);
  };

  const updateLineItem = (
    idx: number,
    patch: Partial<
      Pick<
        BuilderLineItem,
        "description" | "category" | "quantity" | "unitPrice" | "discount" | "gstRate"
      >
    >
  ) => {
    setItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const merged = { ...item, ...patch };
        const calc = computeLineItemGst({
          quantity: merged.quantity,
          unitPrice: merged.unitPrice,
          discount: merged.discount,
          gstRate: merged.gstRate,
          gstMode,
        });
        return { ...merged, amount: calc.lineTotal };
      })
    );
  };

  const removeItem = (idx: number) => {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  /** Sends the bill on screen. A saved draft is updated in place, never duplicated. */
  const submitBill = async (settlement: {
    issueImmediately: boolean;
    payment: {
      amount: number;
      paymentMode: PaymentMode;
      transactionReference: string | null;
      isAdvance: boolean;
    } | null;
  }) => {
    const res = await fetch(savedDraft ? `/api/crm/invoices/${savedDraft.id}` : "/api/crm/invoices", {
      method: savedDraft ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        patientId: currentPatientId,
        // The visit belongs to the patient the form was opened for
        appointmentId: currentPatientId === patientId ? appointmentId || null : null,
        ...(savedDraft
          ? { expectedUpdatedAt: savedDraft.updatedAt }
          : { branchId: activeBranchId || null }),
        billingEntityId: selectedEntity?.id || null,
        allowGstOverride: Boolean(
          selectedEntity && !selectedEntity.isGstEnabled && gstMode !== "exempt"
        ),
        invoiceType: "opd",
        invoiceDate,
        gstMode,
        placeOfSupply,
        items: computedLines.map((row) => ({
          description: row.description,
          category: row.category,
          quantity: row.quantity,
          unitPrice: row.unitPrice,
          gstRate: gstMode === "exempt" ? 0 : row.gstRate,
          discount: row.discount,
          ...(row.testOrderId ? { testOrderId: row.testOrderId } : {}),
          ...(row.carePlanId ? { carePlanId: row.carePlanId } : {}),
          ...(row.prescriptionId && row.prescriptionItem !== undefined
            ? { prescriptionId: row.prescriptionId, prescriptionItem: row.prescriptionItem }
            : {}),
        })),
        notes: `Payment Option: ${paymentOption.toUpperCase()} · Mode: ${paymentMode.toUpperCase()}`,
        ...settlement,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.invoice?.id) {
      throw new Error(
        data?.error || (settlement.issueImmediately ? "Failed to generate invoice." : "The draft could not be saved.")
      );
    }
    return data;
  };

  const hasRegisteredPatient = () => {
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(currentPatientId)) {
      return true;
    }
    setSubmitError("Please select a registered patient first.");
    setShowPatientSearch(true);
    return false;
  };

  const handleSaveDraft = async () => {
    if (items.length === 0 || isBusy) return;
    setSubmitError(null);
    setSuccessToast("");
    if (!hasRegisteredPatient()) return;

    setIsSavingDraft(true);
    try {
      const data = await submitBill({ issueImmediately: false, payment: null });
      const saved = {
        id: String(data.invoice.id),
        invoiceNumber: String(data.invoice.invoiceNumber),
        updatedAt: String(data.invoice.updatedAt),
        billingEntityId: data.invoice.billingEntityId ?? null,
      };
      setSavedDraft(saved);
      setSavedKey(entriesKey);
      announceFormsChanged();
      setSuccessToast(`Draft ${saved.invoiceNumber} saved. It is not issued yet.`);
      onDraftSaved?.(saved);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "The draft could not be saved.");
    } finally {
      setIsSavingDraft(false);
    }
  };

  const handleCreateInvoice = async () => {
    if (items.length === 0 || isBusy || !canIssue || createdInvoice) return;
    setSubmitError(null);
    setSuccessToast("");
    if (!hasRegisteredPatient()) return;

    if (paymentOption === "partial" && paidNowAmount <= 0) {
      setSubmitError("Enter a partial payment amount greater than ₹0, or select Unpaid / Full Payment.");
      return;
    }

    savePreferences({});
    setIsSubmitting(true);

    try {
      // Single atomic fast-path request: Create + Issue + Record Payment
      const data = await submitBill({
        issueImmediately: true,
        payment:
          paidNowAmount > 0
            ? {
                amount: paidNowAmount,
                paymentMode,
                transactionReference: transactionRef.trim() || null,
                isAdvance: paymentOption === "partial",
              }
            : null,
      });

      const invoiceId: string = data.invoice.id;

      const localInvoice: Invoice = {
        id: invoiceId,
        invoiceNumber: data.invoice.invoiceNumber,
        organizationId: data.invoice.organizationId || "org-1",
        branchId: data.invoice.branchId || activeBranchId || "br-1",
        patientId: currentPatientId,
        patientName: currentPatientName || "Patient",
        patientPhone: currentPatientPhone || "",
        invoiceType: "opd",
        items: computedLines.map((row) => ({
          id: row.id,
          description: row.description,
          category: row.category,
          quantity: row.quantity,
          unitPrice: row.unitPrice,
          gstRate: row.calc.gstRate,
          amount: row.calc.lineTotal,
        })),
        subtotal: totals.taxableTotal,
        taxTotal: totals.taxTotal,
        discountTotal: totals.discountTotal,
        grandTotal: totals.grandTotal,
        amountPaid: paidNowAmount,
        balanceDue: balanceDueAmount,
        paymentStatus:
          paidNowAmount >= totals.grandTotal
            ? "paid"
            : paidNowAmount > 0
            ? "partially_paid"
            : "pending",
        paymentMode,
        transactionRef,
        createdAt: new Date().toISOString(),
      };

      setCreatedInvoice(localInvoice);
      onEdited?.(null);
      announceFormsChanged();
      setSuccessToast(`Invoice ${localInvoice.invoiceNumber} generated successfully!`);
      onInvoiceCreated?.(localInvoice);

      if (mentionedStaff.length > 0) {
        const isUuidStr = (v?: string | null) =>
          Boolean(v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v));
        try {
          const { sentCount } = await dispatchStaffMentions({
            recipientUserIds: mentionedStaff.map((s) => s.userId),
            message:
              transactionRef.trim() ||
              `Invoice ${localInvoice.invoiceNumber} generated for ${currentPatientName || "Patient"}`,
            sourcePage: "Billing & Invoicing",
            sourcePath: isUuidStr(currentPatientId)
              ? `/billing?patientId=${currentPatientId}`
              : "/billing",
            patientId: isUuidStr(currentPatientId) ? currentPatientId : null,
            patientName: currentPatientName || null,
            patientUhid: currentUhid || null,
            patientPhone: currentPatientPhone || null,
            appointmentId: isUuidStr(appointmentId) ? appointmentId : null,
            branchId: activeBranchId || null,
            metadataJson: {
              doctorName: doctorName || null,
              department: "Billing",
              extraNote: `Invoice ${localInvoice.invoiceNumber}`,
            },
          });
          if (sentCount > 0) {
            toast.success(`Notified ${sentCount} staff member${sentCount > 1 ? "s" : ""}`);
            setMentionedStaff([]);
          }
        } catch {
          // Non-fatal
        }
      }

      // Navigate directly to the dedicated Invoice View & Clinic Printout page
      if (!embedded) router.push(`/billing/invoices/${invoiceId}`);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to generate invoice.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const formattedInvoiceDate = React.useMemo(() => {
    if (!invoiceDate) return "";
    const parsed = new Date(`${invoiceDate}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return invoiceDate;
    return parsed.toLocaleDateString("en-IN");
  }, [invoiceDate]);

  const entryPreview = React.useMemo(() => {
    if (!newItem.unitPrice || newItem.unitPrice <= 0) return null;
    return computeLineItemGst({
      quantity: newItem.quantity || 1,
      unitPrice: newItem.unitPrice,
      discount: newItem.discount || 0,
      gstRate: gstMode === "exempt" ? 0 : newItem.gstRate || 0,
      gstMode,
    });
  }, [newItem.quantity, newItem.unitPrice, newItem.discount, newItem.gstRate, gstMode]);

  React.useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        void handleCreateInvoice();
        return;
      }

      if (!embedded && e.altKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        setShowPatientSearch(true);
        window.setTimeout(() => patientSearchRef.current?.focus(), 0);
        return;
      }

      if (e.altKey && e.key.toLowerCase() === "a") {
        e.preventDefault();
        entryDescRef.current?.focus();
        return;
      }

      if (!embedded && !isTyping && e.key === "/") {
        e.preventDefault();
        setShowPatientSearch(true);
        window.setTimeout(() => patientSearchRef.current?.focus(), 0);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const cellInputBase =
    "h-10 w-full border-0 bg-transparent px-2.5 text-xs text-slate-900 placeholder:text-slate-400 transition-colors duration-100 hover:bg-slate-50/80 focus:bg-blue-50/25 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[#2563EB] disabled:cursor-not-allowed disabled:bg-slate-50/70 disabled:text-slate-400";

  const entryInputBase =
    "h-10 w-full border-0 bg-white/80 px-2.5 text-xs text-slate-900 placeholder:text-slate-400 transition-colors duration-100 hover:bg-white focus:bg-blue-50/25 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[#2563EB] disabled:cursor-not-allowed disabled:bg-slate-100/70 disabled:text-slate-400";

  if (embedded && createdInvoice) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-emerald-200 bg-white px-4 py-10 text-center shadow-2xs">
        <CheckCircle className="h-9 w-9 text-emerald-600" />
        <div>
          <p className="text-sm font-semibold text-slate-900">
            Bill {createdInvoice.invoiceNumber} issued for {createdInvoice.patientName}
          </p>
          <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
            {formatCurrencyINR(createdInvoice.grandTotal)} total ·{" "}
            {formatCurrencyINR(createdInvoice.amountPaid)} paid ·{" "}
            {formatCurrencyINR(createdInvoice.balanceDue)} due
          </p>
        </div>
        <a
          href={`/billing/invoices/${createdInvoice.id}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Printer className="h-3.5 w-3.5" /> View &amp; Print Bill
        </a>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Row 1: Bill To (Patient) & Invoice / Tax Settings */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-2xs">
        <div className="grid grid-cols-1 divide-y divide-slate-200 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          {/* Bill To (Patient) */}
          <div className="p-4 lg:col-span-5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-blue-50 text-[#2563EB] border border-blue-100">
                  <User className="h-3 w-3" />
                </span>
                Bill To (Patient)
              </label>
              <div className="flex items-center gap-2">
                {!currentPatientName && (
                  <span className="hidden sm:inline-flex items-center gap-1 text-[10px] text-slate-400">
                    Press <kbd className="rounded border border-slate-200 bg-slate-50 px-1 py-0.5 font-mono text-[9px] text-slate-500">/</kbd>
                  </span>
                )}
                {/* As a tab, the bill belongs to the patient whose forms are open. */}
                {currentPatientName && !embedded && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowPatientSearch((v) => {
                        const next = !v;
                        if (next) window.setTimeout(() => patientSearchRef.current?.focus(), 0);
                        return next;
                      });
                    }}
                    className="text-xs font-semibold text-[#2563EB] hover:text-blue-700 hover:underline cursor-pointer"
                  >
                    {showPatientSearch ? "Cancel" : "Change patient"}
                  </button>
                )}
              </div>
            </div>

            {currentPatientName && !showPatientSearch ? (
              <div className="flex items-start justify-between gap-3 rounded-lg border border-blue-100 bg-blue-50/40 px-3 py-2.5">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#2563EB] text-[11px] font-bold text-white">
                    {getInitials(currentPatientName)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold text-slate-900 truncate">
                        {currentPatientName}
                      </span>
                      {currentUhid && (
                        <span className="inline-flex items-center rounded-full border border-blue-200/70 bg-white px-2 py-0.5 font-mono text-[10px] font-medium text-blue-700">
                          {currentUhid}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-600 tabular-nums">
                      {currentPatientPhone || "No phone recorded"}
                      {currentGender ? ` · ${currentGender.toUpperCase()}` : ""}
                      {currentAge ? ` · ${currentAge}Y` : ""}
                    </p>
                    {currentAddress && (
                      <p className="mt-0.5 truncate text-[11px] text-slate-400">
                        {currentAddress}
                      </p>
                    )}
                  </div>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                  <UserCheck className="h-3 w-3" /> Linked
                </span>
              </div>
            ) : (
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-blue-500/70" />
                <Input
                  ref={patientSearchRef}
                  value={patientSearch}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => window.setTimeout(() => setSearchFocused(false), 180)}
                  onChange={(e) => {
                    setPatientSearch(e.target.value);
                    setHighlightedIdx(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setSearchFocused(false);
                      return;
                    }
                    if (patientSuggestions.length === 0) return;
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setHighlightedIdx(
                        (activePatientHighlightIdx + 1) % patientSuggestions.length
                      );
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setHighlightedIdx(
                        activePatientHighlightIdx === 0
                          ? patientSuggestions.length - 1
                          : activePatientHighlightIdx - 1
                      );
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      const picked = patientSuggestions[activePatientHighlightIdx];
                      if (picked) handleSelectPatient(picked);
                    }
                  }}
                  placeholder="Search patient by name, MRD, or mobile..."
                  className="h-10 rounded-lg border-slate-200 bg-slate-50/60 pl-9 pr-9 text-xs font-medium transition-colors focus:border-[#2563EB] focus:bg-white focus:ring-2 focus:ring-blue-500/15"
                />
                {searchingPatients ? (
                  <Loader2 className="absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-blue-600" />
                ) : patientSearch ? (
                  <button
                    type="button"
                    aria-label="Clear patient search"
                    onClick={() => {
                      setPatientSearch("");
                      patientSearchRef.current?.focus();
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}

                {(searchFocused || patientSearch.trim().length > 0) &&
                  patientSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 top-11 z-40 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
                      <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
                        {patientSuggestions.map((p, idx) => (
                          <button
                            key={p.id}
                            type="button"
                            onMouseDown={() => handleSelectPatient(p)}
                            className={`flex w-full items-center justify-between gap-2.5 px-3 py-2 text-left text-xs transition-colors hover:bg-blue-50 cursor-pointer ${
                              idx === activePatientHighlightIdx ? "bg-blue-50/80" : ""
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                                  idx === activePatientHighlightIdx
                                    ? "bg-[#2563EB] text-white"
                                    : "bg-slate-100 text-slate-600"
                                }`}
                              >
                                {getInitials(p.fullName)}
                              </span>
                              <div className="min-w-0">
                                <div className="truncate font-semibold text-slate-900">
                                  {p.fullName}
                                </div>
                                <div className="flex items-center gap-1.5 font-mono text-[10px] text-slate-500">
                                  <span>{p.uhid || "No MRD"}</span>
                                  {p.phone && <span>· {p.phone}</span>}
                                </div>
                              </div>
                            </div>
                            <CornerDownLeft
                              className={`h-3.5 w-3.5 shrink-0 ${
                                idx === activePatientHighlightIdx ? "text-[#2563EB]" : "text-slate-300"
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-3 py-1.5 text-[10px] text-slate-500">
                        <span>Use ↑ ↓ to navigate</span>
                        <span>Enter to select · Esc to close</span>
                      </div>
                    </div>
                  )}
              </div>
            )}
          </div>

          {/* Invoice & Tax Settings */}
          <div className="p-4 lg:col-span-7 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-indigo-50 text-indigo-600 border border-indigo-100">
                  <MapPin className="h-3 w-3" />
                </span>
                Invoice &amp; Tax Configuration
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {previewBillNo && (
                  <span className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-blue-700">
                    {savedDraft && !createdInvoice ? "Draft" : "Bill No"}: {previewBillNo}
                  </span>
                )}
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                    gstMode === "exempt"
                      ? "border-slate-200 bg-slate-100 text-slate-600"
                      : totals.isInterState
                      ? "border-amber-200 bg-amber-50 text-amber-700"
                      : "border-emerald-200 bg-emerald-50 text-emerald-700"
                  }`}
                >
                  {gstMode === "exempt"
                    ? "Non-GST · Exempt (0%)"
                    : totals.isInterState
                    ? "IGST (Inter-state)"
                    : "CGST + SGST (Intra-state)"}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {/* Editable Invoice Date with Calendar Picker Icon */}
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Invoice Date
                </label>
                <div className="relative">
                  <input
                    ref={invoiceDateRef}
                    type="date"
                    value={invoiceDate}
                    onChange={(e) => setInvoiceDate(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        placeOfSupplyRef.current?.focus();
                      }
                    }}
                    aria-label="Invoice date"
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-2.5 pr-8 text-xs font-medium text-slate-800 tabular-nums transition-colors hover:border-slate-300 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-blue-500/15 [&::-webkit-calendar-picker-indicator]:hidden [&::-webkit-inner-spin-button]:hidden [&::-webkit-clear-button]:hidden"
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label="Open calendar"
                    onClick={() => {
                      const el = invoiceDateRef.current as (HTMLInputElement & { showPicker?: () => void }) | null;
                      if (!el) return;
                      if (typeof el.showPicker === "function") {
                        try {
                          el.showPicker();
                          return;
                        } catch {
                          // fallback to focus
                        }
                      }
                      el.focus();
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 cursor-pointer"
                  >
                    <Calendar className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Typable State Dropdown */}
              <div className="relative">
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Place of Supply
                </label>
                <div className="relative">
                  <Input
                    ref={placeOfSupplyRef}
                    value={placeOfSupply}
                    onFocus={() => {
                      setStateDropdownOpen(true);
                      setStateHighlightIdx(0);
                    }}
                    onBlur={() => window.setTimeout(() => setStateDropdownOpen(false), 180)}
                    onChange={(e) => {
                      setPlaceOfSupply(e.target.value);
                      setStateDropdownOpen(true);
                      setStateHighlightIdx(0);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        setStateDropdownOpen(false);
                        return;
                      }
                      if (e.key === "ArrowDown" && filteredStates.length > 0) {
                        e.preventDefault();
                        setStateDropdownOpen(true);
                        setStateHighlightIdx((prev) => (prev + 1) % filteredStates.length);
                      } else if (e.key === "ArrowUp" && filteredStates.length > 0) {
                        e.preventDefault();
                        setStateHighlightIdx((prev) =>
                          prev === 0 ? filteredStates.length - 1 : prev - 1
                        );
                      } else if (e.key === "Enter") {
                        e.preventDefault();
                        if (stateDropdownOpen && filteredStates[stateHighlightIdx]) {
                          const st = filteredStates[stateHighlightIdx];
                          const label = `${st.code} - ${st.name}`;
                          setPlaceOfSupply(label);
                          savePreferences({ placeOfSupply: label });
                        }
                        setStateDropdownOpen(false);
                        gstModeRef.current?.focus();
                      }
                    }}
                    placeholder="Select state..."
                    className="h-9 rounded-lg border-slate-200 pr-7 text-xs font-medium"
                  />
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                </div>

                {stateDropdownOpen && (
                  <div className="absolute left-0 right-0 top-[62px] z-40 max-h-56 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white shadow-xl">
                    {filteredStates.length === 0 ? (
                      <div className="px-3 py-2 text-[11px] text-slate-500">
                        Custom state: <strong>{placeOfSupply}</strong>
                      </div>
                    ) : (
                      filteredStates.map((st, idx) => {
                        const label = `${st.code} - ${st.name}`;
                        return (
                          <button
                            key={st.code}
                            type="button"
                            onMouseDown={() => {
                              setPlaceOfSupply(label);
                              setStateDropdownOpen(false);
                              savePreferences({ placeOfSupply: label });
                              window.setTimeout(() => gstModeRef.current?.focus(), 0);
                            }}
                            className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs hover:bg-blue-50 cursor-pointer ${
                              idx === stateHighlightIdx ? "bg-blue-50/80" : ""
                            }`}
                          >
                            <span className="font-medium text-slate-800">{st.name}</span>
                            <span className="font-mono text-[10px] text-slate-400">{st.code}</span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              {/* Clean Direct GST Pricing Mode Dropdown (No Override / Lock Button) */}
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  GST Pricing Mode
                </label>
                <select
                  ref={gstModeRef}
                  value={gstMode}
                  onChange={(e) => {
                    const nextMode = e.target.value as GstMode;
                    setGstMode(nextMode);
                    savePreferences({ gstMode: nextMode });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      entryDescRef.current?.focus();
                    }
                  }}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 transition-colors hover:border-slate-300 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-blue-500/15"
                >
                  <option value="exempt">Exempt (0%)</option>
                  <option value="exclude">GST Exclusive</option>
                  <option value="include">GST Inclusive</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Row 2: Crisp Spreadsheet Grid Line-Item Table */}
      <div className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 bg-slate-50 px-3.5 py-2">
          <div className="flex items-center gap-2">
            <h2 className="text-xs font-bold text-slate-800">
              Services &amp; Line Items
            </h2>
            <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600 tabular-nums">
              {computedLines.length} {computedLines.length === 1 ? "ITEM" : "ITEMS"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              onChange={(e) => {
                if (e.target.value) {
                  handleSelectServiceFromCatalog(e.target.value);
                  e.target.value = "";
                }
              }}
              defaultValue=""
              aria-label="Quick add from service catalog"
              className="h-8 max-w-[240px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-blue-500/15"
            >
              <option value="" disabled>
                + Quick add service...
              </option>
              {serviceRecommendations.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.title} — {formatCurrencyINR(s.unitPrice)}
                </option>
              ))}
            </select>
            <span className="hidden text-[10px] text-slate-400 md:inline">
              <kbd className="rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[9px] text-slate-500">Enter</kbd> next · <kbd className="rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[9px] text-slate-500">Alt+A</kbd> add row · <kbd className="rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[9px] text-slate-500">Ctrl+Enter</kbd> issue
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] border-collapse text-xs">
            <thead>
              <tr className="divide-x divide-slate-200 border-b border-slate-300 bg-slate-100/95 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                <th className="w-10 px-2 py-2.5 text-center">#</th>
                <th className="min-w-[240px] px-2.5 py-2.5 text-left">Item / Service</th>
                <th className="w-36 px-2.5 py-2.5 text-left">Category</th>
                <th className="w-16 px-2 py-2.5 text-right">Qty</th>
                <th className="w-28 px-2.5 py-2.5 text-right">Rate (₹)</th>
                <th className="w-24 px-2.5 py-2.5 text-right">Disc (₹)</th>
                <th className="w-20 px-2 py-2.5 text-right">GST %</th>
                <th className="w-24 px-2.5 py-2.5 text-right">Taxable</th>
                <th className="w-20 px-2.5 py-2.5 text-right">Tax (₹)</th>
                <th className="w-28 px-2.5 py-2.5 text-right">Total</th>
                <th className="w-11 px-1 py-2.5 text-center">
                  <span className="sr-only">Action</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {computedLines.length === 0 ? (
                <tr className="border-b border-slate-200">
                  <td colSpan={11} className="px-4 py-8 text-center text-xs text-slate-400">
                    No line items yet. Enter an item in the row below or use Quick Add above.
                  </td>
                </tr>
              ) : (
                computedLines.map((row, idx) => {
                  const rowKey = row.id ?? String(idx);
                  return (
                    <tr
                      key={rowKey}
                      className="group divide-x divide-slate-200 border-b border-slate-200 bg-white transition-colors duration-100 hover:bg-slate-50/50"
                    >
                      <td className="px-2 text-center font-mono text-[11px] font-semibold text-slate-400 tabular-nums bg-slate-50/50">
                        {idx + 1}
                      </td>
                      <td className="p-0">
                        <input
                          type="text"
                          value={row.description}
                          onChange={(e) =>
                            updateLineItem(idx, { description: e.target.value })
                          }
                          aria-label={`Item ${idx + 1} description`}
                          className={`${cellInputBase} font-semibold text-slate-900`}
                        />
                      </td>
                      <td className="p-0">
                        <select
                          value={row.category}
                          onChange={(e) =>
                            updateLineItem(idx, {
                              category: e.target.value as InvoiceItem["category"],
                            })
                          }
                          aria-label={`Item ${idx + 1} category`}
                          className={`${cellInputBase} font-medium text-slate-700`}
                        >
                          <option value="consultation">Consultation</option>
                          <option value="procedure">Procedure / Therapy</option>
                          <option value="lab_test">Diagnostics</option>
                          <option value="medicine">{row.prescriptionId ? "Medicine" : "Optical"}</option>
                        </select>
                      </td>
                      <td className="p-0">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={
                            rowQtyInputs[rowKey] !== undefined
                              ? rowQtyInputs[rowKey]
                              : String(row.quantity)
                          }
                          onChange={(e) => {
                            const raw = e.target.value.replace(/[^\d]/g, "");
                            setRowQtyInputs((prev) => ({ ...prev, [rowKey]: raw }));
                            const parsed = parseInt(raw, 10);
                            if (Number.isFinite(parsed) && parsed >= 1) {
                              updateLineItem(idx, { quantity: parsed });
                            }
                          }}
                          onBlur={() => {
                            const raw = rowQtyInputs[rowKey];
                            const parsed = parseInt(raw ?? "", 10);
                            if (raw !== undefined && (!Number.isFinite(parsed) || parsed < 1)) {
                              updateLineItem(idx, { quantity: 1 });
                            }
                            setRowQtyInputs((prev) => {
                              const next = { ...prev };
                              delete next[rowKey];
                              return next;
                            });
                          }}
                          aria-label={`Item ${idx + 1} quantity`}
                          className={`${cellInputBase} text-right font-semibold tabular-nums`}
                        />
                      </td>
                      <td className="p-0">
                        <input
                          type="number"
                          min={0}
                          value={row.unitPrice}
                          onChange={(e) =>
                            updateLineItem(idx, {
                              unitPrice: Math.max(0, parseFloat(e.target.value) || 0),
                            })
                          }
                          aria-label={`Item ${idx + 1} unit rate`}
                          className={`${cellInputBase} text-right font-semibold tabular-nums`}
                        />
                      </td>
                      <td className="p-0">
                        <input
                          type="number"
                          min={0}
                          value={row.discount}
                          onChange={(e) =>
                            updateLineItem(idx, {
                              discount: Math.max(0, parseFloat(e.target.value) || 0),
                            })
                          }
                          aria-label={`Item ${idx + 1} discount`}
                          className={`${cellInputBase} text-right text-slate-700 tabular-nums`}
                        />
                      </td>
                      <td className="p-0">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="0.5"
                          disabled={gstMode === "exempt"}
                          value={gstMode === "exempt" ? 0 : row.gstRate}
                          onChange={(e) =>
                            updateLineItem(idx, {
                              gstRate: Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)),
                            })
                          }
                          aria-label={`Item ${idx + 1} GST percent`}
                          className={`${cellInputBase} text-right tabular-nums`}
                        />
                      </td>
                      <td className="px-2.5 text-right text-slate-600 tabular-nums bg-slate-50/40">
                        {formatCurrencyINR(row.calc.taxableValue)}
                      </td>
                      <td className="px-2.5 text-right text-slate-600 tabular-nums bg-slate-50/40">
                        {formatCurrencyINR(row.calc.gstAmount)}
                      </td>
                      <td className="px-2.5 text-right font-bold text-slate-900 tabular-nums bg-slate-50/60">
                        {formatCurrencyINR(row.calc.lineTotal)}
                      </td>
                      <td className="p-0 text-center">
                        <button
                          type="button"
                          onClick={() => removeItem(idx)}
                          aria-label={`Remove item ${idx + 1}`}
                          title="Remove row"
                          className="inline-flex h-10 w-full items-center justify-center text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>

            {/* Integrated Spreadsheet Entry Row (aligned 1:1 with grid columns) */}
            <tfoot>
              <tr className="divide-x divide-slate-200 border-t-2 border-slate-300 bg-slate-50/90">
                <td className="px-2 text-center bg-blue-50/50">
                  <Plus className="mx-auto h-3.5 w-3.5 text-[#2563EB]" />
                </td>
                <td className="p-0 relative">
                  <input
                    ref={entryDescRef}
                    type="text"
                    value={newItem.description}
                    onFocus={() => {
                      setItemHighlightIdx(0);
                      setItemSuggestOpen(true);
                      updateDropdownPosition();
                    }}
                    onBlur={() => {
                      window.setTimeout(() => setItemSuggestOpen(false), 160);
                    }}
                    onChange={(e) => {
                      setNewItem({ ...newItem, description: e.target.value });
                      setSelectedRecommendationMeta(null);
                      setItemHighlightIdx(0);
                      setItemSuggestOpen(true);
                      updateDropdownPosition();
                      if (lineEntryError) setLineEntryError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        if (itemSuggestOpen) {
                          e.preventDefault();
                          setItemSuggestOpen(false);
                        }
                        return;
                      }
                      if (itemSuggestOpen && itemSuggestions.length > 0) {
                        if (e.key === "ArrowDown") {
                          e.preventDefault();
                          const next = (clampedItemHighlightIdx + 1) % itemSuggestions.length;
                          setItemHighlightIdx(next);
                          const child = itemDropdownRef.current?.children[next] as
                            | HTMLElement
                            | undefined;
                          child?.scrollIntoView({ block: "nearest" });
                          return;
                        }
                        if (e.key === "ArrowUp") {
                          e.preventDefault();
                          const prev =
                            clampedItemHighlightIdx === 0
                              ? itemSuggestions.length - 1
                              : clampedItemHighlightIdx - 1;
                          setItemHighlightIdx(prev);
                          const child = itemDropdownRef.current?.children[prev] as
                            | HTMLElement
                            | undefined;
                          child?.scrollIntoView({ block: "nearest" });
                          return;
                        }
                        if (e.key === "Enter") {
                          e.preventDefault();
                          const picked = itemSuggestions[clampedItemHighlightIdx];
                          if (picked) {
                            handlePickRecommendation(picked);
                            return;
                          }
                        }
                      }
                      if (e.key === "Enter") {
                        e.preventDefault();
                        entryQtyRef.current?.focus();
                      }
                    }}
                    placeholder="Type service, optical brand, frame code, or SKU..."
                    aria-label="New item description"
                    autoComplete="off"
                    className={entryInputBase}
                  />
                </td>
                <td className="p-0">
                  <select
                    value={newItem.category}
                    onChange={(e) =>
                      setNewItem({ ...newItem, category: e.target.value as InvoiceItem["category"] })
                    }
                    aria-label="New item category"
                    className={`${entryInputBase} font-medium text-slate-700`}
                  >
                    <option value="consultation">Consultation</option>
                    <option value="procedure">Procedure / Therapy</option>
                    <option value="lab_test">Diagnostics</option>
                    <option value="medicine">Optical</option>
                  </select>
                </td>
                <td className="p-0">
                  <input
                    ref={entryQtyRef}
                    type="text"
                    inputMode="numeric"
                    value={newQtyInput !== null ? newQtyInput : String(newItem.quantity)}
                    onChange={(e) => {
                      const raw = e.target.value.replace(/[^\d]/g, "");
                      setNewQtyInput(raw);
                      const parsed = parseInt(raw, 10);
                      if (Number.isFinite(parsed) && parsed >= 1) {
                        setNewItem({ ...newItem, quantity: parsed });
                      }
                    }}
                    onBlur={() => {
                      const parsed = parseInt(newQtyInput ?? "", 10);
                      if (!Number.isFinite(parsed) || parsed < 1) {
                        setNewItem({ ...newItem, quantity: 1 });
                      }
                      setNewQtyInput(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        entryRateRef.current?.focus();
                      }
                    }}
                    aria-label="New item quantity"
                    className={`${entryInputBase} text-right font-semibold tabular-nums`}
                  />
                </td>
                <td className="p-0">
                  <input
                    ref={entryRateRef}
                    type="number"
                    min={0}
                    value={newItem.unitPrice || ""}
                    onChange={(e) => {
                      setNewItem({ ...newItem, unitPrice: Math.max(0, parseFloat(e.target.value) || 0) });
                      if (lineEntryError) setLineEntryError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        entryDiscRef.current?.focus();
                      }
                    }}
                    placeholder="0.00"
                    aria-label="New item unit rate"
                    className={`${entryInputBase} text-right font-semibold tabular-nums`}
                  />
                </td>
                <td className="p-0">
                  <input
                    ref={entryDiscRef}
                    type="number"
                    min={0}
                    value={newItem.discount || ""}
                    onChange={(e) =>
                      setNewItem({ ...newItem, discount: Math.max(0, parseFloat(e.target.value) || 0) })
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (gstMode === "exempt") {
                          addItem();
                        } else {
                          entryGstRef.current?.focus();
                        }
                      }
                    }}
                    placeholder="0"
                    aria-label="New item discount"
                    className={`${entryInputBase} text-right tabular-nums`}
                  />
                </td>
                <td className="p-0">
                  <input
                    ref={entryGstRef}
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    disabled={gstMode === "exempt"}
                    value={gstMode === "exempt" ? 0 : newItem.gstRate || ""}
                    onChange={(e) =>
                      setNewItem({
                        ...newItem,
                        gstRate: Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)),
                      })
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addItem();
                      }
                    }}
                    placeholder="0"
                    aria-label="New item GST percent"
                    className={`${entryInputBase} text-right tabular-nums`}
                  />
                </td>
                <td colSpan={3} className="px-2.5 text-right text-[11px] text-slate-500 tabular-nums bg-slate-50">
                  {lineEntryError ? (
                    <span className="font-semibold text-rose-600">{lineEntryError}</span>
                  ) : entryPreview ? (
                    <span className="font-bold text-slate-800">
                      Est. {formatCurrencyINR(entryPreview.lineTotal)}
                      {gstMode !== "exempt" && entryPreview.gstAmount > 0 && (
                        <span className="ml-1 font-normal text-slate-400">
                          (Tax {formatCurrencyINR(entryPreview.gstAmount)})
                        </span>
                      )}
                    </span>
                  ) : (
                    <span className="text-slate-400">Enter rate to preview</span>
                  )}
                </td>
                <td className="p-0 text-center">
                  <button
                    type="button"
                    onClick={addItem}
                    className="inline-flex h-10 w-full items-center justify-center bg-[#2563EB] text-[11px] font-bold text-white transition-colors hover:bg-blue-700 cursor-pointer"
                  >
                    Add
                  </button>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        {selectedRecommendationMeta ? (
          <div className="flex items-center justify-between border-t border-blue-100 bg-blue-50/60 px-3.5 py-1.5 text-[11px] text-blue-900">
            <span className="flex items-center gap-1.5 font-medium">
              <Sparkles className="h-3.5 w-3.5 text-[#2563EB]" />
              Fetched details: {selectedRecommendationMeta}
            </span>
            <span className="text-[10px] text-blue-700">
              Press Enter across Qty / Rate / Disc / GST to add row
            </span>
          </div>
        ) : null}
      </div>

      {typeof document !== "undefined" &&
        itemSuggestOpen &&
        dropdownRect &&
        itemSuggestions.length > 0 &&
        createPortal(
          <div
            style={{
              position: "fixed",
              left: dropdownRect.left,
              top: dropdownRect.openUp ? undefined : dropdownRect.top,
              bottom: dropdownRect.openUp ? window.innerHeight - dropdownRect.top : undefined,
              width: Math.min(dropdownRect.width, window.innerWidth - dropdownRect.left - 16),
              zIndex: 60,
            }}
            className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
          >
            <div
              ref={itemDropdownRef}
              className="max-h-64 overflow-y-auto divide-y divide-slate-100"
            >
              {itemSuggestions.map((rec, idx) => {
                const isActive = idx === clampedItemHighlightIdx;
                const isOutOfStock = rec.source === "inventory" && (rec.stockQty ?? 0) <= 0;
                return (
                  <button
                    key={rec.key}
                    type="button"
                    onMouseEnter={() => setItemHighlightIdx(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handlePickRecommendation(rec);
                    }}
                    className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                      isActive ? "bg-blue-50" : "hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold ${
                          isActive
                            ? "bg-[#2563EB] text-white"
                            : rec.source === "inventory"
                              ? "bg-amber-50 text-amber-700 border border-amber-200"
                              : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {rec.source === "inventory" ? (
                          <Glasses className="h-3.5 w-3.5" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-semibold text-slate-900">
                            {rec.title}
                          </span>
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                              rec.source === "inventory"
                                ? "bg-amber-50 text-amber-800 border border-amber-200"
                                : "bg-blue-50 text-blue-700 border border-blue-200"
                            }`}
                          >
                            {rec.badgeLabel}
                          </span>
                          {rec.source === "inventory" ? (
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                                isOutOfStock
                                  ? "bg-rose-50 text-rose-700 border border-rose-200"
                                  : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              }`}
                            >
                              {isOutOfStock ? "Out (0)" : `${rec.stockQty} in stock`}
                            </span>
                          ) : null}
                        </div>
                        {rec.subtitle ? (
                          <div className="truncate text-[10px] font-mono text-slate-500 mt-0.5">
                            {rec.subtitle}
                          </div>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 text-right">
                      <div>
                        <div className="font-bold text-slate-900 tabular-nums">
                          {formatCurrencyINR(rec.unitPrice)}
                        </div>
                        <div className="text-[10px] text-slate-500 tabular-nums">
                          GST {gstMode === "exempt" ? 0 : rec.gstRate}%
                        </div>
                      </div>
                      <CornerDownLeft
                        className={`h-3.5 w-3.5 ${
                          isActive ? "text-[#2563EB]" : "text-slate-300"
                        }`}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-3 py-1.5 text-[10px] text-slate-500">
              <span>↑ ↓ move · Enter picks highlighted</span>
              <span>Click any item to fetch saved price &amp; GST</span>
            </div>
          </div>,
          document.body
        )}

      {/* Row 3: Settlement & Accounting Summary */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Payment & Settlement */}
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs lg:col-span-7">
          <div className="space-y-2">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Wallet className="h-3.5 w-3.5 text-slate-400" />
              Payment Settlement
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  {
                    id: "full",
                    label: "Full Payment",
                    activeClass: "border-emerald-600 bg-emerald-600 text-white shadow-xs",
                    idleClass: "border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-200 hover:bg-emerald-50/60 hover:text-emerald-700",
                  },
                  {
                    id: "partial",
                    label: "Partial Payment",
                    activeClass: "border-amber-500 bg-amber-500 text-white shadow-xs",
                    idleClass: "border-slate-200 bg-slate-50 text-slate-700 hover:border-amber-200 hover:bg-amber-50/60 hover:text-amber-700",
                  },
                  {
                    id: "unpaid",
                    label: "Unpaid / Credit",
                    activeClass: "border-rose-600 bg-rose-600 text-white shadow-xs",
                    idleClass: "border-slate-200 bg-slate-50 text-slate-700 hover:border-rose-200 hover:bg-rose-50/60 hover:text-rose-700",
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setPaymentOption(opt.id);
                    savePreferences({ paymentOption: opt.id });
                  }}
                  className={`h-9 rounded-lg border px-3 text-xs font-semibold transition-colors cursor-pointer ${
                    paymentOption === opt.id ? opt.activeClass : opt.idleClass
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {paymentOption === "partial" && (
              <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2">
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-600">
                      Amount Paid Now (₹)
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setPartialPaidInput(String(round2(totals.grandTotal / 2)))
                      }
                      className="text-[11px] font-medium text-blue-600 hover:underline cursor-pointer"
                    >
                      50%
                    </button>
                  </div>
                  <Input
                    type="number"
                    min={0}
                    max={totals.grandTotal}
                    value={partialPaidInput}
                    onChange={(e) => setPartialPaidInput(e.target.value)}
                    placeholder={`Max ${formatCurrencyINR(totals.grandTotal)}`}
                    className="h-9 rounded-lg border-slate-200 text-xs font-semibold tabular-nums"
                  />
                </div>
                <div className="flex flex-col justify-center rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2">
                  <span className="text-[11px] font-medium text-amber-800">Balance Due</span>
                  <span className="text-sm font-bold text-amber-900 tabular-nums">
                    {formatCurrencyINR(balanceDueAmount)}
                  </span>
                </div>
              </div>
            )}
          </div>

          {paymentOption !== "unpaid" && (
            <div className="space-y-2 border-t border-slate-100 pt-3">
              <label className="block text-xs font-semibold text-slate-700">
                Payment Mode
              </label>
              <div className="flex flex-wrap gap-1.5">
                {(["upi", "cash", "card", "netbanking", "insurance"] as PaymentMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      setPaymentMode(mode);
                      savePreferences({ paymentMode: mode });
                    }}
                    className={`h-8 rounded-lg border px-3 text-[11px] font-semibold uppercase tracking-wide transition-colors cursor-pointer ${
                      paymentMode === mode
                        ? "border-[#2563EB] bg-blue-50 text-[#2563EB]"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {mode === "netbanking" ? "NetBanking" : mode}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1.5 border-t border-slate-100 pt-3">
            <label className="block text-xs font-medium text-slate-600">
              Payment Reference / Staff Note (optional)
            </label>
            <StaffMentionInput
              value={transactionRef}
              onChange={(val, mentions) => {
                setTransactionRef(val);
                setMentionedStaff(mentions);
              }}
              placeholder="UTR / Card Ref / @tag staff remarks..."
              onQuickNotify={async (mentions) => {
                const isUuidStr = (v?: string | null) =>
                  Boolean(
                    v &&
                      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
                  );
                const { sentCount } = await dispatchStaffMentions({
                  recipientUserIds: mentions.map((s) => s.userId),
                  message:
                    transactionRef.trim() ||
                    `Billing remark for ${currentPatientName || "Patient"}`,
                  sourcePage: "Billing & Invoicing",
                  sourcePath: isUuidStr(currentPatientId)
                    ? `/billing?patientId=${currentPatientId}`
                    : "/billing",
                  patientId: isUuidStr(currentPatientId) ? currentPatientId : null,
                  patientName: currentPatientName || null,
                  patientUhid: currentUhid || null,
                  patientPhone: currentPatientPhone || null,
                  appointmentId: isUuidStr(appointmentId) ? appointmentId : null,
                  branchId: activeBranchId || null,
                  metadataJson: {
                    doctorName: doctorName || null,
                    department: "Billing",
                  },
                });
                if (sentCount > 0) {
                  toast.success(`Notified ${sentCount} staff member${sentCount > 1 ? "s" : ""}`);
                  setMentionedStaff([]);
                }
              }}
              quickNotifyLabel="Notify"
            />
          </div>
        </div>

        {/* Right: Accounting Summary & Actions */}
        <div className="flex flex-col justify-between space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs lg:col-span-5">
          <div className="space-y-2 text-xs">
            <h2 className="text-xs font-semibold text-slate-800 pb-1 border-b border-slate-100">
              Invoice Summary
            </h2>

            <div className="flex justify-between text-slate-600">
              <span>Gross Subtotal</span>
              <span className="font-medium text-slate-900 tabular-nums">
                {formatCurrencyINR(totals.grossSubtotal)}
              </span>
            </div>

            {totals.discountTotal > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Item Discounts</span>
                <span className="font-medium tabular-nums">
                  - {formatCurrencyINR(totals.discountTotal)}
                </span>
              </div>
            )}

            <div className="flex justify-between text-slate-600">
              <span>
                Taxable Value ({gstMode === "include" ? "Inclusive" : gstMode === "exempt" ? "Exempt" : "Exclusive"})
              </span>
              <span className="font-medium text-slate-900 tabular-nums">
                {formatCurrencyINR(totals.taxableTotal)}
              </span>
            </div>

            {gstMode !== "exempt" &&
              (totals.isInterState ? (
                <div className="flex justify-between text-slate-600">
                  <span>IGST ({placeOfSupply})</span>
                  <span className="font-medium text-slate-900 tabular-nums">
                    {formatCurrencyINR(totals.taxTotal)}
                  </span>
                </div>
              ) : (
                <>
                  <div className="flex justify-between text-slate-600">
                    <span>CGST</span>
                    <span className="font-medium text-slate-900 tabular-nums">
                      {formatCurrencyINR(totals.taxTotal / 2)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>SGST</span>
                    <span className="font-medium text-slate-900 tabular-nums">
                      {formatCurrencyINR(totals.taxTotal / 2)}
                    </span>
                  </div>
                </>
              ))}

            <div className="flex items-baseline justify-between border-t border-slate-200 pt-2.5">
              <span className="text-sm font-semibold text-slate-900">Net Payable</span>
              <span className="text-xl font-bold text-slate-900 tabular-nums">
                {formatCurrencyINR(totals.grandTotal)}
              </span>
            </div>

            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs">
              <div>
                <span className="text-slate-500">Paid Now: </span>
                <span className="font-semibold text-emerald-700 tabular-nums">
                  {formatCurrencyINR(paidNowAmount)}
                </span>
              </div>
              <div>
                <span className="text-slate-500">Balance: </span>
                <span
                  className={`font-semibold tabular-nums ${
                    balanceDueAmount > 0 ? "text-amber-700" : "text-slate-700"
                  }`}
                >
                  {formatCurrencyINR(balanceDueAmount)}
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-2 pt-1">
            {submitError && (
              <div className="flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs font-medium text-rose-700">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            {successToast && (
              <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs font-semibold text-emerald-800">
                <CheckCircle className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>{successToast}</span>
              </div>
            )}

            <Button
              type="button"
              onClick={handleCreateInvoice}
              disabled={items.length === 0 || isBusy || !canIssue}
              title={canIssue ? undefined : "Issue Bills is not ticked in your Staff Access"}
              className="h-10 w-full gap-2 rounded-lg bg-[#2563EB] text-xs font-semibold shadow-xs hover:bg-blue-700"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Generating Invoice...
                </>
              ) : (
                <>
                  <CheckCircle className="h-4 w-4" />
                  {paidNowAmount > 0 ? "Issue Invoice & Record Payment" : "Issue Invoice"}
                </>
              )}
            </Button>

            {!canIssue && (
              <p className="text-[11px] text-slate-500">
                Save this as a draft. Someone with &quot;Issue Bills&quot; in Staff Access can issue it.
              </p>
            )}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleSaveDraft}
                disabled={items.length === 0 || isBusy}
                className="h-9 w-full gap-1.5 rounded-lg border-blue-200 text-xs font-semibold text-blue-700 hover:bg-blue-50"
              >
                {isSavingDraft ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                {savedDraft ? "Update Draft" : "Save Draft"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setTemplatePrintOpen(true)}
                className="h-9 w-full gap-1.5 rounded-lg border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-3.5 w-3.5" /> Preview Print
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Clinic Print Settings Preview Modal */}
      <UniversalPrintModal
        open={templatePrintOpen}
        onOpenChange={setTemplatePrintOpen}
        templateType="opd_billing"
        title={`Invoice Preview — ${currentPatientName || "Patient"}`}
        data={{
          patientName: currentPatientName || "Patient",
          uhid: currentUhid || "N/A",
          age: currentAge,
          gender: currentGender,
          phone: currentPatientPhone,
          address: currentAddress,
          doctorName: doctorName || "",
          billNo: previewBillNo,
          invoiceNo: previewBillNo,
          date: formattedInvoiceDate || new Date().toLocaleDateString("en-IN"),
          billingEntity: selectedEntity
            ? {
                name: selectedEntity.name,
                legalName: selectedEntity.legalName,
                logoUrl: selectedEntity.logoUrl,
                gstin: selectedEntity.gstin,
                stateCode: selectedEntity.stateCode,
                address: [
                  selectedEntity.addressLine1,
                  selectedEntity.addressLine2,
                  selectedEntity.city,
                  selectedEntity.pincode,
                ]
                  .filter(Boolean)
                  .join(", "),
                phone: selectedEntity.phone,
                email: selectedEntity.email,
                bannerTitle: selectedEntity.bannerTitle,
                isGstEnabled: gstMode !== "exempt",
              }
            : undefined,
          billingItems: computedLines.map((row, idx) => ({
            srNo: idx + 1,
            description: row.description,
            hsn: "",
            qty: row.quantity,
            rate: row.unitPrice,
            discount: row.calc.discount,
            gstRate: row.calc.gstRate,
            taxable: row.calc.taxableValue,
            tax: row.calc.gstAmount,
            amount: row.calc.lineTotal,
          })),
        }}
        availableTemplates={[
          { id: "opd_billing", label: "OPD Bill (A4)" },
          { id: "opd_receipt", label: "OPD Receipt" },
          { id: "thermal_print", label: "80mm Thermal Bill" },
        ]}
      />
    </div>
  );
}
