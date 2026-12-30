import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  conversationError,
  invalidRequest,
  requireConversationOwner,
} from "@/lib/eva/conversation-access";
import { saveEvaConversationSchema } from "@/lib/validations/eva-conversation";
import { EvaConversationService } from "@/services/domain/eva-conversation-service";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const readId = async (context: RouteContext) =>
  z.string().uuid().safeParse((await context.params).id);

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const id = await readId(context);
    if (!id.success) return invalidRequest();
    const { owner } = await requireConversationOwner(request);
    const conversation = await EvaConversationService.get(owner, id.data);
    return NextResponse.json({ success: true, conversation });
  } catch (error) {
    return conversationError(error);
  }
}

export async function PUT(request: NextRequest, context: RouteContext) {
  try {
    const [id, { owner }] = await Promise.all([
      readId(context),
      requireConversationOwner(request),
    ]);
    const body = saveEvaConversationSchema.safeParse(await request.json().catch(() => null));
    if (!id.success || !body.success) return invalidRequest();
    const saved = await EvaConversationService.save(owner, id.data, body.data);
    return NextResponse.json({ success: true, ...saved });
  } catch (error) {
    return conversationError(error);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const id = await readId(context);
    if (!id.success) return invalidRequest();
    const { owner } = await requireConversationOwner(request);
    await EvaConversationService.remove(owner, id.data);
    return NextResponse.json({ success: true });
  } catch (error) {
    return conversationError(error);
  }
}
