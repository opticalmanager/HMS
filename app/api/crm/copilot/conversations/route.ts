import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  conversationError,
  invalidRequest,
  requireConversationOwner,
} from "@/lib/eva/conversation-access";
import { EvaConversationService } from "@/services/domain/eva-conversation-service";

const querySchema = z.object({
  latest: z.literal("true").optional(),
  appointmentId: z.string().uuid().optional(),
  patientId: z.string().uuid().optional(),
});

/** The person's own conversations, or with `latest` the newest one about a visit or patient. */
export async function GET(request: NextRequest) {
  try {
    const query = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!query.success) return invalidRequest();
    const { owner } = await requireConversationOwner(request);
    const { latest, ...about } = query.data;
    return NextResponse.json(
      latest
        ? { success: true, conversation: await EvaConversationService.latest(owner, about) }
        : { success: true, conversations: await EvaConversationService.list(owner) }
    );
  } catch (error) {
    return conversationError(error);
  }
}
