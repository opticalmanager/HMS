import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  conversationError,
  invalidRequest,
  readFormAccess,
  requireConversationOwner,
} from "@/lib/eva/conversation-access";
import { EvaConversationService, visibleStates } from "@/services/domain/eva-conversation-service";

const querySchema = z.object({
  visit: z.string().uuid().optional(),
  /** Appointments that were made or changed in a pop-up form. */
  appointments: z
    .string()
    .transform((ids) => ids.split(",").filter(Boolean))
    .pipe(z.array(z.string().uuid()).max(50))
    .optional(),
});

/** Where the forms that Eva filled stand now, read from the clinic's records. */
export async function GET(request: NextRequest) {
  try {
    const query = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!query.success) return invalidRequest();
    const { owner, role } = await requireConversationOwner(request);
    const { visit = null, appointments = [] } = query.data;
    if (visit) await EvaConversationService.assertPatient(owner, null, visit);
    const [sees, visits, made] = await Promise.all([
      readFormAccess(owner, role),
      EvaConversationService.visitStates(owner.organizationId, visit ? [visit] : []),
      EvaConversationService.appointmentStates(owner, appointments),
    ]);
    const states = visibleStates(visit ? visits.get(visit) : undefined, made, sees);
    return NextResponse.json({ success: true, ...states });
  } catch (error) {
    return conversationError(error);
  }
}
