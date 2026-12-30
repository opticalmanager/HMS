import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getStaffAccessContext } from "@/lib/auth-guard";
import {
  conversationError,
  invalidRequest,
  requireConversationOwner,
} from "@/lib/eva/conversation-access";
import type { EvaFormStates } from "@/lib/validations/eva-conversation";
import { EvaConversationService } from "@/services/domain/eva-conversation-service";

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
    const [access, visits, made] = await Promise.all([
      getStaffAccessContext(owner.organizationId, owner.userId, role),
      EvaConversationService.visitStates(owner.organizationId, visit ? [visit] : []),
      EvaConversationService.appointmentStates(owner, appointments),
    ]);
    const hasPage = (page: string) => role === "owner" || access.allowedPages.includes(page);
    const state = visit ? visits.get(visit) : undefined;
    const states: EvaFormStates = {
      visit: state
        ? {
            ...(hasPage("opd") ? { workups: state.workups, rx: state.rx } : {}),
            ...(hasPage("billing") ? { bill: state.bill } : {}),
          }
        : null,
      appointments: hasPage("appointments") || hasPage("opd") ? made : {},
    };
    return NextResponse.json({ success: true, ...states });
  } catch (error) {
    return conversationError(error);
  }
}
