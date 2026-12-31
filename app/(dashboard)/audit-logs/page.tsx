"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, Download, Loader2, Search } from "lucide-react";
import { AuditEntryList } from "@/components/audit/AuditEntryList";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useActiveBranch } from "@/hooks/useActiveBranch";
import { useStaffAccess } from "@/hooks/useStaffAccess";
import { AUDIT_MODULES, auditActionLabel, auditModuleLabel, type AuditEntry } from "@/lib/audit-log";
import { datesOfPeriod } from "@/lib/reports-catalog";
import { getLocalDateStr } from "@/utils/appointment-time";
import { exportToCsv } from "@/utils/csv-export";

const SEARCH_PAUSE_MS = 400;

interface Answer {
  url: string;
  entries: AuditEntry[];
  hasMore: boolean;
  error: string | null;
}

export default function AuditLogsPage() {
  const { role, controls } = useStaffAccess();
  const { activeBranchId } = useActiveBranch();
  const canExport = role === "owner" || controls.canExportData === true;

  const [dates, setDates] = React.useState(() => datesOfPeriod("last30", getLocalDateStr()));
  const [module, setModule] = React.useState("all");
  const [typed, setTyped] = React.useState("");
  const [search, setSearch] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [answer, setAnswer] = React.useState<Answer | null>(null);
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(typed.trim());
      setPage(1);
    }, SEARCH_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  const url = `/api/crm/audit-logs?${new URLSearchParams({
    ...dates,
    module,
    search,
    branchId: activeBranchId ?? "all",
    page: String(page),
  })}`;

  React.useEffect(() => {
    const controller = new AbortController();
    fetch(url, { signal: controller.signal })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || "The audit log could not be loaded.");
        }
        setAnswer({ url, entries: data.entries, hasMore: data.hasMore, error: null });
      })
      .catch((error: Error) => {
        if (controller.signal.aborted) return;
        const message = error instanceof TypeError ? "No connection to the server." : error.message;
        setAnswer({ url, entries: [], hasMore: false, error: message });
      });
    return () => controller.abort();
  }, [url, attempt]);

  const current = answer?.url === url ? answer : null;
  const chooseDates = (change: Partial<typeof dates>) => {
    setDates((before) => ({ ...before, ...change }));
    setPage(1);
  };

  const handleExport = () =>
    exportToCsv<AuditEntry>(
      `audit_log_${dates.from}_to_${dates.to}_page_${page}`,
      [
        { header: "When", accessor: (e) => new Date(e.at).toLocaleString("en-IN") },
        { header: "Who", accessor: "actor" },
        { header: "Role", accessor: "role" },
        { header: "What", accessor: (e) => auditActionLabel(e.action) },
        { header: "Module", accessor: (e) => auditModuleLabel(e.module) },
        { header: "Record", accessor: "subject" },
        { header: "Branch", accessor: "branch" },
        {
          header: "Details",
          accessor: (e) =>
            e.details
              .map((d) => `${d.label}: ${d.before ? `was ${d.before}, now ` : ""}${d.after}`)
              .join("; "),
        },
      ],
      current?.entries ?? []
    );

  return (
    <div className="space-y-4 w-full">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">Audit log</h1>
          <p className="text-xs text-slate-500 mt-0.5">Who changed what, and when.</p>
        </div>
        {canExport && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!current?.entries.length}
            onClick={handleExport}
            className="h-9 text-xs gap-1.5"
          >
            <Download className="h-3.5 w-3.5" /> Download this page
          </Button>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5 items-end">
        <label>
          <span className="block text-[11px] font-semibold text-slate-600 mb-1">From</span>
          <Input
            type="date"
            value={dates.from}
            max={dates.to}
            onChange={(e) => e.target.value && chooseDates({ from: e.target.value })}
            className="h-9 text-[13px] px-2 bg-white"
          />
        </label>
        <label>
          <span className="block text-[11px] font-semibold text-slate-600 mb-1">To</span>
          <Input
            type="date"
            value={dates.to}
            min={dates.from}
            onChange={(e) => e.target.value && chooseDates({ to: e.target.value })}
            className="h-9 text-[13px] px-2 bg-white"
          />
        </label>
        <label>
          <span className="block text-[11px] font-semibold text-slate-600 mb-1">Module</span>
          <select
            value={module}
            onChange={(e) => {
              setModule(e.target.value);
              setPage(1);
            }}
            className="w-full h-9 px-2 rounded-md border border-slate-200 bg-white text-[13px] text-slate-800"
          >
            <option value="all">All modules</option>
            {Object.entries(AUDIT_MODULES).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="col-span-2">
          <span className="block text-[11px] font-semibold text-slate-600 mb-1">Search</span>
          <span className="relative block">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400 pointer-events-none" />
            <Input
              value={typed}
              maxLength={100}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="Staff name, or what they did"
              className="pl-8 h-9 text-[13px] bg-white"
            />
          </span>
        </label>
      </div>

      {!current ? (
        <div className="rounded-xl border border-slate-200 bg-white p-12 flex items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading the audit log
        </div>
      ) : current.error ? (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 flex flex-wrap items-center gap-3">
          {current.error}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setAnswer(null);
              setAttempt((n) => n + 1);
            }}
            className="h-9 text-xs bg-white"
          >
            Try again
          </Button>
        </div>
      ) : current.entries.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
          No changes were recorded for these dates and filters.
        </p>
      ) : (
        <AuditEntryList entries={current.entries} />
      )}

      {(page > 1 || current?.hasMore) && (
        <div className="flex items-center justify-end gap-2 text-xs text-slate-600">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={page === 1}
            onClick={() => setPage(page - 1)}
            className="h-9 text-xs gap-1"
          >
            <ChevronLeft className="h-3.5 w-3.5" /> Newer
          </Button>
          Page {page}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!current?.hasMore}
            onClick={() => setPage(page + 1)}
            className="h-9 text-xs gap-1"
          >
            Older <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}
    </div>
  );
}
