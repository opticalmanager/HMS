import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  assertBranchInScope,
  assertControl,
  handleAuthError,
  requireApiAccess,
} from "@/lib/auth-guard";
import { getReport, MAX_REPORT_DAYS, REPORTS, type ReportId } from "@/lib/reports-catalog";
import { ReportService } from "@/services/domain/report-service";

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the dates")
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), "Enter a valid date");

const querySchema = z
  .object({
    report: z.enum(Object.keys(REPORTS) as [ReportId, ...ReportId[]]),
    from: date,
    to: date,
    branchId: z.string().uuid().nullable(),
    doctorId: z.string().uuid().nullable(),
    mode: z.enum(["cash", "upi", "card", "netbanking", "insurance"]).nullable(),
    search: z.string().trim().max(100).nullable(),
  })
  .refine((v) => v.from <= v.to, "The end date is before the start date")
  .refine(
    (v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 < MAX_REPORT_DAYS,
    "Choose at most one year"
  );

/** `?branchId=all` and an empty filter both mean "everything I may see". */
const optional = (value: string | null) => (!value || value === "all" ? null : value);

export async function GET(request: NextRequest) {
  try {
    const { clinicId, scope, user, role } = await requireApiAccess(
      { clinic: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );
    const query = request.nextUrl.searchParams;
    const parsed = querySchema.safeParse({
      report: query.get("report"),
      from: query.get("from"),
      to: query.get("to"),
      branchId: optional(query.get("branchId")),
      doctorId: optional(query.get("doctorId")),
      mode: optional(query.get("mode")),
      search: optional(query.get("search")),
    });
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Validation failed" },
        { status: 400 }
      );
    }
    const { report, branchId, mode, ...filters } = parsed.data;
    if (getReport(report).money) await assertControl(clinicId, user.id, role, "canViewFinancials");
    if (branchId) assertBranchInScope(scope, branchId);

    const result = await ReportService.run(clinicId, {
      ...filters,
      reportId: report,
      paymentMode: mode,
      branchIds: branchId ? [branchId] : scope.isRestricted ? scope.allowedBranchIds : null,
    });
    return NextResponse.json({ success: true, report: result });
  } catch (error) {
    return handleAuthError(error);
  }
}
