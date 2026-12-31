import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  conversationError,
  invalidRequest,
  readFormAccess,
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
    const { owner, role } = await requireConversationOwner(request);
    const { latest, ...about } = query.data;
    if (latest) {
      const conversation = await EvaConversationService.latest(owner, about);
      return NextResponse.json({ success: true, conversation });
    }
    const conversations = await EvaConversationService.list(owner, await readFormAccess(owner, role));
    return NextResponse.json({ success: true, conversations });
  } catch (error) {
    return conversationError(error);
  }
}
