"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileImage,
  History,
  Loader2,
  Pill,
  RotateCw,
  ScanText,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { OpdReasonSelector } from "@/components/opd/OpdReasonSelector";
import {
  AddRowButton,
  CompactInput,
  CompactSelect,
  CompactTextarea,
  FieldLabel,
  FormSection,
  RemoveRowButton,
} from "@/components/opd/workups/ClinicalFormPrimitives";
import { OpdAiHighlightProvider } from "@/components/opd/workups/OpdAiHighlightContext";
import { prefillWorkupFromSources } from "@/lib/opd-workup-autofill";
import { GeneralOpdForm } from "@/components/opd/workups/GeneralOpdForm";
import { RefractionForm } from "@/components/opd/workups/RefractionForm";
import { CaseSheetForm } from "@/components/opd/workups/CaseSheetForm";
import { OrthopticsBvForm } from "@/components/opd/workups/OrthopticsBvForm";
import { MyopiaCaseSheetForm } from "@/components/opd/workups/MyopiaCaseSheetForm";
import { RgpLensForm } from "@/components/opd/workups/RgpLensForm";
import { ScleralLensForm } from "@/components/opd/workups/ScleralLensForm";
import { SoftContactLensForm } from "@/components/opd/workups/SoftContactLensForm";
import {
  OPD_WORKUP_META,
  OPD_WORKUP_REASONS,
  createEmptyWorkupData,
  type AnyOpdWorkupData,
  type CaseSheetData,
  type GeneralOpdData,
  type MyopiaCaseSheetData,
  type OpdWorkupReason,
  type OrthopticsBvData,
  type RefractionData,
  type RgpLensData,
  type ScleralLensData,
  type SoftContactLensData,
} from "@/lib/validations/opd-workup";
import { useActiveBranch } from "@/hooks/useActiveBranch";
import { cn } from "@/lib/utils";

interface EphemeralPage {
  id: string;
  name: string;
  mimeType: string;
  previewUrl: string;
  dataBase64: string;
  isPdf: boolean;
}

interface BranchOption {
  id: string;
  name: string;
  branchCode?: string;
  isPrimary?: boolean;
}

interface DoctorOption {
  id: string;
  fullName: string;
  specialty?: string;
}

interface PatientCandidate {
  id: string;
  uhid: string;
  fullName: string;
  phone: string;
  gender: "male" | "female" | "other";
  age?: number | null;
  dateOfBirth?: string | null;
  city?: string | null;
  address?: string | null;
}

interface HistoricalRxRow {
  id: string;
  brandName: string;
  dosage: string;
  frequency: string;
  durationDays: string;
  instructions: string;
}

interface SavedRecordSummary {
  patientId: string;
  uhid: string;
  patientName: string;
  appointmentId: string;
  visitDate: string;
  consultationsCount: number;
  hasPrescription: boolean;
}

const GENDER_OPTIONS = ["male", "female", "other"] as const;

function buildInitialWorkupsMap(): Record<OpdWorkupReason, AnyOpdWorkupData> {
  return {
    ORTHOPTICS_BV: createEmptyWorkupData("ORTHOPTICS_BV"),
    MYOPIA_CASE_SHEET: createEmptyWorkupData("MYOPIA_CASE_SHEET"),
    RGP_LENS: createEmptyWorkupData("RGP_LENS"),
    SCLERAL_LENS: createEmptyWorkupData("SCLERAL_LENS"),
    SOFT_CONTACT_LENS: createEmptyWorkupData("SOFT_CONTACT_LENS"),
    GENERAL_OPD: createEmptyWorkupData("GENERAL_OPD"),
    REFRACTION: createEmptyWorkupData("REFRACTION"),
    CASE_SHEET: createEmptyWorkupData("CASE_SHEET"),
  };
}

function readFileAsBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

async function prepareEphemeralDocument(file: File, id: string): Promise<EphemeralPage> {
  const isPdf = file.type === "application/pdf";
  const previewUrl = URL.createObjectURL(file);

  if (isPdf) {
    const dataBase64 = await readFileAsBase64(file);
    return {
      id,
      name: file.name,
      mimeType: "application/pdf",
      previewUrl,
      dataBase64,
      isPdf: true,
    };
  }

  // Downscale large camera photos client-side to <= 1800px JPEG for fast AI extraction
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Invalid image"));
      el.src = previewUrl;
    });
    const maxDim = 1800;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    if (scale < 1 || file.size > 1.5 * 1024 * 1024) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.86);
        const commaIdx = dataUrl.indexOf(",");
        return {
          id,
          name: file.name,
          mimeType: "image/jpeg",
          previewUrl,
          dataBase64: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
          isPdf: false,
        };
      }
    }
  } catch {
    // Fallback to raw image bytes
  }

  const dataBase64 = await readFileAsBase64(file);
  return {
    id,
    name: file.name,
    mimeType: file.type || "image/jpeg",
    previewUrl,
    dataBase64,
    isPdf: false,
  };
}

function getYesterdayIso(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.toISOString().slice(0, 10);
}

export function HistoricalEntryWorkspace() {
  const { activeBranchId } = useActiveBranch();

  // Reference lists
  const [branches, setBranches] = React.useState<BranchOption[]>([]);
  const [doctors, setDoctors] = React.useState<DoctorOption[]>([]);
  const [loadingRefs, setLoadingRefs] = React.useState(true);

  // Ephemeral scanned/uploaded pages (NEVER stored on disk or DB)
  const [pages, setPages] = React.useState<EphemeralPage[]>([]);
  const [activePageIdx, setActivePageIdx] = React.useState(0);
  const [zoomPct, setZoomPct] = React.useState(100);
  const [rotationDeg, setRotationDeg] = React.useState(0);
  const [isDragging, setIsDragging] = React.useState(false);
  const [isScanning, setIsScanning] = React.useState(false);
  const [scanHintReasons, setScanHintReasons] = React.useState<OpdWorkupReason[]>([]);
  const [scanSummary, setScanSummary] = React.useState<string | null>(null);
  const [uncertainFields, setUncertainFields] = React.useState<string[]>([]);

  const pagesRef = React.useRef<EphemeralPage[]>([]);
  React.useEffect(() => {
    pagesRef.current = pages;
  }, [pages]);

  // Revoke any remaining Object URLs if user leaves the page
  React.useEffect(() => {
    return () => {
      for (const p of pagesRef.current) {
        URL.revokeObjectURL(p.previewUrl);
      }
    };
  }, []);

  // Patient matching & registration state
  const [patientMode, setPatientMode] = React.useState<"new" | "existing">("new");
  const [matchedPatient, setMatchedPatient] = React.useState<PatientCandidate | null>(null);
  const [patientSearchQuery, setPatientSearchQuery] = React.useState("");
  const [patientSuggestions, setPatientSuggestions] = React.useState<PatientCandidate[]>([]);
  const [searchingPatients, setSearchingPatients] = React.useState(false);

  const [fullName, setFullName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [phoneUnavailable, setPhoneUnavailable] = React.useState(false);
  const [gender, setGender] = React.useState<"male" | "female" | "other">("male");
  const [age, setAge] = React.useState("");
  const [dateOfBirth, setDateOfBirth] = React.useState("");
  const [city, setCity] = React.useState("");
  const [address, setAddress] = React.useState("");
  const [referredBy, setReferredBy] = React.useState("");

  // Backdated Visit metadata
  const [visitDate, setVisitDate] = React.useState<string>(getYesterdayIso);
  const [timeSlot, setTimeSlot] = React.useState("10:00");
  const [branchId, setBranchId] = React.useState("");
  const [doctorId, setDoctorId] = React.useState("");
  const [chiefComplaintSummary, setChiefComplaintSummary] = React.useState("");
  const [diagnosisSummary, setDiagnosisSummary] = React.useState("");
  const [consultationNotes, setConsultationNotes] = React.useState("");

  // OPD multi-tab workups
  const [addedPages, setAddedPages] = React.useState<OpdWorkupReason[]>(["GENERAL_OPD"]);
  const [selectedReason, setSelectedReason] = React.useState<OpdWorkupReason>("GENERAL_OPD");
  const [workupsByReason, setWorkupsByReason] = React.useState<
    Record<OpdWorkupReason, AnyOpdWorkupData>
  >(buildInitialWorkupsMap);
  const [dirtyReasons, setDirtyReasons] = React.useState<OpdWorkupReason[]>([]);
  const [highlightsByReason, setHighlightsByReason] = React.useState<
    Partial<Record<OpdWorkupReason, Set<string>>>
  >({});

  // Optional Prescription section
  const [rxExpanded, setRxExpanded] = React.useState(false);
  const [rxDiagnosis, setRxDiagnosis] = React.useState("");
  const [rxAdvice, setRxAdvice] = React.useState("");
  const [rxFollowUpInstructions, setRxFollowUpInstructions] = React.useState("");
  const [rxItems, setRxItems] = React.useState<HistoricalRxRow[]>([]);

  const [isSaving, setIsSaving] = React.useState(false);
  const [lastSaved, setLastSaved] = React.useState<SavedRecordSummary | null>(null);

  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const cameraInputRef = React.useRef<HTMLInputElement>(null);

  // Fetch clinic branches and doctors
  React.useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch("/api/crm/branches?activeOnly=true").then((r) => r.json().catch(() => null)),
      fetch("/api/crm/doctors").then((r) => r.json().catch(() => null)),
    ])
      .then(([bData, dData]) => {
        if (cancelled) return;
        const bList: BranchOption[] = Array.isArray(bData?.branches) ? bData.branches : [];
        const dList: DoctorOption[] = Array.isArray(dData?.doctors) ? dData.doctors : [];
        setBranches(bList);
        setDoctors(dList);
        const preferredBranch =
          bList.find((b) => b.id === activeBranchId) ||
          bList.find((b) => b.isPrimary) ||
          bList[0];
        if (preferredBranch) setBranchId(preferredBranch.id);
        if (dList[0]) setDoctorId(dList[0].id);
      })
      .finally(() => {
        if (!cancelled) setLoadingRefs(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeBranchId]);

  // Debounced patient lookup for deduplication
  React.useEffect(() => {
    const q = patientSearchQuery.trim();
    if (q.length < 2) {
      return;
    }
    const timer = window.setTimeout(() => {
      setSearchingPatients(true);
      fetch(`/api/crm/patients?query=${encodeURIComponent(q)}&limit=8&compact=true`)
        .then((r) => r.json().catch(() => null))
        .then((res) => {
          if (res?.success && Array.isArray(res.patients)) {
            setPatientSuggestions(res.patients as PatientCandidate[]);
          }
        })
        .catch(() => {})
        .finally(() => setSearchingPatients(false));
    }, 220);
    return () => window.clearTimeout(timer);
  }, [patientSearchQuery]);

  const clearAllPhotos = React.useCallback(() => {
    setPages((prev) => {
      for (const p of prev) {
        URL.revokeObjectURL(p.previewUrl);
      }
      return [];
    });
    setActivePageIdx(0);
    setZoomPct(100);
    setRotationDeg(0);
  }, []);

  const handleResetAll = React.useCallback(
    (keepSuccess = false) => {
      clearAllPhotos();
      setScanSummary(null);
      setUncertainFields([]);
      setScanHintReasons([]);
      setPatientMode("new");
      setMatchedPatient(null);
      setPatientSearchQuery("");
      setPatientSuggestions([]);
      setFullName("");
      setPhone("");
      setPhoneUnavailable(false);
      setGender("male");
      setAge("");
      setDateOfBirth("");
      setCity("");
      setAddress("");
      setReferredBy("");
      setVisitDate(getYesterdayIso());
      setTimeSlot("10:00");
      setChiefComplaintSummary("");
      setDiagnosisSummary("");
      setConsultationNotes("");
      setAddedPages(["GENERAL_OPD"]);
      setSelectedReason("GENERAL_OPD");
      setWorkupsByReason(buildInitialWorkupsMap());
      setDirtyReasons([]);
      setHighlightsByReason({});
      setRxExpanded(false);
      setRxDiagnosis("");
      setRxAdvice("");
      setRxFollowUpInstructions("");
      setRxItems([]);
      if (!keepSuccess) setLastSaved(null);
    },
    [clearAllPhotos]
  );

  const handleAddFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const incoming = Array.from(fileList);
    const remaining = Math.max(0, 6 - pages.length);
    if (remaining === 0) {
      toast.error("Maximum 6 pages per historical visit scan.");
      return;
    }
    const slice = incoming.slice(0, remaining);
    const valid = slice.filter((f) =>
      [
        "image/jpeg",
        "image/jpg",
        "image/png",
        "image/webp",
        "application/pdf",
      ].includes(f.type)
    );
    if (valid.length === 0) {
      toast.error("Only JPG, PNG, WEBP images or PDF files are supported.");
      return;
    }

    try {
      const prepared = await Promise.all(
        valid.map((f, idx) =>
          prepareEphemeralDocument(f, `page-${pages.length + idx + 1}-${f.name}`)
        )
      );
      setPages((prev) => [...prev, ...prepared]);
      if (pages.length === 0) {
        setActivePageIdx(0);
      }
      setLastSaved(null);
    } catch {
      toast.error("Could not load selected file(s).");
    }
  };

  const handleRemovePage = (idx: number) => {
    setPages((prev) => {
      const removed = prev[idx];
      if (removed) URL.revokeObjectURL(removed.previewUrl);
      const next = prev.filter((_, i) => i !== idx);
      setActivePageIdx((cur) => Math.max(0, Math.min(cur, next.length - 1)));
      return next;
    });
  };

  const handleSelectMatchedPatient = (p: PatientCandidate) => {
    setPatientMode("existing");
    setMatchedPatient(p);
    setFullName(p.fullName);
    setPhone(p.phone === "0000000000" ? "" : p.phone);
    setPhoneUnavailable(p.phone === "0000000000");
    setGender(p.gender || "male");
    setAge(p.age !== null && p.age !== undefined ? String(p.age) : "");
    setDateOfBirth(p.dateOfBirth || "");
    setCity(p.city || "");
    setAddress(p.address || "");
    setPatientSuggestions([]);
    setPatientSearchQuery("");
  };

  const handleAiScan = async () => {
    if (pages.length === 0) {
      toast.error("Upload at least 1 photo or PDF page first.");
      return;
    }

    setIsScanning(true);
    setScanSummary(null);
    setUncertainFields([]);
    setLastSaved(null);

    try {
      const res = await fetch("/api/crm/historical-entry/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documents: pages.map((p) => ({
            mimeType: p.mimeType,
            dataBase64: p.dataBase64,
            label: p.name,
          })),
          preferredReasons: scanHintReasons.length > 0 ? scanHintReasons : undefined,
          branchNames: branches.map((b) => b.name),
          doctorNames: doctors.map((d) => d.fullName),
        }),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        toast.error(data?.error || "AI scan failed. You can still enter fields manually.");
        return;
      }

      if (data.isClinicalDocument === false) {
        setUncertainFields(Array.isArray(data.uncertainFields) ? data.uncertainFields : []);
        setScanSummary(
          data.scanSummary ||
            "No patient or clinical ophthalmology record found in this file. Upload a clinical sheet or enter manually."
        );
        toast.warning("This file does not appear to contain clinical patient data.");
        return;
      }

      // 1. Populate patient demographics (unless operator already locked an existing patient)
      const pScan = data.patient || {};
      if (patientMode === "new" && !matchedPatient) {
        if (pScan.fullName) setFullName(pScan.fullName);
        if (pScan.phone) {
          setPhone(pScan.phone);
          setPhoneUnavailable(false);
        }
        if (pScan.gender === "male" || pScan.gender === "female" || pScan.gender === "other") {
          setGender(pScan.gender);
        }
        if (pScan.age) setAge(pScan.age);
        if (pScan.dateOfBirth) setDateOfBirth(pScan.dateOfBirth);
        if (pScan.city) setCity(pScan.city);
        if (pScan.address) setAddress(pScan.address);
        if (pScan.referredBy) setReferredBy(pScan.referredBy);

        // Trigger lookup suggestion automatically if phone or name was extracted
        const lookupTerm = pScan.phone || pScan.fullName;
        if (lookupTerm && lookupTerm.trim().length >= 3) {
          setPatientSearchQuery(lookupTerm.trim());
        }
      }

      // 2. Populate visit details
      const vScan = data.visit || {};
      if (vScan.visitDate && /^\d{4}-\d{2}-\d{2}$/.test(vScan.visitDate)) {
        setVisitDate(vScan.visitDate);
      }
      if (vScan.branchNameHint) {
        const hint = String(vScan.branchNameHint).toLowerCase();
        const foundBranch = branches.find(
          (b) =>
            b.name.toLowerCase().includes(hint) ||
            hint.includes(b.name.toLowerCase()) ||
            (b.branchCode && hint.includes(b.branchCode.toLowerCase()))
        );
        if (foundBranch) setBranchId(foundBranch.id);
      }
      if (vScan.doctorNameHint) {
        const hint = String(vScan.doctorNameHint).toLowerCase().replace(/^dr\.?\s*/i, "");
        const foundDoc = doctors.find((d) =>
          d.fullName.toLowerCase().includes(hint)
        );
        if (foundDoc) setDoctorId(foundDoc.id);
      }
      if (vScan.chiefComplaintSummary) setChiefComplaintSummary(vScan.chiefComplaintSummary);
      if (vScan.diagnosisSummary) setDiagnosisSummary(vScan.diagnosisSummary);

      // 3. Populate detected OPD workup tabs & field highlights
      const detected: OpdWorkupReason[] = Array.isArray(data.detectedReasons)
        ? data.detectedReasons
        : ["GENERAL_OPD"];
      if (detected.length > 0) {
        setAddedPages((prev) => {
          const merged = Array.from(new Set([...detected, ...prev]));
          return OPD_WORKUP_REASONS.filter((r) => merged.includes(r));
        });
        setSelectedReason(detected[0]);
      }

      if (data.workupsByReason && typeof data.workupsByReason === "object") {
        setWorkupsByReason((prev) => {
          const next = { ...prev };
          for (const reason of detected) {
            if (data.workupsByReason[reason]) {
              next[reason] = data.workupsByReason[reason] as AnyOpdWorkupData;
            }
          }
          return next;
        });
        setDirtyReasons((prev) => Array.from(new Set([...prev, ...detected])));
      }

      if (data.highlightedByReason && typeof data.highlightedByReason === "object") {
        const nextHighlights: Partial<Record<OpdWorkupReason, Set<string>>> = {};
        for (const [reason, paths] of Object.entries(data.highlightedByReason)) {
          if (Array.isArray(paths)) {
            nextHighlights[reason as OpdWorkupReason] = new Set(
              paths.filter((x): x is string => typeof x === "string")
            );
          }
        }
        setHighlightsByReason(nextHighlights);
      }

      // 4. Optional Prescription extraction
      const rxScan = data.prescription;
      if (
        rxScan &&
        (rxScan.diagnosis ||
          rxScan.clinicalAdvice ||
          (Array.isArray(rxScan.items) && rxScan.items.length > 0))
      ) {
        setRxExpanded(true);
        if (rxScan.diagnosis) setRxDiagnosis(rxScan.diagnosis);
        if (rxScan.clinicalAdvice) setRxAdvice(rxScan.clinicalAdvice);
        if (Array.isArray(rxScan.items) && rxScan.items.length > 0) {
          setRxItems(
            (
              rxScan.items as Array<{
                brandName?: string;
                dosage?: string;
                frequency?: string;
                durationDays?: number;
                instructions?: string;
              }>
            ).map((item, idx) => ({
              id: `rx-${idx + 1}`,
              brandName: String(item.brandName || ""),
              dosage: String(item.dosage || "1 drop / 1 tab"),
              frequency: String(item.frequency || "1-0-1"),
              durationDays: String(
                item.durationDays && item.durationDays > 0 ? item.durationDays : 5
              ),
              instructions: String(item.instructions || ""),
            }))
          );
        }
      }

      setUncertainFields(Array.isArray(data.uncertainFields) ? data.uncertainFields : []);
      setScanSummary(
        data.scanSummary ||
          `Extracted ${detected.map((r) => OPD_WORKUP_META[r].shortLabel).join(", ")} — please verify highlighted values against the image.`
      );
      toast.success("AI scan complete! Verify the highlighted fields before saving.");
    } catch {
      toast.error("Network error while scanning document.");
    } finally {
      setIsScanning(false);
    }
  };

  const handleAddWorkupPage = (reason: OpdWorkupReason) => {
    setAddedPages((prev) => (prev.includes(reason) ? prev : [...prev, reason]));
    const { nextData, changed } = prefillWorkupFromSources(
      reason,
      workupsByReason[reason],
      workupsByReason
    );
    if (changed) {
      setWorkupsByReason((prev) => ({ ...prev, [reason]: nextData }));
      setDirtyReasons((prev) => (prev.includes(reason) ? prev : [...prev, reason]));
      toast.info(`Auto-filled shared fields into ${OPD_WORKUP_META[reason].shortLabel}`);
    }
    setSelectedReason(reason);
  };

  const handleRemoveWorkupPage = (reason: OpdWorkupReason) => {
    if (addedPages.length <= 1) return;
    const remaining = addedPages.filter((r) => r !== reason);
    setAddedPages(remaining);
    setDirtyReasons((prev) => prev.filter((r) => r !== reason));
    if (selectedReason === reason) {
      setSelectedReason(remaining[0]);
    }
  };

  const updateCurrentWorkup = (nextData: AnyOpdWorkupData) => {
    setWorkupsByReason((prev) => ({ ...prev, [selectedReason]: nextData }));
    setDirtyReasons((prev) =>
      prev.includes(selectedReason) ? prev : [...prev, selectedReason]
    );
  };

  const clearFieldHighlight = React.useCallback(
    (fieldPath: string) => {
      setHighlightsByReason((prev) => {
        const cur = prev[selectedReason];
        if (!cur || !cur.has(fieldPath)) return prev;
        const nextSet = new Set(cur);
        nextSet.delete(fieldPath);
        return { ...prev, [selectedReason]: nextSet };
      });
    },
    [selectedReason]
  );

  const handleSaveHistoricalRecord = async () => {
    if (!fullName.trim()) {
      toast.error("Patient Full Name is required.");
      return;
    }
    if (!phoneUnavailable && !phone.trim() && patientMode === "new") {
      toast.error("Enter patient mobile number or check 'No phone on file'.");
      return;
    }
    if (!branchId || !doctorId) {
      toast.error("Please select both Branch and Consultant Doctor.");
      return;
    }
    if (!visitDate || !/^\d{4}-\d{2}-\d{2}$/.test(visitDate)) {
      toast.error("Valid backdated Visit Date (YYYY-MM-DD) is required.");
      return;
    }

    setIsSaving(true);
    try {
      const reasonsToSave =
        addedPages.length > 0 ? addedPages : ([selectedReason] as OpdWorkupReason[]);

      const cleanRxItems = rxItems
        .filter((r) => r.brandName.trim())
        .map((r) => ({
          brandName: r.brandName.trim(),
          dosage: r.dosage.trim() || "As directed",
          frequency: r.frequency.trim() || "1-0-1",
          durationDays: Math.max(1, parseInt(r.durationDays, 10) || 5),
          instructions: r.instructions.trim() || undefined,
        }));

      const res = await fetch("/api/crm/historical-entry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientMode,
          existingPatientId:
            patientMode === "existing" && matchedPatient ? matchedPatient.id : null,
          patient: {
            fullName: fullName.trim(),
            gender,
            phone: phoneUnavailable ? "" : phone.trim(),
            phoneUnavailable,
            age: age.trim() ? Number(age) : null,
            dateOfBirth: dateOfBirth.trim() || null,
            city: city.trim() || null,
            address: address.trim() || null,
            referredBy: referredBy.trim() || null,
          },
          visit: {
            branchId,
            doctorId,
            appointmentDate: visitDate,
            timeSlot,
            chiefComplaint: chiefComplaintSummary.trim() || null,
            diagnosisSummary: diagnosisSummary.trim() || null,
            consultationNotes: consultationNotes.trim() || null,
          },
          consultations: reasonsToSave.map((reason) => ({
            workupReason: reason,
            workupData: workupsByReason[reason] as Record<string, unknown>,
          })),
          prescription:
            rxExpanded || cleanRxItems.length > 0
              ? {
                  diagnosis: rxDiagnosis.trim() || diagnosisSummary.trim() || null,
                  clinicalAdvice: rxAdvice.trim() || null,
                  followUpInstructions: rxFollowUpInstructions.trim() || null,
                  items: cleanRxItems,
                  therapies: [],
                }
              : undefined,
        }),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        toast.error(data?.error || "Failed to save historical record.");
        return;
      }

      const savedSummary: SavedRecordSummary = {
        patientId: data.patient?.id,
        uhid: data.patient?.uhid,
        patientName: data.patient?.fullName || fullName,
        appointmentId: data.appointment?.id,
        visitDate,
        consultationsCount: Array.isArray(data.consultations) ? data.consultations.length : 1,
        hasPrescription: Boolean(data.prescription),
      };

      // Immediately wipe ephemeral photos and reset workspace for next physical file
      handleResetAll(true);
      setLastSaved(savedSummary);
      toast.success(
        `Saved historical record for ${savedSummary.patientName} (${savedSummary.uhid}). Uploaded photos were discarded.`
      );
    } catch {
      toast.error("Network error while saving historical record.");
    } finally {
      setIsSaving(false);
    }
  };

  const activePage = pages[activePageIdx] ?? null;
  const activeHighlights =
    highlightsByReason[selectedReason] ?? (new Set<string>() as ReadonlySet<string>);

  const toggleHintReason = (reason: OpdWorkupReason) => {
    setScanHintReasons((prev) =>
      prev.includes(reason) ? prev.filter((r) => r !== reason) : [...prev, reason]
    );
  };

  return (
    <div className="space-y-4 pb-8">
      {/* Top Workspace Header */}
      <div className="rounded-xl border border-slate-300/85 bg-white px-4 py-3 shadow-xs ring-1 ring-slate-900/[0.03] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="h-9 w-9 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center shrink-0">
            <History className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base font-bold text-slate-900 tracking-tight">
                Historical Patient Entry &amp; AI Scan
              </h1>
              <Badge className="bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-semibold">
                Photos never stored
              </Badge>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload photos of physical OPD pads to autofill forms with AI, verify side-by-side, or type backdated records manually. No WhatsApp alerts are sent.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => handleResetAll(false)}
            className="h-8 text-xs gap-1.5 border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear Form
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={isSaving || loadingRefs}
            onClick={handleSaveHistoricalRecord}
            className="h-8 text-xs gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer shadow-xs"
          >
            {isSaving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" />
            )}
            Verify &amp; Save Historical Record
          </Button>
        </div>
      </div>

      {/* Confirmation Banner after previous save */}
      {lastSaved && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>
              Saved <strong>{lastSaved.patientName}</strong> ({lastSaved.uhid}) for visit date{" "}
              <strong>{lastSaved.visitDate}</strong> — {lastSaved.consultationsCount} OPD form(s)
              {lastSaved.hasPrescription ? " + Prescription" : ""} recorded. Temporary photos cleared.
            </span>
          </div>
          <Link
            href={`/patients?query=${encodeURIComponent(lastSaved.uhid)}`}
            className="text-xs font-semibold text-emerald-700 underline hover:text-emerald-900"
          >
            Open Patient Record →
          </Link>
        </div>
      )}

      {/* Main Split-Screen Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN: Ephemeral Photo / PDF Scanner & Side-by-Side Viewer */}
        <div className="xl:col-span-5 xl:sticky xl:top-4 space-y-3">
          <FormSection
            title="Physical File Viewer (Scan & Verify)"
            subtitle="Temporary preview only — cleared automatically once saved"
            action={
              pages.length > 0 ? (
                <button
                  type="button"
                  onClick={clearAllPhotos}
                  className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 cursor-pointer"
                >
                  Remove Photos
                </button>
              ) : null
            }
          >
            {/* Upload / Camera Dropzone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                void handleAddFiles(e.dataTransfer.files);
              }}
              className={cn(
                "rounded-lg border-2 border-dashed p-3 transition-colors text-center",
                isDragging
                  ? "border-blue-500 bg-blue-50/70"
                  : "border-slate-300 bg-slate-50/70 hover:border-slate-400"
              )}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,application/pdf"
                className="hidden"
                onChange={(e) => {
                  void handleAddFiles(e.target.files);
                  e.target.value = "";
                }}
              />
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  void handleAddFiles(e.target.files);
                  e.target.value = "";
                }}
              />

              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-7 text-[11px] gap-1.5 border-blue-300 bg-white text-blue-700 hover:bg-blue-50 font-semibold cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Upload Photos / PDF ({pages.length}/6)
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => cameraInputRef.current?.click()}
                  className="h-7 text-[11px] gap-1.5 border-slate-300 bg-white text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
                >
                  <Camera className="h-3.5 w-3.5" />
                  Camera
                </Button>
              </div>
              <p className="text-[11px] text-slate-500 mt-1.5">
                Drop up to 6 pages of one patient visit (front/back OPD pad, refraction slip, Rx)
              </p>
            </div>

            {/* Thumbnail Strip */}
            {pages.length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {pages.map((p, idx) => (
                  <div
                    key={p.id}
                    className={cn(
                      "relative shrink-0 rounded-md border p-1 cursor-pointer transition-all",
                      idx === activePageIdx
                        ? "border-blue-600 bg-blue-50/70 ring-1 ring-blue-500/30"
                        : "border-slate-300 bg-white hover:border-slate-400"
                    )}
                    onClick={() => setActivePageIdx(idx)}
                  >
                    <div className="h-12 w-12 rounded overflow-hidden bg-slate-100 flex items-center justify-center">
                      {p.isPdf ? (
                        <span className="text-[10px] font-bold text-slate-700">PDF</span>
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={p.previewUrl}
                          alt={p.name}
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemovePage(idx);
                      }}
                      title="Remove page"
                      className="absolute -top-1.5 -right-1.5 h-4 w-4 rounded-full bg-rose-600 text-white flex items-center justify-center shadow-xs hover:bg-rose-700 cursor-pointer"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Zoom & Rotate Viewer */}
            {activePage ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-2 py-1">
                  <span className="text-[11px] font-semibold text-slate-700 truncate">
                    Page {activePageIdx + 1}: {activePage.name}
                  </span>
                  {!activePage.isPdf && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setZoomPct((z) => Math.max(50, z - 25))}
                        className="p-1 rounded hover:bg-slate-200 text-slate-600 cursor-pointer"
                        title="Zoom out"
                      >
                        <ZoomOut className="h-3.5 w-3.5" />
                      </button>
                      <span className="text-[10px] font-mono font-semibold text-slate-700 w-9 text-center">
                        {zoomPct}%
                      </span>
                      <button
                        type="button"
                        onClick={() => setZoomPct((z) => Math.min(250, z + 25))}
                        className="p-1 rounded hover:bg-slate-200 text-slate-600 cursor-pointer"
                        title="Zoom in"
                      >
                        <ZoomIn className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRotationDeg((r) => (r + 90) % 360)}
                        className="p-1 rounded hover:bg-slate-200 text-slate-600 cursor-pointer"
                        title="Rotate 90 degrees"
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="h-[380px] w-full overflow-auto rounded-lg border border-slate-300 bg-slate-900/95 flex items-center justify-center p-2">
                  {activePage.isPdf ? (
                    <iframe
                      src={activePage.previewUrl}
                      title={activePage.name}
                      className="w-full h-full rounded bg-white"
                    />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={activePage.previewUrl}
                      alt={activePage.name}
                      style={{
                        width: `${zoomPct}%`,
                        transform: `rotate(${rotationDeg}deg)`,
                      }}
                      className="max-w-none transition-transform duration-150 rounded shadow"
                    />
                  )}
                </div>
              </div>
            ) : (
              <div className="h-44 rounded-lg border border-slate-200 bg-slate-50/50 flex flex-col items-center justify-center text-center px-4">
                <FileImage className="h-8 w-8 text-slate-400 mb-1.5" />
                <p className="text-xs font-semibold text-slate-700">
                  No photo uploaded yet
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Upload photos to autofill with AI, or skip directly to the forms on the right for manual entry.
                </p>
              </div>
            )}

            {/* Optional Form Hint Chips + Scan Action */}
            {pages.length > 0 && (
              <div className="space-y-2 pt-1 border-t border-slate-200">
                <div>
                  <FieldLabel className="text-[10.5px] text-slate-600">
                    Optional: Hint which OPD sheets are in these photos (or leave blank to auto-detect)
                  </FieldLabel>
                  <div className="flex flex-wrap gap-1.5">
                    {OPD_WORKUP_REASONS.map((reason) => {
                      const active = scanHintReasons.includes(reason);
                      return (
                        <button
                          key={reason}
                          type="button"
                          onClick={() => toggleHintReason(reason)}
                          className={cn(
                            "px-2 py-0.5 rounded-full text-[10.5px] font-medium border transition-colors cursor-pointer",
                            active
                              ? "bg-blue-50 border-blue-300 text-blue-700 font-semibold"
                              : "bg-white border-slate-300 text-slate-600 hover:bg-slate-50"
                          )}
                        >
                          {OPD_WORKUP_META[reason].shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <Button
                  type="button"
                  disabled={isScanning}
                  onClick={handleAiScan}
                  className="w-full h-9 text-xs gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer shadow-xs"
                >
                  {isScanning ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Scanning Pages with AI...
                    </>
                  ) : (
                    <>
                      <ScanText className="h-4 w-4" />
                      Scan &amp; Autofill Forms with AI
                    </>
                  )}
                </Button>
              </div>
            )}

            {/* AI Verification Alert Box */}
            {(scanSummary || uncertainFields.length > 0) && (
              <div className="rounded-lg border border-amber-200 bg-amber-50/75 p-2.5 space-y-1.5 text-xs">
                <div className="flex items-start gap-2">
                  <Sparkles className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
                  <p className="font-semibold text-slate-900 leading-snug">
                    {scanSummary}
                  </p>
                </div>
                {uncertainFields.length > 0 && (
                  <div className="pl-6 space-y-1">
                    <div className="flex items-center gap-1 text-[11px] font-bold text-amber-800">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Verify these illegible / uncertain fields manually:
                    </div>
                    <ul className="list-disc pl-4 text-[11px] text-amber-900 space-y-0.5">
                      {uncertainFields.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </FormSection>
        </div>

        {/* RIGHT COLUMN: Patient, Backdated Visit, All 8 OPD Forms, & Optional Rx */}
        <div className="xl:col-span-7 space-y-3">
          {/* 1. Patient & Backdated Visit Card */}
          <FormSection
            title="Patient & Backdated Visit Details"
            subtitle="Match an existing patient to avoid duplicates or register a new historical patient"
            action={
              <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-300/80">
                <button
                  type="button"
                  onClick={() => {
                    setPatientMode("new");
                    setMatchedPatient(null);
                  }}
                  className={cn(
                    "inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer",
                    patientMode === "new"
                      ? "bg-white text-blue-700 shadow-2xs border border-blue-200"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  <UserPlus className="h-3 w-3" />
                  New Patient
                </button>
                <button
                  type="button"
                  onClick={() => setPatientMode("existing")}
                  className={cn(
                    "inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer",
                    patientMode === "existing"
                      ? "bg-white text-blue-700 shadow-2xs border border-blue-200"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  <UserCheck className="h-3 w-3" />
                  Existing Patient
                </button>
              </div>
            }
          >
            {/* Existing Patient Lookup */}
            <div className="relative">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    value={patientSearchQuery}
                    onChange={(e) => setPatientSearchQuery(e.target.value)}
                    placeholder="Search existing patient by Name, Phone, or MRD to link visit..."
                    className="h-8 w-full rounded-md border border-slate-300/90 bg-white pl-8 pr-3 text-xs text-slate-800 shadow-2xs focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15"
                  />
                </div>
                {searchingPatients && (
                  <Loader2 className="h-4 w-4 animate-spin text-blue-600 shrink-0" />
                )}
              </div>

              {(patientSearchQuery.trim().length >= 2 ? patientSuggestions : []).length > 0 && (
                <div className="mt-1.5 rounded-lg border border-slate-300 bg-white shadow-md divide-y divide-slate-100 max-h-48 overflow-y-auto">
                  {(patientSearchQuery.trim().length >= 2 ? patientSuggestions : []).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelectMatchedPatient(p)}
                      className="w-full px-3 py-2 text-left hover:bg-blue-50/70 flex items-center justify-between gap-2 text-xs cursor-pointer"
                    >
                      <div>
                        <span className="font-semibold text-slate-900">
                          {p.fullName}
                        </span>{" "}
                        <span className="text-slate-500">
                          ({p.uhid})
                        </span>
                      </div>
                      <span className="text-[11px] font-mono text-slate-600">
                        {p.phone}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {matchedPatient && (
                <div className="mt-2 rounded-md border border-blue-200 bg-blue-50/60 px-3 py-1.5 flex items-center justify-between text-xs">
                  <span className="text-blue-900 font-medium">
                    Linked to existing patient:{" "}
                    <strong>{matchedPatient.fullName}</strong> ({matchedPatient.uhid})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPatientMode("new");
                      setMatchedPatient(null);
                    }}
                    className="text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    Switch to New
                  </button>
                </div>
              )}
            </div>

            {/* Patient Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 pt-1">
              <div className="lg:col-span-4">
                <FieldLabel>Patient Full Name *</FieldLabel>
                <CompactInput
                  value={fullName}
                  onChange={setFullName}
                  placeholder="Full name on paper file"
                  disabled={patientMode === "existing" && Boolean(matchedPatient)}
                />
              </div>
              <div className="lg:col-span-4">
                <div className="flex items-center justify-between mb-1">
                  <FieldLabel className="mb-0">Mobile Phone *</FieldLabel>
                  <label className="inline-flex items-center gap-1 text-[10.5px] text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={phoneUnavailable}
                      disabled={patientMode === "existing" && Boolean(matchedPatient)}
                      onChange={(e) => setPhoneUnavailable(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    No phone on file
                  </label>
                </div>
                <CompactInput
                  value={phoneUnavailable ? "" : phone}
                  onChange={setPhone}
                  placeholder={phoneUnavailable ? "Not recorded on old pad" : "10-digit mobile"}
                  disabled={
                    phoneUnavailable ||
                    (patientMode === "existing" && Boolean(matchedPatient))
                  }
                />
              </div>
              <div className="lg:col-span-2">
                <FieldLabel>Gender *</FieldLabel>
                <CompactSelect
                  value={gender}
                  onChange={(v) => setGender((v || "male") as "male" | "female" | "other")}
                  options={GENDER_OPTIONS}
                  placeholder="Select"
                  disabled={patientMode === "existing" && Boolean(matchedPatient)}
                />
              </div>
              <div className="lg:col-span-2">
                <FieldLabel>Age (Yrs)</FieldLabel>
                <CompactInput
                  type="number"
                  value={age}
                  onChange={setAge}
                  placeholder="e.g. 34"
                  disabled={patientMode === "existing" && Boolean(matchedPatient)}
                />
              </div>

              <div className="lg:col-span-3">
                <FieldLabel>Date of Birth</FieldLabel>
                <CompactInput
                  type="date"
                  value={dateOfBirth}
                  onChange={setDateOfBirth}
                  disabled={patientMode === "existing" && Boolean(matchedPatient)}
                />
              </div>
              <div className="lg:col-span-3">
                <FieldLabel>City / Place</FieldLabel>
                <CompactInput
                  value={city}
                  onChange={setCity}
                  placeholder="City / Sector"
                  disabled={patientMode === "existing" && Boolean(matchedPatient)}
                />
              </div>
              <div className="lg:col-span-3">
                <FieldLabel>Address</FieldLabel>
                <CompactInput
                  value={address}
                  onChange={setAddress}
                  placeholder="Address on file"
                  disabled={patientMode === "existing" && Boolean(matchedPatient)}
                />
              </div>
              <div className="lg:col-span-3">
                <FieldLabel>Referred By</FieldLabel>
                <CompactInput
                  value={referredBy}
                  onChange={setReferredBy}
                  placeholder="Dr. / Self / Walk-in"
                />
              </div>
            </div>

            {/* Backdated Visit Metadata */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 pt-2 border-t border-slate-200">
              <div className="lg:col-span-3">
                <FieldLabel>Visit Date (Backdated) *</FieldLabel>
                <CompactInput
                  type="date"
                  value={visitDate}
                  onChange={setVisitDate}
                />
              </div>
              <div className="lg:col-span-2">
                <FieldLabel>Time (24h)</FieldLabel>
                <CompactInput
                  type="text"
                  value={timeSlot}
                  onChange={setTimeSlot}
                  placeholder="10:00"
                />
              </div>
              <div className="lg:col-span-3">
                <FieldLabel>Branch *</FieldLabel>
                <select
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  className="h-8 w-full rounded-md border border-slate-300/90 bg-white px-2.5 text-xs text-slate-800 shadow-2xs focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15"
                >
                  <option value="">- Select Branch -</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="lg:col-span-4">
                <FieldLabel>Consultant Doctor *</FieldLabel>
                <select
                  value={doctorId}
                  onChange={(e) => setDoctorId(e.target.value)}
                  className="h-8 w-full rounded-md border border-slate-300/90 bg-white px-2.5 text-xs text-slate-800 shadow-2xs focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15"
                >
                  <option value="">- Select Doctor -</option>
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-6">
                <FieldLabel>Chief Complaint Summary</FieldLabel>
                <CompactInput
                  value={chiefComplaintSummary}
                  onChange={setChiefComplaintSummary}
                  placeholder="Optional summary shown on visit history"
                />
              </div>
              <div className="lg:col-span-6">
                <FieldLabel>Diagnosis Summary</FieldLabel>
                <CompactInput
                  value={diagnosisSummary}
                  onChange={setDiagnosisSummary}
                  placeholder="Final diagnosis on physical file"
                />
              </div>
            </div>
          </FormSection>

          {/* 2. All OPD Workup Tabs Switcher + Active Form */}
          <OpdReasonSelector
            selectedReason={selectedReason}
            addedPages={addedPages}
            onSelectReason={setSelectedReason}
            onAddPage={handleAddWorkupPage}
            onRemovePage={handleRemoveWorkupPage}
            savedReasons={[]}
            dirtyReasons={dirtyReasons}
            appointmentTypeName="Historical Visit"
          />

          <OpdAiHighlightProvider
            highlightedFields={activeHighlights}
            clearFieldHighlight={clearFieldHighlight}
          >
            {selectedReason === "ORTHOPTICS_BV" && (
              <OrthopticsBvForm
                data={workupsByReason.ORTHOPTICS_BV as OrthopticsBvData}
                onChange={updateCurrentWorkup}
              />
            )}
            {selectedReason === "MYOPIA_CASE_SHEET" && (
              <MyopiaCaseSheetForm
                data={workupsByReason.MYOPIA_CASE_SHEET as MyopiaCaseSheetData}
                onChange={updateCurrentWorkup}
              />
            )}
            {selectedReason === "RGP_LENS" && (
              <RgpLensForm
                data={workupsByReason.RGP_LENS as RgpLensData}
                onChange={updateCurrentWorkup}
              />
            )}
            {selectedReason === "SCLERAL_LENS" && (
              <ScleralLensForm
                data={workupsByReason.SCLERAL_LENS as ScleralLensData}
                onChange={updateCurrentWorkup}
              />
            )}
            {selectedReason === "SOFT_CONTACT_LENS" && (
              <SoftContactLensForm
                data={workupsByReason.SOFT_CONTACT_LENS as SoftContactLensData}
                onChange={updateCurrentWorkup}
              />
            )}
            {selectedReason === "GENERAL_OPD" && (
              <GeneralOpdForm
                data={workupsByReason.GENERAL_OPD as GeneralOpdData}
                onChange={updateCurrentWorkup}
                patientName={fullName || undefined}
                patientAge={age || undefined}
                patientGender={gender}
                patientPlace={city || address || undefined}
                consultationDate={visitDate}
                onOpenElaboratedHistorySheet={() => handleAddWorkupPage("CASE_SHEET")}
              />
            )}
            {selectedReason === "REFRACTION" && (
              <RefractionForm
                data={workupsByReason.REFRACTION as RefractionData}
                onChange={updateCurrentWorkup}
              />
            )}
            {selectedReason === "CASE_SHEET" && (
              <CaseSheetForm
                data={workupsByReason.CASE_SHEET as CaseSheetData}
                onChange={updateCurrentWorkup}
              />
            )}
          </OpdAiHighlightProvider>

          {/* 3. Optional Historical Prescription */}
          <FormSection
            title="Historical Prescription (Optional)"
            subtitle="Add medicines written on the backdated pad, if any"
            action={
              <div className="flex items-center gap-2">
                {rxExpanded && (
                  <AddRowButton
                    label="Add Medicine"
                    onClick={() =>
                      setRxItems((prev) => [
                        ...prev,
                        {
                          id: `rx-${prev.length + 1}-${Date.now()}`,
                          brandName: "",
                          dosage: "1 drop / 1 tab",
                          frequency: "1-0-1",
                          durationDays: "5",
                          instructions: "",
                        },
                      ])
                    }
                  />
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setRxExpanded((v) => !v)}
                  className="h-7 text-[11px] gap-1 border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Pill className="h-3 w-3 text-blue-600" />
                  {rxExpanded ? "Hide Rx" : "Add Prescription"}
                </Button>
              </div>
            }
          >
            {rxExpanded ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  <div>
                    <FieldLabel>Rx Diagnosis</FieldLabel>
                    <CompactInput
                      value={rxDiagnosis}
                      onChange={setRxDiagnosis}
                      placeholder="Diagnosis on Rx pad"
                    />
                  </div>
                  <div>
                    <FieldLabel>Clinical Advice</FieldLabel>
                    <CompactInput
                      value={rxAdvice}
                      onChange={setRxAdvice}
                      placeholder="e.g., Lubricating drops 4 times daily"
                    />
                  </div>
                </div>

                {rxItems.length > 0 && (
                  <div className="space-y-2">
                    {rxItems.map((item, idx) => (
                      <div
                        key={item.id}
                        className="grid grid-cols-1 md:grid-cols-[2fr_1fr_1fr_0.7fr_1.5fr_auto] gap-2 items-end"
                      >
                        <div>
                          <FieldLabel>Medicine / Eye Drop</FieldLabel>
                          <CompactInput
                            value={item.brandName}
                            onChange={(v) =>
                              setRxItems((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, brandName: v } : r
                                )
                              )
                            }
                            placeholder="e.g. Refresh Tears"
                          />
                        </div>
                        <div>
                          <FieldLabel>Dosage</FieldLabel>
                          <CompactInput
                            value={item.dosage}
                            onChange={(v) =>
                              setRxItems((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, dosage: v } : r
                                )
                              )
                            }
                          />
                        </div>
                        <div>
                          <FieldLabel>Frequency</FieldLabel>
                          <CompactInput
                            value={item.frequency}
                            onChange={(v) =>
                              setRxItems((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, frequency: v } : r
                                )
                              )
                            }
                          />
                        </div>
                        <div>
                          <FieldLabel>Days</FieldLabel>
                          <CompactInput
                            type="number"
                            value={item.durationDays}
                            onChange={(v) =>
                              setRxItems((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, durationDays: v } : r
                                )
                              )
                            }
                          />
                        </div>
                        <div>
                          <FieldLabel>Instructions</FieldLabel>
                          <CompactInput
                            value={item.instructions}
                            onChange={(v) =>
                              setRxItems((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, instructions: v } : r
                                )
                              )
                            }
                            placeholder="After food / Both eyes"
                          />
                        </div>
                        <div className="pb-0.5">
                          <RemoveRowButton
                            onClick={() =>
                              setRxItems((prev) => prev.filter((_, i) => i !== idx))
                            }
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div>
                  <FieldLabel>Follow-up / Digitization Notes</FieldLabel>
                  <CompactTextarea
                    value={rxFollowUpInstructions}
                    onChange={setRxFollowUpInstructions}
                    placeholder="Optional follow-up notes..."
                    rows={2}
                  />
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Click <strong>Add Prescription</strong> if this historical visit also has medicines or drops to record.
              </p>
            )}
          </FormSection>

          {/* Bottom Save Footer */}
          <div className="rounded-xl border border-slate-300/85 bg-white px-4 py-3 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <Badge className="bg-slate-100 text-slate-700 border border-slate-200 text-[11px]">
                {addedPages.length} form(s) ready
              </Badge>
              <span>
                Photos are cleared from memory right after saving.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleResetAll(false)}
                className="h-8 text-xs border-slate-300 text-slate-700 cursor-pointer"
              >
                Reset
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isSaving || loadingRefs}
                onClick={handleSaveHistoricalRecord}
                className="h-8 text-xs gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer shadow-xs"
              >
                {isSaving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5" />
                )}
                Verify &amp; Save Historical Record
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
