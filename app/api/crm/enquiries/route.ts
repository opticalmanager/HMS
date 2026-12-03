import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireClinicSession, handleAuthError } from "@/lib/auth-guard";
import { createEnquiryTicketSchema } from "@/lib/validations/intake-waitlist";
import { EnquiryService, EnquiryDomainError } from "@/services/domain/enquiry-service";

export async function GET(request: NextRequest) {
  try {
    const { clinicId } = await requireClinicSession(
      { enquiry: ["read"] },
      { headers: request.headers, redirectIfUnauthorized: false }
    );

    const { searchParams } = new URL(request.url);
    const branchId = searchParams.get("branchId") || undefined;
    const status = searchParams.get("status") || undefined;
    const channel = searchParams.get("channel") || undefined;
    const limit = searchParams.get("limit") ? parseInt(searchParams.get("limit")!, 10) : 100;

    if (branchId && branchId !== "all" && !z.string().uuid().safeParse(branchId).success) {
      return NextResponse.json({ success: false, error: "Invalid branchId UUID" }, { status: 400 });
    }

    const tickets = await EnquiryService.listEnquiryTickets(clinicId, {
      branchId,
      status,
      channel,
      limit,
    });

    return NextResponse.json({
      success: true,
      count: tickets.length,
      tickets,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { clinicId, role, user } = await requireClinicSession(
      { enquiry: ["create"] },
      { headers: request.headers, redirectIfUnauthorized: false }
    );

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON request body" },
        { status: 400 }
      );
    }

    const parsed = createEnquiryTicketSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    try {
      const ticket = await EnquiryService.createEnquiryTicket(clinicId, parsed.data, {
        userId: user.id,
        role,
        userEmail: user.email,
      });
      return NextResponse.json({ success: true, ticket }, { status: 201 });
    } catch (err) {
      if (err instanceof EnquiryDomainError) {
        return NextResponse.json(
          { success: false, error: err.message, code: err.code },
          { status: err.status }
        );
      }
      throw err;
    }
  } catch (error) {
    return handleAuthError(error);
  }
}
