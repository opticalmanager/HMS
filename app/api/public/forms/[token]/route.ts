import { NextResponse, type NextRequest } from "next/server";
import { FormDomainService, FormServiceError } from "@/services/domain/form-service";
import { publicFormSubmitSchema } from "@/lib/validations/forms";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const data = await FormDomainService.getPublicFormByToken(token);
    return NextResponse.json(
      { success: true, ...data },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error) {
    if (error instanceof FormServiceError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { success: false, error: "Unable to load form" },
      { status: 500 }
    );
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ success: false, error: "Invalid JSON body" }, { status: 400 });
    }

    const parsed = publicFormSubmitSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: "Please complete all required fields and draw your signature.",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      null;
    const userAgent = request.headers.get("user-agent") || null;

    const result = await FormDomainService.submitPublicForm(
      token,
      parsed.data,
      { ip, userAgent }
    );

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof FormServiceError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { success: false, error: "Unable to submit form" },
      { status: 500 }
    );
  }
}
