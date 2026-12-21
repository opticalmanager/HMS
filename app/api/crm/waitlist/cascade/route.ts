import { NextResponse, type NextRequest } from "next/server";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import { WaitlistService } from "@/services/domain/waitlist-service";

export async function POST(request: NextRequest) {
  try {
    const { clinicId } = await requireApiAccess(
      { waitlist: ["manage"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname }
    );

    const result = await WaitlistService.processExpiredWaitlistOffers(clinicId);
    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
