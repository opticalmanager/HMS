import { NextResponse, type NextRequest } from "next/server";
import { NotificationDomainService } from "@/services/domain/notification-service";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import { env } from "@/lib/env";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get("authorization");
    const cronSecret = env.INTERNAL_CRON_SECRET;

    let isAuthorized = false;
    let scopedClinicId: string | undefined;

    // Check Cron Bearer Secret
    if (cronSecret && authHeader) {
      const token = authHeader.replace(/^Bearer\s+/i, "").trim();
      if (token === cronSecret) {
        isAuthorized = true;
      }
    }

    // Fallback: Check owner/admin session (strictly scoped to caller's active clinic)
    if (!isAuthorized) {
      try {
        const session = await requireApiAccess(
          { organization: ["update"] },
          { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
        );
        scopedClinicId = session.clinicId;
        isAuthorized = true;
      } catch {
        // Not authorized via session either
      }
    }

    if (!isAuthorized) {
      return NextResponse.json(
        { success: false, error: "Unauthorized: Invalid or missing cron secret / clinic admin session" },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    let requestedBatchSize: number | null = searchParams.get("batchSize")
      ? parseInt(searchParams.get("batchSize")!, 10)
      : null;

    if (requestedBatchSize === null || !Number.isFinite(requestedBatchSize)) {
      try {
        const text = await request.text();
        if (text) {
          const parsed = JSON.parse(text) as { batchSize?: unknown };
          if (typeof parsed?.batchSize === "number" && Number.isFinite(parsed.batchSize)) {
            requestedBatchSize = parsed.batchSize;
          }
        }
      } catch {
        // Ignore empty or non-JSON body
      }
    }

    // Safe Vercel batch cap (40 rows * ~150ms â‰ˆ 6s) combined with maxDuration = 60
    const safeBatchSize =
      requestedBatchSize && Number.isFinite(requestedBatchSize)
        ? Math.max(1, Math.min(40, Math.floor(requestedBatchSize)))
        : 40;

    const result = await NotificationDomainService.dispatchPendingOutboxEvents({
      organizationId: scopedClinicId,
      batchSize: safeBatchSize,
    });

    return NextResponse.json({
      success: true,
      batchSize: safeBatchSize,
      result,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
