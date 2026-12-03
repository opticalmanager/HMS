import { NextResponse, type NextRequest } from "next/server";
import { requireClinicSession, handleAuthError } from "@/lib/auth-guard";
import { WaitlistService } from "@/services/domain/waitlist-service";

export async function POST(request: NextRequest) {
  try {
    const { clinicId } = await requireClinicSession(
      { waitlist: ["manage"] },
      { headers: request.headers, redirectIfUnauthorized: false }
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
