"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BellRing,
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
import { toast } from "sonner";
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
import type { PrintableWorkupForm } from "@/components/print/PrintoutEngine";
import { ConsentStatusChip } from "@/components/forms/ConsentStatusChip";
import { type PatientWorkupRecord } from "@/components/patients/PatientDocumentModal";
import {
  OPD_WORKUP_META,
  OPD_WORKUP_REASONS,
  type AnyOpdWorkupData,
  type CaseSheetData,
  type GeneralOpdData,
  type OpdWorkupReason,
  type RefractionData,
} from "@/lib/validations/opd-workup";
import { buildClinicalFindingsForWorkup } from "@/lib/opd-workup-format";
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

  const fetchedFullPatientIdsRef = React.useRef<Set<string>>(new Set());

  // Always hydrate full patient profile (address, permanentAddress, referringDoctorName, allergies, etc.)
  React.useEffect(() => {
    const apt = selectedAppointment;
    const patId = apt?.patientId;
    if (!patId) return;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(patId);
    if (!isUuid || fetchedFullPatientIdsRef.current.has(patId)) return;

    let active = true;
    fetchedFullPatientIdsRef.current.add(patId);
    fetch(`/api/crm/patients/${encodeURIComponent(patId)}`)
      .then((res) => res.json())
      .then((data) => {
        if (!active || !data?.success || !data.patient) return;
        const fullPatient = data.patient as Patient;
        setDbPatients((prev) => {
          const exists = prev.some((p) => p.id === fullPatient.id);
          return exists
            ? prev.map((p) => (p.id === fullPatient.id ? fullPatient : p))
            : [fullPatient, ...prev];
        });
      })
      .catch(() => {
        fetchedFullPatientIdsRef.current.delete(patId);
      });

    return () => {
      active = false;
    };
  }, [selectedAppointment?.patientId]);

  const [callingToCabin, setCallingToCabin] = React.useState(false);

  const handleCallToCabin = React.useCallback(async () => {
    if (!selectedAppointment || callingToCabin) return;
    setCallingToCabin(true);
    try {
      const res = await fetch(
        `/api/crm/appointments/${encodeURIComponent(selectedAppointment.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: "in_consultation",
            callToCabin: true,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        toast.error(data.error || "Could not notify reception to call patient to cabin");
        return;
      }
      toast.success(
        `Reception notified to send ${selectedAppointment.patientName || "patient"} to Doctor Cabin.`
      );
      setDbAppointments((prev) =>
        prev.map((a) =>
          a.id === selectedAppointment.id ? { ...a, status: "in_consultation" } : a
        )
      );
      invalidateSwrCache("opd:appts:");
      invalidateSwrCache("appts:list:");
      invalidateSwrCache("dashboard:appts:");
      window.dispatchEvent(new Event("hms-appointments-updated"));
      void loadOpdAppointments();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to notify reception");
    } finally {
      setCallingToCabin(false);
    }
  }, [selectedAppointment, callingToCabin, loadOpdAppointments]);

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
          {(selectedAppointment.status === "arrived" ||
            selectedAppointment.status === "in_consultation") && (
            <Button
              type="button"
              size="xs"
              disabled={callingToCabin}
              onClick={() => void handleCallToCabin()}
              className={
                selectedAppointment.status === "in_consultation"
                  ? "h-7 px-2 text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100 gap-1 cursor-pointer mr-0.5"
                  : "h-7 px-2.5 text-[11px] font-semibold bg-blue-600 text-white hover:bg-blue-700 gap-1 cursor-pointer shadow-2xs mr-0.5"
              }
              title="Notify Reception to send patient to Doctor Cabin"
            >
              <BellRing className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {callingToCabin
                  ? "Calling..."
                  : selectedAppointment.status === "in_consultation"
                  ? "Recall to Cabin"
                  : "Call to Cabin"}
              </span>
            </Button>
          )}
          <ConsentStatusChip
            patientId={selectedAppointment.patientId}
            patientName={selectedAppointment.patientName || "Patient"}
            patientPhone={selectedAppointment.patientPhone}
            appointmentId={selectedAppointment.id}
            branchId={selectedAppointment.branchId}
            appointmentTypeCode={
              selectedAppointment.appointmentTypeName || selectedAppointment.department
            }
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

          const apptConsults = dbConsultations.filter(
            (c) => c.appointmentId === selectedAppointment.id
          );
          const targetReason: OpdWorkupReason | undefined =
            printWorkupReason || activeWorkupReason;
          const activeConsult =
            (targetReason
              ? apptConsults.find((c) => c.workupReason === targetReason)
              : undefined) ||
            apptConsults[0] ||
            dbConsultations[0];

          const hasLiveSnapshot =
            liveWorkupsSnapshot?.appointmentId === selectedAppointment.id;

          const ORDERED_PRINT_REASONS: OpdWorkupReason[] = [
            "GENERAL_OPD",
            "CASE_SHEET",
            "REFRACTION",
            ...OPD_WORKUP_REASONS.filter(
              (r) => r !== "GENERAL_OPD" && r !== "CASE_SHEET" && r !== "REFRACTION"
            ),
          ];

          const workupForms: PrintableWorkupForm[] = [];
          const allFormAllergies: string[] = [];
          let liveHistorySheet: CaseSheetData | undefined;
          let liveGeneralOpd: GeneralOpdData | undefined;

          for (const reason of ORDERED_PRINT_REASONS) {
            const consultForReason = apptConsults.find(
              (c) => c.workupReason === reason
            );
            const liveJson = hasLiveSnapshot
              ? (liveWorkupsSnapshot?.workups[reason] as unknown as Record<string, unknown>)
              : undefined;
            const rawJson = (liveJson ||
              consultForReason?.workupDataJson ||
              {}) as Record<string, unknown>;

            if (reason === "CASE_SHEET") {
              liveHistorySheet = rawJson as unknown as CaseSheetData;
            } else if (reason === "GENERAL_OPD") {
              liveGeneralOpd = rawJson as unknown as GeneralOpdData;
            }

            const { isFilled, findings } = buildClinicalFindingsForWorkup(rawJson);

            const formTherapies = Array.isArray(rawJson.therapies)
              ? (rawJson.therapies as Array<{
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

            const formComplaints: string[] = [];
            if (reason === "GENERAL_OPD") {
              const g = rawJson as unknown as GeneralOpdData;
              if (g?.chiefComplaint?.trim()) {
                formComplaints.push(
                  [
                    g.chiefComplaint.trim(),
                    g.durationValue?.trim()
                      ? `(${g.durationValue.trim()} ${g.durationUnit || "days"})`
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" ")
                );
              }
            } else if (reason === "CASE_SHEET") {
              const cs = rawJson as unknown as CaseSheetData;
              if (cs?.allergies?.trim() && !/no known/i.test(cs.allergies)) {
                allFormAllergies.push(cs.allergies.trim());
              }
              for (const c of cs?.chiefComplaints || []) {
                if (c.complaint?.trim()) {
                  formComplaints.push(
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
            } else if (typeof rawJson.chiefComplaints === "string" && rawJson.chiefComplaints.trim()) {
              formComplaints.push(rawJson.chiefComplaints.trim());
            }
            if (formComplaints.length === 0 && consultForReason?.chiefComplaints?.length) {
              formComplaints.push(...consultForReason.chiefComplaints.filter(Boolean));
            }

            const formDiagFromConsult = (consultForReason?.diagnoses || [])
              .map((d) => (d.icdCode ? `[${d.icdCode}] ${d.description}` : d.description))
              .filter(Boolean)
              .join(", ");
            const formDiag =
              (reason === "GENERAL_OPD"
                ? (rawJson as unknown as GeneralOpdData)?.diagnosisSummary?.trim()
                : reason === "REFRACTION"
                ? (rawJson as unknown as RefractionData)?.refractionDiagnosis?.trim()
                : "") || formDiagFromConsult;

            const formAdvice: string[] = [];
            if (reason === "GENERAL_OPD") {
              const g = rawJson as unknown as GeneralOpdData;
              if (g?.advice?.trim()) formAdvice.push(g.advice.trim());
            } else if (typeof rawJson.adviceToPatient === "string" && rawJson.adviceToPatient.trim()) {
              formAdvice.push(rawJson.adviceToPatient.trim());
            } else if (typeof rawJson.advice === "string" && rawJson.advice.trim()) {
              formAdvice.push(rawJson.advice.trim());
            }
            if (formAdvice.length === 0 && consultForReason?.advice?.trim()) {
              formAdvice.push(consultForReason.advice.trim());
            }

            const formInvestigations =
              reason === "GENERAL_OPD"
                ? ((rawJson as unknown as GeneralOpdData)?.investigations || [])
                    .filter((row) => row.checked && row.name?.trim())
                    .map((row) => row.name.trim())
                : (consultForReason?.labInvestigations || []).filter(Boolean);

            const formFollowUp =
              (reason === "GENERAL_OPD"
                ? (rawJson as unknown as GeneralOpdData)?.followUpDate?.trim()
                : "") ||
              consultForReason?.followUpDate ||
              "";

            const formSummary =
              (reason === "CASE_SHEET"
                ? (rawJson as unknown as CaseSheetData)?.historyPresentIllness?.trim()
                : "") ||
              (typeof rawJson.clinicalSummary === "string"
                ? rawJson.clinicalSummary.trim()
                : "") ||
              (reason === "GENERAL_OPD"
                ? (rawJson as unknown as GeneralOpdData)?.ocularExamination?.trim()
                : "") ||
              consultForReason?.historyOfPresentIllness?.trim() ||
              consultForReason?.physicalExamination?.trim() ||
              "";

            const hasAnyConsultRecord = Boolean(
              isFilled ||
                findings.length > 0 ||
                formSummary ||
                formTherapies.length > 0 ||
                formComplaints.length > 0 ||
                formDiag ||
                formAdvice.length > 0 ||
                formInvestigations.length > 0
            );

            if (hasAnyConsultRecord) {
              workupForms.push({
                reason,
                title: OPD_WORKUP_META[reason]?.label || reason,
                shortLabel: OPD_WORKUP_META[reason]?.shortLabel || reason,
                summary: formSummary || undefined,
                findings,
                complaints: formComplaints,
                diagnosis: formDiag || undefined,
                advice: formAdvice,
                investigations: formInvestigations,
                therapies: formTherapies,
                followUp: formFollowUp || undefined,
              });
            }
          }

          const resolvedReason =
            targetReason || activeConsult?.workupReason || "GENERAL_OPD";
          const clinicalFindings = workupForms.flatMap((wf) => wf.findings);
          const therapies = workupForms.flatMap((wf) => wf.therapies || []);

          const vitalConsult =
            apptConsults.find(
              (c) =>
                c.systolicBp ||
                c.diastolicBp ||
                c.pulseRate ||
                c.temperature ||
                c.respiratoryRate ||
                c.spo2 ||
                c.weightKg ||
                c.heightCm
            ) || activeConsult;

          const bpFromLive =
            liveHistorySheet?.bpSystolic || liveHistorySheet?.bpDiastolic
              ? `${liveHistorySheet.bpSystolic || "—"}/${liveHistorySheet.bpDiastolic || "—"}`
              : undefined;
          const bp =
            vitalConsult?.systolicBp && vitalConsult?.diastolicBp
              ? `${vitalConsult.systolicBp}/${vitalConsult.diastolicBp}`
              : vitalConsult?.systolicBp
              ? `${vitalConsult.systolicBp}`
              : bpFromLive;
          const weightVal = vitalConsult?.weightKg
            ? `${vitalConsult.weightKg} kg`
            : liveHistorySheet?.weightKgs
            ? `${liveHistorySheet.weightKgs} kg`
            : undefined;
          const heightVal = vitalConsult?.heightCm
            ? `${vitalConsult.heightCm} cm`
            : liveHistorySheet?.heightCms
            ? `${liveHistorySheet.heightCms} cm`
            : undefined;
          const hasAnyVital = Boolean(
            bp ||
              vitalConsult?.pulseRate ||
              vitalConsult?.temperature ||
              vitalConsult?.respiratoryRate ||
              vitalConsult?.spo2 ||
              weightVal ||
              heightVal
          );

          const formComplaintsAll = Array.from(
            new Set(workupForms.flatMap((wf) => wf.complaints || []).filter(Boolean))
          );
          const complaints =
            formComplaintsAll.length > 0
              ? formComplaintsAll
              : selectedAppointment.chiefComplaints
              ? [selectedAppointment.chiefComplaints]
              : [];

          const formDiagnosesAll = Array.from(
            new Set(workupForms.map((wf) => wf.diagnosis?.trim()).filter(Boolean))
          );
          const diagnosisStr =
            formDiagnosesAll.length > 0
              ? formDiagnosesAll.join(" | ")
              : patientDiagnoses.map((d) => d.description).join(", ");

          const summaryText =
            workupForms.find((wf) => wf.summary)?.summary ||
            activeConsult?.historyOfPresentIllness?.trim() ||
            activeConsult?.physicalExamination?.trim() ||
            selectedAppointment.notes ||
            "";

          const adviceLines = Array.from(
            new Set(workupForms.flatMap((wf) => wf.advice || []).filter(Boolean))
          );
          const investigationsList = Array.from(
            new Set(workupForms.flatMap((wf) => wf.investigations || []).filter(Boolean))
          );
          const followUpStr =
            workupForms.find((wf) => wf.followUp)?.followUp ||
            liveGeneralOpd?.followUpDate ||
            activeConsult?.followUpDate ||
            "";

          const allergyList = Array.from(
            new Set([
              ...(currentPatient?.allergies || []),
              ...patientAllergies.map((a) => a.allergen).filter(Boolean),
              ...allFormAllergies,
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
                  pulse: vitalConsult?.pulseRate ? `${vitalConsult.pulseRate} bpm` : undefined,
                  temp: vitalConsult?.temperature ? `${vitalConsult.temperature} °F` : undefined,
                  respRate: vitalConsult?.respiratoryRate
                    ? `${vitalConsult.respiratoryRate}/min`
                    : undefined,
                  spo2: vitalConsult?.spo2 ? `${vitalConsult.spo2}%` : undefined,
                  weight: weightVal,
                  height: heightVal,
                }
              : undefined,
            complaints,
            workupSummary: summaryText || undefined,
            clinicalFindings,
            workupForms,
            therapies,
            advice: adviceLines,
            investigations: investigationsList,
            followUp: followUpStr,
            causeLabel:
              OPD_WORKUP_META[resolvedReason]?.label ||
              selectedAppointment.department ||
              undefined,
            diagnosis: diagnosisStr,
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
