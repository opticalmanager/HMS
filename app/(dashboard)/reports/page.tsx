"use client";

import * as React from "react";
import {
  Coins,
  Download,
  Landmark,
  Loader2,
  Pill,
  Printer,
  Receipt,
  Stethoscope,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ReportsFilterRibbon,
  startFilters,
  type ReportFilters,
} from "@/components/reports/ReportsFilterRibbon";
import { ReportsKpiSummaryCards } from "@/components/reports/ReportsKpiSummaryCards";
import { ReportsDataTable } from "@/components/reports/ReportsDataTable";
import { ReportsPagination } from "@/components/reports/ReportsPagination";
import { ReportsPrintModal } from "@/components/reports/ReportsPrintModal";
import { useActiveBranch } from "@/hooks/useActiveBranch";
import { useReport } from "@/hooks/useReport";
import { useStaffAccess } from "@/hooks/useStaffAccess";
import {
  getReport,
  reportCategoriesFor,
  type ReportCategory,
  type ReportId,
} from "@/lib/reports-catalog";
import { cn } from "@/lib/utils";
import { exportToCsv } from "@/utils/csv-export";

const ICONS: Record<ReportCategory["icon"], typeof Receipt> = {
  Receipt,
  Coins,
  Landmark,
  Stethoscope,
  Users,
  Pill,
};
const SEARCH_PAUSE_MS = 400;

const shortDate = (day: string) =>
  new Date(`${day}T00:00:00`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export default function ReportsPage() {
  const { role, controls, loading: accessLoading } = useStaffAccess();
  const { activeBranchId, activeBranch } = useActiveBranch();
  const isOwner = role === "owner";
  const categories = React.useMemo(
    () => reportCategoriesFor(isOwner || controls.canViewFinancials === true),
    [isOwner, controls.canViewFinancials]
  );
  const canExport = isOwner || controls.canExportData === true;

  const [chosen, setChosen] = React.useState<ReportId | null>(null);
  const [filters, setFilters] = React.useState<ReportFilters>(startFilters);
  const [search, setSearch] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(25);
  const [printOpen, setPrintOpen] = React.useState(false);

  // Typing in the search box must not ask the server for every letter.
  React.useEffect(() => {
    const timer = setTimeout(() => setSearch(filters.search.trim()), SEARCH_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [filters.search]);

  const category =
    categories.find((c) => chosen !== null && c.reports.includes(chosen)) ?? categories[0];
  const reportId = chosen && category.reports.includes(chosen) ? chosen : category.reports[0];
  const definition = getReport(reportId);
  const uses = (key: (typeof definition.filters)[number]) => definition.filters.includes(key);

  const { report, error, loading, reload } = useReport(
    accessLoading
      ? null
      : {
          report: reportId,
          from: filters.from,
          to: filters.to,
          branchId: activeBranchId ?? "all",
          doctorId: uses("doctor") ? filters.doctorId : "all",
          mode: uses("mode") ? filters.mode : "all",
          search: uses("search") ? search : "",
        }
  );

  const open = (id: ReportId) => {
    setChosen(id);
    setPage(1);
  };
  const rows = report?.rows ?? [];
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const shown = rows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const scope = [
    uses("period") ? `${shortDate(filters.from)} to ${shortDate(filters.to)}` : "",
    activeBranchId && activeBranchId !== "all" ? activeBranch?.name : "All centres",
  ]
    .filter(Boolean)
    .join(" · ");

  const handleExport = () => {
    if (!report) return;
    exportToCsv(
      `${reportId}_${filters.from}_to_${filters.to}`,
      report.columns.map((column) => ({ header: column.header, accessor: column.key })),
      report.rows
    );
  };

  return (
    <div className="space-y-4 w-full">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">{definition.title}</h1>
          <p className="text-xs text-slate-500 mt-0.5">{definition.description}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!report}
            onClick={() => setPrintOpen(true)}
            className="h-9 text-xs gap-1.5"
          >
            <Printer className="h-3.5 w-3.5" /> Print
          </Button>
          {canExport && (
            <Button
              type="button"
              size="sm"
              disabled={!report || rows.length === 0}
              onClick={handleExport}
              className="h-9 text-xs gap-1.5 bg-[#2563EB] hover:bg-blue-700 text-white"
            >
              <Download className="h-3.5 w-3.5" /> Download for Excel
            </Button>
          )}
        </div>
      </div>

      <nav aria-label="Report groups" className="flex gap-1 overflow-x-auto border-b border-slate-200">
        {categories.map((c) => {
          const Icon = ICONS[c.icon];
          const active = c.id === category.id;
          return (
            <button
              key={c.id}
              type="button"
              aria-current={active ? "true" : undefined}
              onClick={() => open(c.reports[0])}
              className={cn(
                "flex items-center gap-1.5 px-3 h-11 md:h-10 text-[13px] font-semibold whitespace-nowrap border-b-2 -mb-px",
                active
                  ? "border-[#2563EB] text-[#2563EB]"
                  : "border-transparent text-slate-600 hover:text-slate-900"
              )}
            >
              <Icon className="h-4 w-4" /> {c.title}
            </button>
          );
        })}
      </nav>

      <div className="flex gap-1.5 overflow-x-auto pb-0.5">
        {category.reports.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === reportId}
            onClick={() => open(id)}
            className={cn(
              "px-3 h-11 md:h-8 rounded-lg text-xs font-semibold whitespace-nowrap border",
              id === reportId
                ? "bg-[#2563EB] text-white border-[#2563EB]"
                : "bg-white text-slate-600 border-slate-200 hover:text-slate-900"
            )}
          >
            {getReport(id).title}
          </button>
        ))}
      </div>

      <ReportsFilterRibbon
        filters={filters}
        available={definition.filters}
        onChange={(next) => {
          setFilters(next);
          setPage(1);
        }}
      />

      {error ? (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 flex flex-wrap items-center gap-3">
          {error}
          <Button type="button" size="sm" variant="outline" onClick={reload} className="h-9 text-xs bg-white">
            Try again
          </Button>
        </div>
      ) : loading || !report ? (
        <div className="rounded-xl border border-slate-200 bg-white p-12 flex items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading the report
        </div>
      ) : (
        <>
          {report.truncated && (
            <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-[13px] text-amber-900">
              There are more than {rows.length.toLocaleString("en-IN")} records. Choose a shorter
              period to see all of them with totals.
            </p>
          )}
          <ReportsKpiSummaryCards cards={report.cards} />
          <ReportsDataTable
            columns={report.columns}
            rows={shown}
            totals={report.totals}
            emptyMessage={
              uses("period")
                ? "Nothing was recorded for this period and these filters."
                : "Nothing needs attention right now."
            }
          />
          <ReportsPagination
            currentPage={currentPage}
            totalPages={totalPages}
            pageSize={pageSize}
            totalRecords={rows.length}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
          <ReportsPrintModal
            open={printOpen}
            onOpenChange={setPrintOpen}
            report={report}
            title={definition.title}
            scope={scope}
            branchId={activeBranchId ?? undefined}
          />
        </>
      )}
    </div>
  );
}
