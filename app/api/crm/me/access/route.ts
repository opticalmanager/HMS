import { NextResponse, type NextRequest } from "next/server";
import {
  requireClinicSession,
  handleAuthError,
  getStaffAccessContext,
} from "@/lib/auth-guard";

export async function GET(request: NextRequest) {
  try {
    const { clinicId, role, user, memberId } = await requireClinicSession({
      headers: request.headers,
      redirectIfUnauthorized: false,
    });

    const access = await getStaffAccessContext(clinicId, user.id, role);

    return NextResponse.json(
      {
        success: true,
        clinicId,
        memberId,
        userId: user.id,
        role,
        ...access,
      },
      {
        headers: {
          "Cache-Control": "private, max-age=15, stale-while-revalidate=60",
        },
      }
    );
  } catch (error) {
    return handleAuthError(error);
  }
}
