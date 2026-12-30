import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { assertBranchInScope, handleAuthError, requireApiAccess } from "@/lib/auth-guard";
import { AuditService } from "@/services/domain/audit-service";

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the dates")
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), "Enter a valid date");

const querySchema = z
  .object({
    from: date,
    to: date,
    module: z.string().max(40).nullable(),
    search: z.string().trim().max(100).nullable(),
    branchId: z.string().uuid().nullable(),
    page: z.coerce.number().int().min(1).max(1000),
  })
  .refine((v) => v.from <= v.to, "The end date is before the start date");

const optional = (value: string | null) => (!value || value === "all" ? null : value);

export async function GET(request: NextRequest) {
  try {
    const { clinicId, scope } = await requireApiAccess(
      { clinic: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );
    const query = request.nextUrl.searchParams;
    const parsed = querySchema.safeParse({
      from: query.get("from"),
      to: query.get("to"),
      module: optional(query.get("module")),
      search: optional(query.get("search")),
      branchId: optional(query.get("branchId")),
      page: query.get("page") ?? 1,
    });
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Validation failed" },
        { status: 400 }
      );
    }
    const { branchId, ...filters } = parsed.data;
    if (branchId) assertBranchInScope(scope, branchId);
    const result = await AuditService.list(clinicId, {
      ...filters,
      branchIds: branchId ? [branchId] : scope.isRestricted ? scope.allowedBranchIds : null,
      withoutBranch: !scope.isRestricted,
    });
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    return handleAuthError(error);
  }
}
