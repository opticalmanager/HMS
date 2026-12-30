"use client";

import * as React from "react";
import type { ReportId, ReportResult } from "@/lib/reports-catalog";

export interface ReportQuery {
  report: ReportId;
  from: string;
  to: string;
  branchId: string;
  doctorId: string;
  mode: string;
  search: string;
}

interface ReportState {
  report: ReportResult | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
}

interface Answer {
  url: string;
  report: ReportResult | null;
  error: string | null;
}

/** Loads one report from the server. An answer to an earlier choice is never shown. */
export function useReport(query: ReportQuery | null): ReportState {
  const url = query ? `/api/crm/reports?${new URLSearchParams({ ...query })}` : null;
  const [answer, setAnswer] = React.useState<Answer | null>(null);
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    fetch(url, { signal: controller.signal })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || "The report could not be loaded.");
        }
        setAnswer({ url, report: data.report, error: null });
      })
      .catch((error: Error) => {
        if (controller.signal.aborted) return;
        const message = error instanceof TypeError ? "No connection to the server." : error.message;
        setAnswer({ url, report: null, error: message });
      });
    return () => controller.abort();
  }, [url, attempt]);

  const current = answer?.url === url ? answer : null;
  return {
    report: current?.report ?? null,
    error: current?.error ?? null,
    loading: Boolean(url) && !current,
    reload: () => {
      setAnswer(null);
      setAttempt((n) => n + 1);
    },
  };
}
