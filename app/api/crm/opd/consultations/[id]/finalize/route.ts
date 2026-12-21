import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAccess, handleAuthError } from "@/lib/auth-guard";
import {
  OpdDomainService,
  OpdNotFoundError,
} from "@/services/domain/opd-service";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { clinicId } = await requireApiAccess(
      { prescription: ["approve"] },
      { headers: request.headers, redirectIfUnauthorized: false, pathname: request.nextUrl.pathname, control: "canApprovePrescriptions" }
    );

    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json(
        { success: false, error: "Invalid consultation UUID" },
        { status: 400 }
      );
    }

    const consultation = await OpdDomainService.finalizeConsultationWorkup(
      clinicId,
      id
    );

    return NextResponse.json({
      success: true,
      consultation,
    });
  } catch (error) {
    if (error instanceof OpdNotFoundError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 404 });
    }
    return handleAuthError(error);
  }
}
