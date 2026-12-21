import { NextResponse, type NextRequest } from "next/server";
import { LifecycleService } from "@/services/domain/lifecycle-service";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import { env } from "@/lib/env";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get("authorization");
    const cronSecret = env.INTERNAL_CRON_SECRET;

    let isAuthorized = false;
    let scopedClinicId: string | undefined = undefined;

    if (cronSecret && authHeader) {
      const token = authHeader.replace(/^Bearer\s+/i, "").trim();
      if (token === cronSecret) {
        isAuthorized = true;
      }
    }

    if (!isAuthorized) {
      try {
        const session = await requireApiAccess(
          { organization: ["update"] },
          { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
        );
        isAuthorized = true;
        scopedClinicId = session.clinicId;
      } catch {
        // Unauthorized
      }
    }

    if (!isAuthorized) {
      return NextResponse.json(
        {
          success: false,
          error: "Unauthorized: Invalid or missing cron secret / clinic admin session",
        },
        { status: 401 }
      );
    }

    const result = await LifecycleService.runLifecycleSweep({
      clinicId: scopedClinicId,
    });

    return NextResponse.json({
      success: true,
      result,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
