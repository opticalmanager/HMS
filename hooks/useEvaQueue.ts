"use client";

import * as React from "react";
import type { DoctorItem, QueueItem } from "@/components/copilot/EvaQueueRail";
import { useActiveBranch } from "@/hooks/useActiveBranch";
import { useKeepFresh } from "@/hooks/useKeepFresh";

/** Today's queue for EVA's page. A doctor starts with their own patients. */
export function useEvaQueue() {
  const { activeBranchId } = useActiveBranch();
  const [doctorId, setDoctorId] = React.useState("");
  const [doctors, setDoctors] = React.useState<DoctorItem[]>([]);
  const [linkedDoctorId, setLinkedDoctorId] = React.useState<string | null>(null);
  const [queue, setQueue] = React.useState<QueueItem[]>([]);
  const [today, setToday] = React.useState("");
  const [loaded, setLoaded] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const seqRef = React.useRef(0);

  const load = React.useCallback(async () => {
    const seq = ++seqRef.current;
    try {
      const query = new URLSearchParams({
        ...(doctorId ? { doctorId } : {}),
        ...(activeBranchId && activeBranchId !== "all" ? { branchId: activeBranchId } : {}),
      });
      const res = await fetch(`/api/crm/copilot/context?${query}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (seq !== seqRef.current) return;
      if (!res.ok || !data?.success) throw new Error(data?.error || "Could not load today's queue.");
      setQueue(data.todayQueue ?? []);
      setDoctors(data.doctors ?? []);
      setLinkedDoctorId(data.linkedDoctorId ?? null);
      setToday(data.todayDateStr ?? "");
      setError(null);
    } catch (err) {
      if (seq === seqRef.current) {
        setError(err instanceof Error ? err.message : "Could not load today's queue.");
      }
    } finally {
      if (seq === seqRef.current) setLoaded(true);
    }
  }, [doctorId, activeBranchId]);

  React.useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);
  useKeepFresh(load, { everyMs: 45_000, events: ["hms-appointments-updated"] });

  return {
    queue,
    doctors,
    /** The clinic's own date, which can differ from the computer's. */
    today,
    loaded,
    error,
    reload: load,
    selectedDoctorId: doctorId || linkedDoctorId || "all",
    selectDoctor: setDoctorId,
    ownDoctor: doctors.find((d) => d.id === linkedDoctorId) ?? null,
  };
}
