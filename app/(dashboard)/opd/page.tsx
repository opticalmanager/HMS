"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Info,
  AlertTriangle,
  FileText,
  MoreVertical,
  Upload,
  Printer,
  Sparkles,
  Calendar,
  UserCheck,
  User,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

// Sub-components & Modals
import { OpdPatientQueueDrawer } from "@/components/opd/OpdPatientQueueDrawer";
import { OpdConsultationWorkspace } from "@/components/opd/OpdConsultationWorkspace";
import { OpdBillingModal, type EvaBillingPrefillSeed } from "@/components/opd/OpdBillingModal";
import { OpdPrescriptionModal, type EvaRxPrefillSeed } from "@/components/opd/OpdPrescriptionModal";
import { PatientAllergyModal } from "@/components/opd/PatientAllergyModal";
import { ComprehensivePatientReportModal } from "@/components/opd/ComprehensivePatientReportModal";
import { UploadAttachmentModal } from "@/components/opd/UploadAttachmentModal";
import { PrescriptionPrintModal } from "@/components/clinical/PrescriptionPrintModal";
import { UniversalPrintModal } from "@/components/print/UniversalPrintModal";
import { ConsentStatusChip } from "@/components/forms/ConsentStatusChip";
import {
  formatWorkupKey,
  formatWorkupValue,
  type PatientWorkupRecord,
} from "@/components/patients/PatientDocumentModal";
import {
  OPD_WORKUP_META,
  type AnyOpdWorkupData,
  type CaseSheetData,
  type GeneralOpdData,
  type OpdWorkupReason,
  type RefractionData,
} from "@/lib/validations/opd-workup";
import { WORKUP_INTERNAL_KEYS } from "@/lib/opd-workup-format";
import type { PrintTemplateType } from "@/db/schema/print-settings";

import { useClinicalStore } from "@/services/clinical-store";
import { useActiveBranch } from "@/hooks/useActiveBranch";
import { useEvaPageBridge } from "@/components/copilot/EvaAssistantProvider";
import { evaStoreActions } from "@/lib/eva/eva-store";
import { readSwrCache, fetchWithSwr, writeSwrCache, invalidateSwrCache } from "@/lib/client-swr";
import { getLocalDateStr, mapDbAppointmentToUi, mergeAppointments } from "@/utils/appointment-time";
import type { Appointment, Patient, VitalRecord, DiagnosisEntry, PrescriptionItem } from "@/types/hms";

export default function OpdPage() {
  const store = useClinicalStore();
  const { activeBranchId } = useActiveBranch();
  const [dbAppointments, setDbAppointments] = React.useState<Appointment[]>([]);
  const [dbPatients, setDbPatients] = React.useState<Patient[]>([]);

  const [selectedDate, setSelectedDate] = React.useState<string>(() => getLocalDateStr());

  const opdApptsSeqRef = React.useRef(0);

  const fetchOpdAppointmentRows = React.useCallback(
    async (branchQs: string, dateStr: string): Promise<Appointment[] | null> => {
      const dateQs = dateStr ? `&date=${encodeURIComponent(dateStr)}` : "";
      const [dayRes, recentRes] = await Promise.all([
        fetch(`/api/crm/appointments?limit=200${dateQs}${branchQs}`, { cache: "no-store" }),
        fetch(`/api/crm/appointments?limit=200&sort=recent${branchQs}`, { cache: "no-store" }),
      ]);
      const [dayData, recentData] = await Promise.all([
        dayRes.json().catch(() => ({})),
        recentRes.json().catch(() => ({})),
      ]);
      const dayOk = dayData?.success && Array.isArray(dayData.appointments);
      const recentOk = recentData?.success && Array.isArray(recentData.appointments);
      if (!dayOk && !recentOk) return null;

      const byId = new Map<string, Appointment>();
      if (recentOk) {
        for (const raw of recentData.appointments as Array<Record<string, unknown>>) {
          const mapped = mapDbAppointmentToUi(raw);
          byId.set(mapped.id, mapped);
        }
      }
      // Prefer exact-date query rows so today's arrived/checked-in patients are never pushed out by limit=200
      if (dayOk) {
        for (const raw of dayData.appointments as Array<Record<string, unknown>>) {
          const mapped = mapDbAppointmentToUi(raw);
          byId.set(mapped.id, mapped);
        }
      }
      return Array.from(byId.values());
    },
    []
  );

  const loadOpdAppointments = React.useCallback(async () => {
    const seq = ++opdApptsSeqRef.current;
    try {
      invalidateSwrCache("opd:appts:");
      invalidateSwrCache("appts:list:");
      const branchKey = activeBranchId || "all";
      const branchQs = activeBranchId ? `&branchId=${encodeURIComponent(activeBranchId)}` : "";
      const mapped = await fetchOpdAppointmentRows(branchQs, selectedDate);
      if (seq !== opdApptsSeqRef.current) return;
      if (mapped) {
        setDbAppointments(mapped);
        writeSwrCache(`opd:appts:${branchKey}:${selectedDate}`, mapped);
      }
    } catch (err) {
      console.error("Failed to load OPD DB appointments:", err);
    }
  }, [activeBranchId, selectedDate, fetchOpdAppointmentRows]);

  React.useEffect(() => {
    let active = true;
    const seq = ++opdApptsSeqRef.current;
    const branchKey = activeBranchId || "all";
    const branchQs = activeBranchId ? `&branchId=${encodeURIComponent(activeBranchId)}` : "";
    const apptKey = `opd:appts:${branchKey}:${selectedDate}`;
    const patKey = "opd:patients:compact";

    void Promise.resolve().then(() => {
      if (!active || seq !== opdApptsSeqRef.current) return;
      const cAppts = readSwrCache<Appointment[]>(apptKey);
      if (cAppts) setDbAppointments(cAppts);
      const cPats = readSwrCache<Patient[]>(patKey);
      if (cPats) setDbPatients(cPats);
    });

    void fetchWithSwr<Appointment[]>(
      apptKey,
      () => fetchOpdAppointmentRows(branchQs, selectedDate)
    ).then((rows) => {
      if (active && seq === opdApptsSeqRef.current && rows) {
        setDbAppointments(rows);
      }
    });

    void fetchWithSwr<Patient[]>(patKey, async () => {
      const res = await fetch("/api/crm/patients?limit=200&compact=true");
      const data = await res.json().catch(() => ({}));
      return data.success && Array.isArray(data.patients) ? data.patients : null;
    }).then((pats) => {
      if (active && pats) setDbPatients(pats);
    });

    const handleUpdated = () => {
      void loadOpdAppointments();
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void loadOpdAppointments();
      }
    };
    window.addEventListener("hms-appointments-updated", handleUpdated);
    window.addEventListener("focus", handleUpdated);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      active = false;
      window.removeEventListener("hms-appointments-updated", handleUpdated);
      window.removeEventListener("focus", handleUpdated);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [activeBranchId, selectedDate, loadOpdAppointments, fetchOpdAppointmentRows]);

  const mergedAppointments = dbAppointments;

  const arrivedTodayCount = React.useMemo(
    () =>
      mergedAppointments.filter(
        (a) =>
          a.appointmentDate === selectedDate &&
          (a.status === "arrived" || a.status === "in_consultation")
      ).length,
    [mergedAppointments, selectedDate]
  );

  const defaultAppointment = React.useMemo(() => {
    const activeToday = mergedAppointments.filter(
      (a) =>
        a.appointmentDate === selectedDate &&
        (a.status === "arrived" || a.status === "in_consultation")
    );
    return (
      activeToday.find((a) => a.status === "in_consultation") ||
      activeToday[0] ||
      null
    );
  }, [mergedAppointments, selectedDate]);

  const [manualSelectedAppointment, setManualSelectedAppointment] =
    React.useState<Appointment | null>(null);
  const [deepLinkTarget, setDeepLinkTarget] = React.useState<{
    patientId?: string;
    appointmentId?: string;
  } | null>(null);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const patientId = params.get("patientId") || undefined;
    const appointmentId = params.get("appointmentId") || undefined;
    if (patientId || appointmentId) {
      void Promise.resolve().then(() => {
        setDeepLinkTarget({ patientId, appointmentId });
      });
    }
  }, []);

  const deepLinkFetchRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!deepLinkTarget) return;
    let cancelled = false;

    const applyMatch = (match: Appointment) => {
      if (cancelled) return;
      setManualSelectedAppointment(match);
      if (match.appointmentDate) {
        setSelectedDate(match.appointmentDate);
      }
      setDeepLinkTarget(null);
    };

    const match =
      (deepLinkTarget.appointmentId
        ? mergedAppointments.find((a) => a.id === deepLinkTarget.appointmentId)
        : undefined) ||
      (deepLinkTarget.patientId
        ? mergedAppointments.find((a) => a.patientId === deepLinkTarget.patientId)
        : undefined);

    if (match) {
      void Promise.resolve().then(() => applyMatch(match));
      return () => {
        cancelled = true;
      };
    }

    // Deep-linked appointment may be older than the latest 200 rows: fetch it directly once
    const targetId = deepLinkTarget.appointmentId;
    if (targetId && deepLinkFetchRef.current !== targetId) {
      deepLinkFetchRef.current = targetId;
      void (async () => {
        try {
          const res = await fetch(`/api/crm/appointments/${encodeURIComponent(targetId)}`);
          const data = await res.json().catch(() => ({}));
          if (data.success && data.appointment) {
            applyMatch(mapDbAppointmentToUi(data.appointment));
          }
        } catch {
          // Ignore fetch failures; queue selection remains available
        }
      })();
    }

    return () => {
      cancelled = true;
    };
  }, [deepLinkTarget, mergedAppointments]);

  const selectedAppointment = React.useMemo(() => {
    if (manualSelectedAppointment) {
      const liveMatch = mergedAppointments.find((a) => a.id === manualSelectedAppointment.id);
      return liveMatch || manualSelectedAppointment;
    }
    return defaultAppointment;
  }, [manualSelectedAppointment, mergedAppointments, defaultAppointment]);

  const [drawerCollapsed, setDrawerCollapsed] = React.useState(false);

  // On tablet/mobile (<lg) the queue renders as an overlay slide-over; keep it closed by default
  React.useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches) {
      const timer = window.setTimeout(() => setDrawerCollapsed(true), 0);
      return () => window.clearTimeout(timer);
    }
  }, []);

  // Smart auto-minimize: when a patient is selected, automatically collapse the left queue drawer
  const handleSelectPatientFromQueue = React.useCallback((apt: Appointment) => {
    setManualSelectedAppointment(apt);
    setDrawerCollapsed(true);
  }, []);

  // Modals state (declared above useEvaPageBridge so openModal telemetry stays live)
  const [billingModalOpen, setBillingModalOpen] = React.useState(false);
  const [rxModalOpen, setRxModalOpen] = React.useState(false);
  const [evaRxSeed, setEvaRxSeed] = React.useState<EvaRxPrefillSeed | null>(null);
  const [evaBillingSeed, setEvaBillingSeed] = React.useState<EvaBillingPrefillSeed | null>(null);
  const [rxSeedContext, setRxSeedContext] = React.useState<{
    chiefComplaint?: string;
    diagnosis?: string;
  }>({});
  const [patientRxItems, setPatientRxItems] = React.useState<PrescriptionItem[]>([]);
  const [patientRxCount, setPatientRxCount] = React.useState(0);
  const [patientDiagnoses, setPatientDiagnoses] = React.useState<DiagnosisEntry[]>([]);
  const [dbInvoices, setDbInvoices] = React.useState<Array<Record<string, unknown>>>([]);
  const [dbConsultations, setDbConsultations] = React.useState<PatientWorkupRecord[]>([]);
  const [allergyModalOpen, setAllergyModalOpen] = React.useState(false);
  const [reportModalOpen, setReportModalOpen] = React.useState(false);
  const [uploadModalOpen, setUploadModalOpen] = React.useState(false);
  const [printRxModalOpen, setPrintRxModalOpen] = React.useState(false);
  const [printUniversalModalOpen, setPrintUniversalModalOpen] = React.useState(false);

  const openModalTelemetry: "rx" | "billing" | "print" | null = rxModalOpen
    ? "rx"
    : billingModalOpen
    ? "billing"
    : printUniversalModalOpen || printRxModalOpen
    ? "print"
    : null;

  // Register live OPD page context & reversible UI actions for Eva AI
  useEvaPageBridge("opd-page", {
    pageLabel: "OPD Console",
    activeAppointmentId: selectedAppointment?.id ?? null,
    activePatientId: selectedAppointment?.patientId ?? null,
    activePatientName: selectedAppointment?.patientName ?? null,
    activeBranchId: activeBranchId ?? null,
    openModal: openModalTelemetry,
    onSelectPatient: async ({ appointmentId, patientId, query, patientName }) => {
      let match: Appointment | undefined;
      if (appointmentId) {
        match = mergedAppointments.find((a) => a.id === appointmentId);
      }
      if (!match && patientId) {
        match = mergedAppointments.find((a) => a.patientId === patientId);
      }
      const qRaw = (query || patientName || "").trim();
      const q = qRaw.toLowerCase();
      if (!match && q) {
        match =
          mergedAppointments.find(
            (a) =>
              String(a.tokenNumber || "").toLowerCase() === q ||
              (a.patientPhone || "").replace(/\D/g, "").endsWith(q.replace(/\D/g, "") || "___") ||
              (a.patientUhid || "").toLowerCase() === q
          ) ||
          mergedAppointments.find((a) =>
            (a.patientName || "").toLowerCase().includes(q)
          );
      }
      if (match) {
        handleSelectPatientFromQueue(match);
        if (match.appointmentDate) setSelectedDate(match.appointmentDate);
        return true;
      }

      // Server-backed fallback when patient/appointment is outside the loaded 200 rows
      try {
        if (appointmentId) {
          const res = await fetch(`/api/crm/appointments/${encodeURIComponent(appointmentId)}`);
          const data = await res.json().catch(() => ({}));
          if (data?.success && data.appointment) {
            const mapped = mapDbAppointmentToUi(data.appointment);
            setDbAppointments((prev) =>
              prev.some((a) => a.id === mapped.id) ? prev : [mapped, ...prev]
            );
            handleSelectPatientFromQueue(mapped);
            if (mapped.appointmentDate) setSelectedDate(mapped.appointmentDate);
            return true;
          }
        }

        let resolvedPatientId = patientId;
        if (!resolvedPatientId && qRaw) {
          const patRes = await fetch(
            `/api/crm/patients?query=${encodeURIComponent(qRaw)}&limit=5&compact=true`
          );
          const patData = await patRes.json().catch(() => ({}));
          if (patData?.success && Array.isArray(patData.patients) && patData.patients.length > 0) {
            const matches = patData.patients as Patient[];
            const qDigits = qRaw.replace(/\D/g, "");
            const exactMatch = matches.find(
              (p) =>
                (p.uhid || "").toLowerCase() === q ||
                (qDigits.length >= 7 && (p.phone || "").replace(/\D/g, "").endsWith(qDigits))
            );
            if (!exactMatch && matches.length >= 2) {
              const top = matches.slice(0, 4);
              evaStoreActions.setPendingClarification({
                question: `Found ${matches.length} patients matching "${qRaw}". Which patient should I open?`,
                missingFields: ["patientId"],
                quickReplies: top.map((p) => ({
                  label: p.uhid ? `${p.fullName} (${p.uhid})` : p.fullName,
                  value: p.uhid ? `Select patient ${p.uhid}` : `Select patient ${p.fullName}`,
                })),
                pendingIntentTool: "select_opd_patient",
                pendingIntentArgsJson: JSON.stringify({ query: qRaw }),
              });
              evaStoreActions.setVoiceStatus("needs_input");
              return false;
            }
            const first = exactMatch || matches[0];
            resolvedPatientId = first.id;
            setDbPatients((prev) =>
              prev.some((p) => p.id === first.id) ? prev : [first, ...prev]
            );
          }
        }

        if (resolvedPatientId) {
          const apptRes = await fetch(
            `/api/crm/appointments?patientId=${encodeURIComponent(resolvedPatientId)}&limit=5&sort=recent`
          );
          const apptData = await apptRes.json().catch(() => ({}));
          if (
            apptData?.success &&
            Array.isArray(apptData.appointments) &&
            apptData.appointments.length > 0
          ) {
            const mapped = mapDbAppointmentToUi(apptData.appointments[0]);
            setDbAppointments((prev) =>
              prev.some((a) => a.id === mapped.id) ? prev : [mapped, ...prev]
            );
            handleSelectPatientFromQueue(mapped);
            if (mapped.appointmentDate) setSelectedDate(mapped.appointmentDate);
            return true;
          }
        }
      } catch {
        // Fall through to false if server lookup fails
      }
      return false;
    },
    onOpenModal: (modal) => {
      if (!selectedAppointment) return false;
      if (modal === "rx") {
        setRxModalOpen(true);
        return true;
      }
      if (modal === "billing") {
        setBillingModalOpen(true);
        return true;
      }
      if (modal === "print") {
        setPrintOpdTemplate("opd_treatment");
        setPrintWorkupReason(activeWorkupReason);
        setPrintUniversalModalOpen(true);
        return true;
      }
      return false;
    },
    onPrefillRx: (payload) => {
      if (!selectedAppointment) return false;
      setEvaRxSeed({
        nonce: crypto.randomUUID(),
        chiefComplaint: payload.chiefComplaint,
        diagnosis: payload.diagnosis,
        symptoms: payload.symptoms,
        clinicalAdvice: payload.clinicalAdvice,
        followUpDays: payload.followUpDays,
        followUpInstructions: payload.followUpInstructions,
        remarks: payload.remarks,
        medicines: payload.medicines,
        therapies: payload.therapies,
      });
      setRxModalOpen(true);
      return true;
    },
    onPrefillBilling: (payload) => {
      if (!selectedAppointment) return false;
      setEvaBillingSeed({
        nonce: crypto.randomUUID(),
        items: payload.items,
        discountPercent: payload.discountPercent,
        paymentMode: payload.paymentMode,
      });
      setBillingModalOpen(true);
      return true;
    },
  });

  const router = useRouter();
  const [printOpdTemplate, setPrintOpdTemplate] =
    React.useState<PrintTemplateType>("opd_treatment");
  const [printWorkupReason, setPrintWorkupReason] =
    React.useState<OpdWorkupReason | null>(null);
  const [activeWorkupReason, setActiveWorkupReason] =
    React.useState<OpdWorkupReason>("GENERAL_OPD");
  const [liveWorkupsSnapshot, setLiveWorkupsSnapshot] = React.useState<{
    appointmentId: string;
    workups: Record<OpdWorkupReason, AnyOpdWorkupData>;
  } | null>(null);
  const handleActiveWorkupReasonChange = React.useCallback(
    (reason: OpdWorkupReason) => setActiveWorkupReason(reason),
    [setActiveWorkupReason]
  );
  const handleWorkupsSnapshotChange = React.useCallback(
    (appointmentId: string, workups: Record<OpdWorkupReason, AnyOpdWorkupData>) => {
      setLiveWorkupsSnapshot({ appointmentId, workups });
    },
    [setLiveWorkupsSnapshot]
  );
  const [moreMenuOpen, setMoreMenuOpen] = React.useState(false);
  const [infoPopoverOpen, setInfoPopoverOpen] = React.useState(false);

  const currentPatient = React.useMemo<Patient | null>(() => {
    if (!selectedAppointment) return null;
    const found = dbPatients.find((p) => p.id === selectedAppointment.patientId);
    if (found) return found;
    const nowIso = new Date().toISOString();
    return {
      id: selectedAppointment.patientId,
      organizationId: selectedAppointment.organizationId || "",
      branchId: selectedAppointment.branchId || "",
      uhid: selectedAppointment.patientUhid || "",
      fullName: selectedAppointment.patientName || "Patient",
      phone: selectedAppointment.patientPhone || "",
      gender: "other",
      age: 0,
      allergies: [],
      createdAt: selectedAppointment.createdAt || nowIso,
      updatedAt: selectedAppointment.updatedAt || nowIso,
    };
  }, [dbPatients, selectedAppointment]);

  // Ensure selected patient details are fetched even if outside the latest 200 compact rows
  React.useEffect(() => {
    const apt = selectedAppointment;
    if (!apt?.patientId) return;
    if (dbPatients.some((p) => p.id === apt.patientId)) return;
    const queryTerm = apt.patientUhid || apt.patientPhone || apt.patientName;
    if (!queryTerm) return;

    let active = true;
    fetch(`/api/crm/patients?query=${encodeURIComponent(queryTerm)}&limit=10&compact=true`)
      .then((res) => res.json())
      .then((data) => {
        if (!active || !data?.success || !Array.isArray(data.patients)) return;
        const match = data.patients.find((p: Patient) => p.id === apt.patientId);
        if (match) {
          setDbPatients((prev) =>
            prev.some((p) => p.id === match.id) ? prev : [match, ...prev]
          );
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [selectedAppointment, dbPatients]);

  const patientAllergies = React.useMemo(() => {
    if (!selectedAppointment) return [];
    return store.patientAllergies.filter(
      (a) => a.patientId === selectedAppointment.patientId
    );
  }, [store.patientAllergies, selectedAppointment]);

  const fallbackVitals: VitalRecord = {
    patientId: selectedAppointment?.patientId || "",
    recordedAt: new Date().toISOString(),
  };

  // Load live DB prescription count/items & bill count for active selected patient (with SWR + clean switch)
  React.useEffect(() => {
    const patId = selectedAppointment?.patientId;
    if (
      !patId ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(patId)
    ) {
      void Promise.resolve().then(() => {
        setPrintWorkupReason(null);
        setActiveWorkupReason("GENERAL_OPD");
        setPatientRxCount(0);
        setPatientRxItems([]);
        setPatientDiagnoses([]);
        setDbInvoices([]);
        setDbConsultations([]);
      });
      return;
    }

    let active = true;
    const rxCacheKey = `opd:rx:${patId}`;
    const invCacheKey = `opd:inv:${patId}`;

    const applyRxList = (list: Array<Record<string, unknown>>) => {
      setPatientRxCount(list.length);
      const latest = list[0];
      if (latest && Array.isArray(latest.itemsJson)) {
        setPatientRxItems(
          latest.itemsJson.map((i: Record<string, unknown>, idx: number) => ({
            id: `db-rx-${idx}`,
            medicineName: String(i.brandName || "Medicine"),
            dosage: String(i.dosage || ""),
            frequency: String(i.frequency || ""),
            timing: "after_food" as const,
            durationDays: Number(i.durationDays) || 5,
            instructions: String(i.instructions || ""),
            quantity: Number(i.durationDays) || 5,
          }))
        );
        setPatientDiagnoses(
          latest.diagnosis
            ? [{ icdCode: "OPD", description: String(latest.diagnosis), type: "provisional" }]
            : []
        );
      } else {
        setPatientRxItems([]);
        setPatientDiagnoses([]);
      }
    };

    void Promise.resolve().then(() => {
      if (!active) return;
      setPrintWorkupReason(null);
      setActiveWorkupReason("GENERAL_OPD");
      const cachedRx = readSwrCache<Array<Record<string, unknown>>>(rxCacheKey);
      if (cachedRx) {
        applyRxList(cachedRx);
      } else {
        setPatientRxCount(0);
        setPatientRxItems([]);
        setPatientDiagnoses([]);
      }
      const cachedInv = readSwrCache<Array<Record<string, unknown>>>(invCacheKey);
      setDbInvoices(cachedInv ?? []);
    });

    fetch(`/api/crm/prescriptions?patientId=${encodeURIComponent(patId)}&limit=10`)
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (data.success && Array.isArray(data.prescriptions)) {
          writeSwrCache(rxCacheKey, data.prescriptions);
          applyRxList(data.prescriptions);
        }
      })
      .catch(() => {});

    fetch(`/api/crm/invoices?patientId=${encodeURIComponent(patId)}&limit=10`)
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (data.success && Array.isArray(data.invoices)) {
          writeSwrCache(invCacheKey, data.invoices);
          setDbInvoices(data.invoices);
        }
      })
      .catch(() => {});

    fetch(`/api/crm/opd/consultations?patientId=${encodeURIComponent(patId)}&limit=5`)
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (data.success && Array.isArray(data.consultations)) {
          setDbConsultations(data.consultations);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [selectedAppointment?.patientId]);

  const patientBillCount = dbInvoices.length;

  const cleanName = (selectedAppointment?.patientName || "Patient")
    .replace(/^(MR\.|MS\.|MRS\.|MASTER)\s+/i, "")
    .trim();
  const initial = cleanName.charAt(0).toUpperCase() || "P";

  const demographicsLabel = [
    currentPatient?.gender ? currentPatient.gender.toUpperCase() : null,
    currentPatient?.age ? `${currentPatient.age}Y` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="flex flex-col h-full max-h-full gap-2 overflow-hidden min-w-0">
      {/* Clean Single-Row Clinical Patient Header */}
      <header className="min-h-10 bg-white border border-slate-300/85 rounded-xl shadow-xs ring-1 ring-slate-900/[0.03] px-2.5 py-1 flex flex-nowrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setDrawerCollapsed((v) => !v)}
            className="h-7 px-1.5 rounded-md border border-slate-300/90 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 text-slate-700 hover:text-blue-700 font-semibold text-[11px] flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
            title={drawerCollapsed ? "Show patient queue" : "Minimize patient queue"}
            aria-label={drawerCollapsed ? "Show patient queue" : "Minimize patient queue"}
          >
            <Users className="h-3.5 w-3.5 text-blue-600" />
            <span className="hidden lg:inline">Queue</span>
            <span className="px-1 py-0.2 rounded bg-blue-100 text-blue-800 text-[10px] font-mono font-bold">
              {arrivedTodayCount}
            </span>
          </button>

          <div className="h-4 w-px bg-slate-200 shrink-0" />

          {selectedAppointment ? (
            <>
              <div className="h-6 w-6 rounded-full bg-blue-600 text-white font-bold flex items-center justify-center text-[11px] shrink-0">
                {initial}
              </div>

              <span className="font-bold text-blue-700 font-mono text-xs shrink-0">
                #{selectedAppointment.tokenNumber}
              </span>

              <div className="font-bold text-slate-900 text-xs tracking-tight uppercase truncate min-w-0 max-w-[120px] sm:max-w-[180px] lg:max-w-[240px]">
                {selectedAppointment.patientName}
              </div>

              {demographicsLabel && (
                <Badge
                  variant="outline"
                  className="text-[10px] font-semibold bg-slate-50 text-slate-700 border-slate-200 shrink-0 hidden sm:inline-flex"
                >
                  {demographicsLabel}
                </Badge>
              )}

              {selectedAppointment.patientUhid && (
                <span className="text-[11px] font-mono text-slate-500 hidden lg:inline shrink-0">
                  {selectedAppointment.patientUhid}
                </span>
              )}

              <div className="hidden xl:flex items-center gap-2 text-[11px] text-slate-500 pl-2 border-l border-slate-200 shrink-0">
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3 w-3 text-slate-400" />
                  {selectedAppointment.appointmentDate} · {selectedAppointment.timeSlot}
                </span>
                {selectedAppointment.doctorName && (
                  <span className="inline-flex items-center gap-1 text-slate-700 font-medium">
                    <UserCheck className="h-3 w-3 text-slate-400" />
                    {selectedAppointment.doctorName}
                  </span>
                )}
              </div>

              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setInfoPopoverOpen((v) => !v)}
                  className="h-7 w-7 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                  title="Patient details"
                  aria-label="Patient details"
                >
                  <Info className="h-3.5 w-3.5" />
                </button>

                {infoPopoverOpen && (
                  <div
                    className="absolute left-0 mt-1 w-64 bg-white rounded-lg shadow-xl border border-slate-200 p-3 z-50 text-[11px] text-slate-700 space-y-1.5"
                    onClick={() => setInfoPopoverOpen(false)}
                  >
                    <div className="font-bold text-slate-900 border-b pb-1">
                      {selectedAppointment.patientName}
                    </div>
                    <div>
                      <span className="text-slate-400">MRD:</span>{" "}
                      {selectedAppointment.patientUhid || "N/A"}
                    </div>
                    <div>
                      <span className="text-slate-400">Phone:</span>{" "}
                      {selectedAppointment.patientPhone || currentPatient?.phone || "N/A"}
                    </div>
                    <div>
                      <span className="text-slate-400">Department:</span>{" "}
                      {selectedAppointment.department || "Ophthalmology"}
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="text-xs font-medium text-slate-500">
              OPD Consultation Desk — {selectedDate} (Arrived Queue)
            </div>
          )}
        </div>

        {/* Right: Focused Clinical Actions (compact icon buttons) */}
        {selectedAppointment ? (
          <div className="flex items-center gap-1 shrink-0">
          <ConsentStatusChip
            patientId={selectedAppointment.patientId}
            patientName={selectedAppointment.patientName || "Patient"}
            patientPhone={selectedAppointment.patientPhone}
            appointmentId={selectedAppointment.id}
            branchId={selectedAppointment.branchId}
          />
          <button
            type="button"
            onClick={() => setAllergyModalOpen(true)}
            className={`relative h-7 w-7 rounded-md border transition-colors cursor-pointer flex items-center justify-center ${
              patientAllergies.length > 0
                ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
            title={`Allergy${patientAllergies.length > 0 ? ` (${patientAllergies.length})` : ""}`}
            aria-label={`Allergy${patientAllergies.length > 0 ? ` (${patientAllergies.length})` : ""}`}
          >
            <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
            {patientAllergies.length > 0 && (
              <span className="absolute -top-1 -right-1 min-w-3.5 h-3.5 px-0.5 rounded-full bg-amber-500 text-white text-[9px] font-bold font-mono flex items-center justify-center leading-none">
                {patientAllergies.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setReportModalOpen(true)}
            className="h-7 w-7 rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer flex items-center justify-center"
            title="Case Report"
            aria-label="Case Report"
          >
            <FileText className="h-3.5 w-3.5 text-slate-500" />
          </button>

          <Link
            href={`/patients/${selectedAppointment.patientId}`}
            className="h-7 w-7 rounded-md border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors cursor-pointer flex items-center justify-center"
            title="Patient Profile"
            aria-label="Patient Profile"
          >
            <User className="h-3.5 w-3.5 text-blue-600" />
          </Link>

          <Link
            href={`/dashboard/copilot?patientId=${selectedAppointment.patientId}&appointmentId=${selectedAppointment.id}&doctorId=${selectedAppointment.doctorId}`}
            className="h-7 w-7 rounded-md border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition-colors cursor-pointer flex items-center justify-center"
            title="AI Copilot"
            aria-label="AI Copilot"
          >
            <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
          </Link>

          <div className="relative">
            <button
              type="button"
              onClick={() => setMoreMenuOpen((v) => !v)}
              className="h-7 w-7 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer flex items-center justify-center"
              title="More clinical & print options"
              aria-label="More clinical and print options"
            >
              <MoreVertical className="h-3.5 w-3.5" />
            </button>

            {moreMenuOpen && (
              <div
                className="absolute right-0 mt-1 w-52 bg-white rounded-lg shadow-xl border border-slate-200 py-1 z-50 text-slate-800 text-xs"
                onClick={() => setMoreMenuOpen(false)}
              >
                <button
                  type="button"
                  onClick={() => {
                    setPrintWorkupReason(activeWorkupReason);
                    setPrintOpdTemplate("opd_treatment");
                    setPrintUniversalModalOpen(true);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5 text-blue-600" />
                  <span>Print Treatment Rx</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPrintWorkupReason(activeWorkupReason);
                    setPrintOpdTemplate("opd_case_paper");
                    setPrintUniversalModalOpen(true);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5 text-slate-600" />
                  <span>Print OPD Case Paper</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPrintOpdTemplate("opd_consent_form");
                    setPrintUniversalModalOpen(true);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5 text-slate-600" />
                  <span>Print Consent Form</span>
                </button>
                <button
                  type="button"
                  onClick={() => setUploadModalOpen(true)}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5 text-blue-600" />
                  <span>Upload Document / Scan</span>
                </button>
              </div>
            )}
          </div>
          </div>
        ) : (
          <Button variant="tonal" size="xs" asChild>
            <Link href="/appointments">
              Check In Patient in Appointments
            </Link>
          </Button>
        )}
      </header>

      {/* Main Workspace: Left Queue Drawer + Right Reason-Driven Workup Form */}
      <div className="flex-1 min-h-0 flex items-stretch gap-2 w-full overflow-hidden">
        <OpdPatientQueueDrawer
          queue={mergedAppointments}
          activeAppointmentId={selectedAppointment?.id}
          onSelectAppointment={handleSelectPatientFromQueue}
          collapsed={drawerCollapsed}
          onToggleCollapse={() => setDrawerCollapsed((v) => !v)}
          selectedDate={selectedDate}
          onDateChange={(d) => setSelectedDate(d)}
        />

        {selectedAppointment ? (
          <OpdConsultationWorkspace
            appointment={selectedAppointment}
            patient={currentPatient}
            onOpenBillingModal={() => {
              const qs = new URLSearchParams({
                patientId: selectedAppointment.patientId,
                appointmentId: selectedAppointment.id,
                ...(selectedAppointment.doctorId
                  ? { doctorId: selectedAppointment.doctorId }
                  : {}),
              });
              router.push(`/billing?${qs.toString()}`);
            }}
            onOpenPrescriptionModal={(ctx) => {
              const qs = new URLSearchParams({
                patientId: selectedAppointment.patientId,
                appointmentId: selectedAppointment.id,
                ...(selectedAppointment.doctorId
                  ? { doctorId: selectedAppointment.doctorId }
                  : {}),
                ...(ctx?.chiefComplaint ? { chiefComplaint: ctx.chiefComplaint } : {}),
                ...(ctx?.diagnosis ? { diagnosis: ctx.diagnosis } : {}),
              });
              router.push(`/opd/prescription?${qs.toString()}`);
            }}
            onOpenPrintModal={(reason) => {
              setPrintWorkupReason(reason ?? null);
              setPrintOpdTemplate("opd_case_paper");
              setPrintUniversalModalOpen(true);
            }}
            onOpenPrintRx={(reason) => {
              setPrintWorkupReason(reason ?? null);
              setPrintOpdTemplate("opd_treatment");
              setPrintUniversalModalOpen(true);
            }}
            onOpenPrintBill={() => {
              setPrintOpdTemplate("opd_billing");
              setPrintUniversalModalOpen(true);
            }}
            onActiveReasonChange={handleActiveWorkupReasonChange}
            onWorkupsSnapshotChange={handleWorkupsSnapshotChange}
            onAppointmentUpdated={() => void loadOpdAppointments()}
            rxCount={patientRxCount}
            billCount={patientBillCount}
          />
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center rounded-xl border border-slate-300/80 bg-white p-8 text-center gap-2">
            <Users className="h-8 w-8 text-slate-300" />
            <div className="text-sm font-bold text-slate-800">
              No arrived patients in queue for {selectedDate}
            </div>
            <p className="text-xs text-slate-500 max-w-md">
              Patients appear here automatically once their appointment for today is marked as{" "}
              <span className="font-semibold text-amber-700">Arrived</span>. You can also inspect{" "}
              <span className="font-semibold text-slate-700">Day All</span> /{" "}
              <span className="font-semibold text-slate-700">All</span> in the queue drawer.
            </p>
            <Link
              href="/appointments"
              className="mt-2 px-3.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
            >
              Open Appointments Queue
            </Link>
          </div>
        )}
      </div>

      {/* Modals */}
      {selectedAppointment && (
        <>
          <OpdBillingModal
            open={billingModalOpen}
            onOpenChange={setBillingModalOpen}
            appointment={selectedAppointment}
            aiSeed={evaBillingSeed}
            onAiSeedConsumed={() => setEvaBillingSeed(null)}
          />

      <OpdPrescriptionModal
        open={rxModalOpen}
        onOpenChange={setRxModalOpen}
        appointment={selectedAppointment}
        patient={currentPatient}
        initialChiefComplaint={rxSeedContext.chiefComplaint}
        initialDiagnosis={rxSeedContext.diagnosis}
        aiSeed={evaRxSeed}
        onAiSeedConsumed={() => setEvaRxSeed(null)}
        onSavedPrescription={(items, diag) => {
          setPatientRxItems(items);
          setPatientRxCount((c) => c + 1);
          if (diag) {
            setPatientDiagnoses([{ icdCode: "OPD", description: diag, type: "provisional" }]);
          }
        }}
        onOpenPrintRx={(items, diag) => {
          setPatientRxItems(items);
          if (diag) {
            setPatientDiagnoses([{ icdCode: "OPD", description: diag, type: "provisional" }]);
          }
          setRxModalOpen(false);
          setPrintRxModalOpen(true);
        }}
      />

      <PatientAllergyModal
        open={allergyModalOpen}
        onOpenChange={setAllergyModalOpen}
        patientId={selectedAppointment.patientId}
        patientName={selectedAppointment.patientName || "Patient"}
      />

      <ComprehensivePatientReportModal
        open={reportModalOpen}
        onOpenChange={setReportModalOpen}
        patient={currentPatient}
        appointment={selectedAppointment}
        vitals={fallbackVitals}
        diagnoses={patientDiagnoses}
        prescriptions={patientRxItems}
        allergies={patientAllergies}
      />

      <UploadAttachmentModal
        open={uploadModalOpen}
        onOpenChange={setUploadModalOpen}
        appointmentId={selectedAppointment.id}
        patientId={selectedAppointment.patientId}
        patientName={selectedAppointment.patientName || "Patient"}
      />

      <PrescriptionPrintModal
        open={printRxModalOpen}
        onOpenChange={setPrintRxModalOpen}
        patient={selectedAppointment}
        diagnoses={patientDiagnoses}
        prescriptions={patientRxItems}
        vitals={fallbackVitals}
        clinicalNotes={selectedAppointment.notes || ""}
        settings={store.settings}
      />

      <UniversalPrintModal
        open={printUniversalModalOpen}
        onOpenChange={setPrintUniversalModalOpen}
        templateType={printOpdTemplate}
        title={`OPD Document - ${selectedAppointment.patientName}`}
        data={(() => {
          const latestDbInv = dbInvoices[0] as
            | {
                invoiceNumber?: string;
                itemsJson?: Array<Record<string, unknown>>;
                amountPaid?: string | number;
                balanceDue?: string | number;
                paymentStatus?: string;
                status?: string;
              }
            | undefined;
          const dbBillingItems = Array.isArray(latestDbInv?.itemsJson)
            ? latestDbInv.itemsJson.map((item, idx) => {
                const qty = Number(item.quantity ?? item.qty ?? 1);
                const rate = Number(item.unitPrice ?? item.rate ?? 0);
                const discount = Number(item.discount ?? 0);
                const tax = Number(item.tax ?? 0);
                return {
                  srNo: idx + 1,
                  description: String(item.description || item.tariffName || item.name || "Service"),
                  hsn: "",
                  qty,
                  rate,
                  discount,
                  tax,
                  amount: Number(item.totalPrice ?? item.amount ?? qty * rate - discount + tax),
                };
              })
            : undefined;

          const targetReason: OpdWorkupReason | undefined =
            printWorkupReason || activeWorkupReason;
          const activeConsult =
            (targetReason
              ? dbConsultations.find(
                  (c) =>
                    c.appointmentId === selectedAppointment.id &&
                    c.workupReason === targetReason
                )
              : undefined) ||
            dbConsultations.find((c) => c.appointmentId === selectedAppointment.id) ||
            dbConsultations[0];
          const liveWorkupData =
            liveWorkupsSnapshot?.appointmentId === selectedAppointment.id && targetReason
              ? (liveWorkupsSnapshot.workups[targetReason] as unknown as Record<string, unknown>)
              : undefined;
          const workupJson = (liveWorkupData ||
            activeConsult?.workupDataJson ||
            {}) as Record<string, unknown>;
          const resolvedReason =
            targetReason || activeConsult?.workupReason || "GENERAL_OPD";
          const excludedKeys = new Set([
            ...WORKUP_INTERNAL_KEYS,
            "clinicalSummary",
            "therapies",
          ]);
          const clinicalFindings = Object.entries(workupJson)
            .filter(
              ([k, v]) =>
                !excludedKeys.has(k) &&
                v !== null &&
                v !== undefined &&
                String(v).trim() !== ""
            )
            .map(([k, v]) => ({
              label: formatWorkupKey(k),
              value: formatWorkupValue(v),
            }))
            .filter((f) => f.value && f.value !== "—");

          const therapies = Array.isArray(workupJson.therapies)
            ? (workupJson.therapies as Array<{
                therapyName?: string;
                frequency?: string;
                duration?: string;
                instructions?: string;
              }>)
                .filter((t) => Boolean(t?.therapyName?.trim()))
                .map((t) => ({
                  therapyName: String(t.therapyName),
                  frequency: t.frequency || undefined,
                  duration: t.duration || undefined,
                  instructions: t.instructions || undefined,
                }))
            : [];

          const liveHistorySheet =
            resolvedReason === "CASE_SHEET"
              ? (workupJson as unknown as CaseSheetData)
              : undefined;
          const liveGeneralOpd =
            resolvedReason === "GENERAL_OPD"
              ? (workupJson as unknown as GeneralOpdData)
              : undefined;
          const liveRefraction =
            resolvedReason === "REFRACTION"
              ? (workupJson as unknown as RefractionData)
              : undefined;

          const bpFromLive =
            liveHistorySheet?.bpSystolic || liveHistorySheet?.bpDiastolic
              ? `${liveHistorySheet.bpSystolic || "—"}/${liveHistorySheet.bpDiastolic || "—"}`
              : undefined;
          const bp =
            activeConsult?.systolicBp && activeConsult?.diastolicBp
              ? `${activeConsult.systolicBp}/${activeConsult.diastolicBp}`
              : activeConsult?.systolicBp
              ? `${activeConsult.systolicBp}`
              : bpFromLive;
          const weightVal = activeConsult?.weightKg
            ? `${activeConsult.weightKg} kg`
            : liveHistorySheet?.weightKgs
            ? `${liveHistorySheet.weightKgs} kg`
            : undefined;
          const heightVal = activeConsult?.heightCm
            ? `${activeConsult.heightCm} cm`
            : liveHistorySheet?.heightCms
            ? `${liveHistorySheet.heightCms} cm`
            : undefined;
          const hasAnyVital = Boolean(
            bp ||
              activeConsult?.pulseRate ||
              activeConsult?.temperature ||
              activeConsult?.respiratoryRate ||
              activeConsult?.spo2 ||
              weightVal ||
              heightVal
          );

          const diagFromConsult = (activeConsult?.diagnoses || [])
            .map((d) => (d.icdCode ? `[${d.icdCode}] ${d.description}` : d.description))
            .filter(Boolean)
            .join(", ");
          const liveDiag =
            liveGeneralOpd?.diagnosisSummary?.trim() ||
            liveRefraction?.refractionDiagnosis?.trim() ||
            "";

          const summaryText =
            activeConsult?.historyOfPresentIllness?.trim() ||
            liveHistorySheet?.historyPresentIllness?.trim() ||
            (typeof workupJson.clinicalSummary === "string"
              ? workupJson.clinicalSummary.trim()
              : "") ||
            activeConsult?.physicalExamination?.trim() ||
            liveGeneralOpd?.ocularExamination?.trim() ||
            selectedAppointment.notes ||
            "";

          const liveComplaints: string[] = [];
          if (liveGeneralOpd?.chiefComplaint?.trim()) {
            liveComplaints.push(
              [
                liveGeneralOpd.chiefComplaint.trim(),
                liveGeneralOpd.durationValue?.trim()
                  ? `(${liveGeneralOpd.durationValue.trim()} ${liveGeneralOpd.durationUnit || "days"})`
                  : "",
              ]
                .filter(Boolean)
                .join(" ")
            );
          } else if (liveHistorySheet?.chiefComplaints?.length) {
            for (const c of liveHistorySheet.chiefComplaints) {
              if (c.complaint?.trim()) {
                liveComplaints.push(
                  [
                    c.complaint.trim(),
                    c.eye ? `(${c.eye})` : "",
                    c.durationValue ? `${c.durationValue} ${c.durationUnit || "Days"}` : "",
                  ]
                    .filter(Boolean)
                    .join(" ")
                );
              }
            }
          }

          const complaints =
            liveComplaints.length > 0
              ? liveComplaints
              : activeConsult?.chiefComplaints && activeConsult.chiefComplaints.length > 0
              ? activeConsult.chiefComplaints
              : selectedAppointment.chiefComplaints
              ? [selectedAppointment.chiefComplaints]
              : [];

          const adviceLines: string[] = [];
          if (liveGeneralOpd?.advice?.trim()) {
            adviceLines.push(liveGeneralOpd.advice.trim());
          } else if (activeConsult?.advice?.trim()) {
            adviceLines.push(activeConsult.advice.trim());
          }

          const liveInvestigations = (liveGeneralOpd?.investigations || [])
            .filter((row) => row.checked && row.name?.trim())
            .map((row) => row.name.trim());
          const investigationsList =
            liveInvestigations.length > 0
              ? liveInvestigations
              : (activeConsult?.labInvestigations || []).filter(Boolean);

          const allergyList = Array.from(
            new Set([
              ...(currentPatient?.allergies || []),
              ...patientAllergies.map((a) => a.allergen).filter(Boolean),
              ...(liveHistorySheet?.allergies?.trim() &&
              !/no known/i.test(liveHistorySheet.allergies)
                ? [liveHistorySheet.allergies.trim()]
                : []),
            ])
          );

          const clinicBranding = readSwrCache<{ clinicName?: string }>(
            "clinic:branding",
            60 * 60 * 1000
          );

          return {
            patientName: currentPatient?.fullName || selectedAppointment.patientName,
            clinicName: clinicBranding?.clinicName || undefined,
            uhid: currentPatient?.uhid || selectedAppointment.patientUhid || selectedAppointment.patientId,
            age: currentPatient?.age && currentPatient.age > 0 ? currentPatient.age : "",
            gender: currentPatient?.gender && currentPatient.gender !== "other" ? currentPatient.gender : "",
            phone: currentPatient?.phone || selectedAppointment.patientPhone || "",
            address: currentPatient?.address || "",
            bloodGroup: currentPatient?.bloodGroup || undefined,
            allergies: allergyList,
            doctorName: activeConsult?.doctorName || selectedAppointment.doctorName,
            date: activeConsult?.consultationDate
              ? new Date(activeConsult.consultationDate).toLocaleDateString("en-IN")
              : selectedAppointment.appointmentDate,
            time: selectedAppointment.timeSlot,
            tokenNo: selectedAppointment.tokenNumber
              ? `TKN-${selectedAppointment.tokenNumber}`
              : undefined,
            vitals: hasAnyVital
              ? {
                  bp,
                  pulse: activeConsult?.pulseRate ? `${activeConsult.pulseRate} bpm` : undefined,
                  temp: activeConsult?.temperature ? `${activeConsult.temperature} °F` : undefined,
                  respRate: activeConsult?.respiratoryRate
                    ? `${activeConsult.respiratoryRate}/min`
                    : undefined,
                  spo2: activeConsult?.spo2 ? `${activeConsult.spo2}%` : undefined,
                  weight: weightVal,
                  height: heightVal,
                }
              : undefined,
            complaints,
            workupSummary: summaryText || undefined,
            clinicalFindings,
            therapies,
            advice: adviceLines,
            investigations: investigationsList,
            followUp:
              liveGeneralOpd?.followUpDate || activeConsult?.followUpDate || "",
            causeLabel:
              OPD_WORKUP_META[resolvedReason]?.label ||
              selectedAppointment.department ||
              undefined,
            diagnosis:
              diagFromConsult ||
              liveDiag ||
              patientDiagnoses.map((d) => d.description).join(", "),
            medicines: patientRxItems.map((m) => ({
              name: m.medicineName,
              dosage: m.dosage || "",
              frequency: m.frequency || "",
              duration: m.durationDays && m.durationDays > 0 ? `${m.durationDays} Days` : "",
              instructions: m.instructions || "",
            })),
            billNo: latestDbInv?.invoiceNumber,
            invoiceNo: latestDbInv?.invoiceNumber,
            paidAmount: latestDbInv?.amountPaid !== undefined ? Number(latestDbInv.amountPaid) : undefined,
            balanceDue: latestDbInv?.balanceDue !== undefined ? Number(latestDbInv.balanceDue) : undefined,
            paymentStatus: latestDbInv?.paymentStatus || latestDbInv?.status,
            billingItems: dbBillingItems,
          };
        })()}
        availableTemplates={[
          { id: "opd_treatment", label: "OPD Treatment (Rx)" },
          { id: "opd_case_paper", label: "OPD Case Paper" },
          { id: "opd_billing", label: "OPD Bill (A4)" },
          { id: "thermal_print", label: "80mm Thermal Bill" },
          { id: "opd_consent_form", label: "Consent Form" },
          { id: "lab_order", label: "Lab / Order" },
        ]}
          />
        </>
      )}
    </div>
  );
}
