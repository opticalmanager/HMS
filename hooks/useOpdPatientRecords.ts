"use client";

import * as React from "react";
import type { PatientWorkupRecord } from "@/components/patients/PatientDocumentModal";
import { readSwrCache, writeSwrCache } from "@/lib/client-swr";
import type { DiagnosisEntry, PrescriptionItem } from "@/types/hms";

export interface OpdPatientRecords {
  /** Medicines and diagnosis of the newest saved prescription. */
  rxItems: PrescriptionItem[];
  rxCount: number;
  diagnoses: DiagnosisEntry[];
  invoices: Array<Record<string, unknown>>;
  consultations: PatientWorkupRecord[];
  reload: () => void;
}

/** Saved prescriptions, bills and OPD forms of the open patient, for counts and printouts. */
export function useOpdPatientRecords(patientId: string | null | undefined): OpdPatientRecords {
  const [rxItems, setRxItems] = React.useState<PrescriptionItem[]>([]);
  const [rxCount, setRxCount] = React.useState(0);
  const [diagnoses, setDiagnoses] = React.useState<DiagnosisEntry[]>([]);
  const [invoices, setInvoices] = React.useState<Array<Record<string, unknown>>>([]);
  const [consultations, setConsultations] = React.useState<PatientWorkupRecord[]>([]);
  const [version, setVersion] = React.useState(0);
  const reload = React.useCallback(() => setVersion((v) => v + 1), []);

  React.useEffect(() => {
    const patId = patientId;
    if (
      !patId ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(patId)
    ) {
      void Promise.resolve().then(() => {
        setRxCount(0);
        setRxItems([]);
        setDiagnoses([]);
        setInvoices([]);
        setConsultations([]);
      });
      return;
    }

    let active = true;
    const rxCacheKey = `opd:rx:${patId}`;
    const invCacheKey = `opd:inv:${patId}`;

    const applyRxList = (list: Array<Record<string, unknown>>) => {
      setRxCount(list.length);
      const latest = list[0];
      if (latest && Array.isArray(latest.itemsJson)) {
        setRxItems(
          latest.itemsJson.map((i: Record<string, unknown>, idx: number) => ({
            id: `db-rx-${idx}`,
            medicineName: String(i.brandName || "Medicine"),
            dosage: String(i.dosage || ""),
            frequency: String(i.frequency || ""),
            durationDays: Number(i.durationDays) || 0,
            instructions: String(i.instructions || ""),
          }))
        );
        setDiagnoses(
          latest.diagnosis
            ? [{ icdCode: "OPD", description: String(latest.diagnosis), type: "provisional" }]
            : []
        );
      } else {
        setRxItems([]);
        setDiagnoses([]);
      }
    };

    void Promise.resolve().then(() => {
      if (!active) return;
      const cachedRx = readSwrCache<Array<Record<string, unknown>>>(rxCacheKey);
      if (cachedRx) {
        applyRxList(cachedRx);
      } else {
        setRxCount(0);
        setRxItems([]);
        setDiagnoses([]);
      }
      const cachedInv = readSwrCache<Array<Record<string, unknown>>>(invCacheKey);
      setInvoices(cachedInv ?? []);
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
          setInvoices(data.invoices);
        }
      })
      .catch(() => {});

    fetch(`/api/crm/opd/consultations?patientId=${encodeURIComponent(patId)}&limit=10`)
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        const rows = Array.isArray(data.history)
          ? data.history
          : Array.isArray(data.consultations)
            ? data.consultations
            : [];
        if (data.success) {
          setConsultations(rows);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [patientId, version]);

  return React.useMemo(
    () => ({ rxItems, rxCount, diagnoses, invoices, consultations, reload }),
    [rxItems, rxCount, diagnoses, invoices, consultations, reload]
  );
}
