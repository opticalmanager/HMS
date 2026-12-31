import "server-only";
import { and, desc, eq, gte, inArray, or, sql, type SQL } from "drizzle-orm";
import { appointments } from "@/db/schema/appointments";
import { invoices } from "@/db/schema/billing";
import { opdConsultations } from "@/db/schema/clinical";
import { evaConversations, type EvaConversationEntity } from "@/db/schema/eva-conversations";
import { opdRxDrafts } from "@/db/schema/patient-documents";
import { patients } from "@/db/schema/patients";
import { prescriptions } from "@/db/schema/prescriptions";
import { db } from "@/lib/drizzle";
import { addForm, billRef, formState, isFormOpen } from "@/lib/eva/form-refs";
import {
  joinMessages,
  type EvaConversationContent,
  type EvaConversationSummary,
  type EvaFormRef,
  type EvaFormState,
  type EvaFormStates,
  type EvaFormSummary,
  type EvaVisitStates,
  type SaveEvaConversation,
  type StoredEvaConversation,
} from "@/lib/validations/eva-conversation";
import { isMissingTable } from "@/services/domain/patient-document-service";

export class EvaConversationError extends Error {
  constructor(
    message: string,
    public readonly status: 404 | 409,
    public readonly code: "NOT_FOUND" | "OTHER_PATIENT"
  ) {
    super(message);
    this.name = "EvaConversationError";
  }
}

/** Whose conversations, and the branches this person may see now (null means all). */
export interface EvaConversationOwner {
  organizationId: string;
  userId: string;
  branchLimit: string[] | null;
}

/** The pages of today's Staff Access that decide which form states a person may see. */
export type EvaFormAccess = Record<"opd" | "billing" | "appointments", boolean>;

const LIST_LENGTH = 40;
/** After this time a new day has started, so the last patient is not opened by itself. */
const RESUME_WITHIN_MS = 12 * 60 * 60 * 1000;

const EMPTY_VISIT: EvaVisitStates = { workups: {}, rx: "not_saved", bill: "not_saved" };

const notFound = () => new EvaConversationError("This conversation was not found.", 404, "NOT_FOUND");

function titleOf(content: EvaConversationContent): string {
  const first = content.messages.find((m) => m.role === "user" && m.content.trim());
  return first?.content.trim().replace(/\s+/g, " ").slice(0, 80) || "New conversation";
}

/** Conversations with Eva. Every query is limited to the clinic and to the person who had them. */
export class EvaConversationService {
  /** The person's own rows. A patient of a branch that they may no longer open is left out. */
  private static mine(owner: EvaConversationOwner, ...more: Array<SQL | undefined>) {
    const branch = sql`coalesce(${appointments.branchId}, ${patients.branchId})`;
    return and(
      eq(evaConversations.organizationId, owner.organizationId),
      eq(evaConversations.userId, owner.userId),
      owner.branchLimit
        ? or(
            sql`${evaConversations.patientId} IS NULL`,
            owner.branchLimit.length > 0 ? inArray(branch, owner.branchLimit) : sql`false`
          )
        : undefined,
      ...more
    );
  }

  private static async find(
    where: SQL | undefined,
    limit: number
  ): Promise<Array<{ row: EvaConversationEntity; patientName: string | null; uhid: string | null }>> {
    return db
      .select({ row: evaConversations, patientName: patients.fullName, uhid: patients.uhid })
      .from(evaConversations)
      .leftJoin(
        appointments,
        and(
          eq(appointments.id, evaConversations.appointmentId),
          eq(appointments.organizationId, evaConversations.organizationId)
        )
      )
      .leftJoin(
        patients,
        and(
          eq(patients.id, evaConversations.patientId),
          eq(patients.organizationId, evaConversations.organizationId)
        )
      )
      .where(where)
      .orderBy(desc(evaConversations.updatedAt))
      .limit(limit);
  }

  private static stored(
    found: { row: EvaConversationEntity; patientName: string | null } | undefined
  ): StoredEvaConversation | null {
    if (!found) return null;
    const { row, patientName } = found;
    return {
      ...row.contentJson,
      id: row.id,
      visit: row.patientId
        ? {
            patientId: row.patientId,
            patientName: patientName ?? "Patient",
            appointmentId: row.appointmentId,
          }
        : null,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  static async get(owner: EvaConversationOwner, id: string): Promise<StoredEvaConversation> {
    const [found] = await this.find(this.mine(owner, eq(evaConversations.id, id)), 1);
    const conversation = this.stored(found);
    if (!conversation) throw notFound();
    return conversation;
  }

  /** The newest conversation about a visit or a patient, or the one to go on with. */
  static async latest(
    owner: EvaConversationOwner,
    about: { appointmentId?: string; patientId?: string }
  ): Promise<StoredEvaConversation | null> {
    const which = about.appointmentId
      ? eq(evaConversations.appointmentId, about.appointmentId)
      : and(
          about.patientId ? eq(evaConversations.patientId, about.patientId) : undefined,
          gte(evaConversations.updatedAt, new Date(Date.now() - RESUME_WITHIN_MS))
        );
    const [found] = await this.find(this.mine(owner, which), 1);
    return this.stored(found);
  }

  static async list(
    owner: EvaConversationOwner,
    sees: EvaFormAccess
  ): Promise<EvaConversationSummary[]> {
    const rows = await this.find(
      this.mine(
        owner,
        or(sql`${evaConversations.messageCount} > 0`, eq(evaConversations.hasUnsavedBill, true))
      ),
      LIST_LENGTH
    );
    const filled = rows.map(({ row }) => {
      const { messages, bill } = row.contentJson;
      const forms = messages.reduce<EvaFormRef[]>((all, m) => (m.forms ?? []).reduce(addForm, all), []);
      return bill && !forms.some((form) => form.kind === "bill")
        ? [...forms, billRef(bill.items ?? [])]
        : forms;
    });
    const [visits, made] = await Promise.all([
      this.visitStates(
        owner.organizationId,
        rows.flatMap(({ row }) => row.appointmentId ?? [])
      ),
      this.appointmentStates(owner, [
        ...new Set(filled.flat().flatMap((form) => form.saved?.appointmentId ?? [])),
      ]),
    ]);
    return rows.map(({ row, patientName, uhid }, index) => {
      const states = visibleStates(visits.get(row.appointmentId ?? ""), made, sees);
      const forms = filled[index].map(
        (form): EvaFormSummary => ({
          key: form.key,
          kind: form.kind,
          label: form.label,
          filled: form.filled,
          popupForm: form.request?.form,
          state: formState(form, states, row.hasUnsavedBill && sees.billing),
        })
      );
      return {
        id: row.id,
        title: row.title,
        patientName: row.patientId ? patientName : null,
        patientUhid: row.patientId ? uhid : null,
        updatedAt: row.updatedAt.toISOString(),
        forms,
        openDrafts: forms.filter((form) => isFormOpen(form.state)).length,
      };
    });
  }

  /** Creates or updates. Messages that another computer added in the meantime are kept. */
  static async save(
    owner: EvaConversationOwner,
    id: string,
    input: SaveEvaConversation
  ): Promise<{ updatedAt: string }> {
    const { patientId, appointmentId, moved, ...content } = input;
    await this.assertPatient(owner, patientId, appointmentId);
    return db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`eva-conversation:${id}`}))`);
      const [existing] = await tx
        .select()
        .from(evaConversations)
        .where(eq(evaConversations.id, id))
        .limit(1);
      if (
        existing &&
        (existing.organizationId !== owner.organizationId || existing.userId !== owner.userId)
      ) {
        throw notFound();
      }
      if (
        existing &&
        ((existing.patientId && existing.patientId !== patientId) ||
          (existing.appointmentId && existing.appointmentId !== appointmentId))
      ) {
        throw new EvaConversationError(
          "This conversation belongs to another patient.",
          409,
          "OTHER_PATIENT"
        );
      }
      const messages = joinMessages(
        existing?.contentJson.messages ?? [],
        content.messages,
        moved
      );
      const values = {
        patientId,
        appointmentId,
        title: existing?.messageCount ? existing.title : titleOf({ ...content, messages }),
        contentJson: { ...content, messages },
        messageCount: messages.length,
        hasUnsavedBill: content.bill !== null,
        updatedAt: new Date(),
      };
      const [row] = existing
        ? await tx
            .update(evaConversations)
            .set(values)
            .where(
              and(
                eq(evaConversations.id, id),
                eq(evaConversations.organizationId, owner.organizationId),
                eq(evaConversations.userId, owner.userId)
              )
            )
            .returning({ updatedAt: evaConversations.updatedAt })
        : await tx
            .insert(evaConversations)
            .values({ ...values, id, organizationId: owner.organizationId, userId: owner.userId })
            .returning({ updatedAt: evaConversations.updatedAt });
      return { updatedAt: row.updatedAt.toISOString() };
    });
  }

  /** Removes only the conversation. The forms, prescriptions and bills stay as they are. */
  static async remove(owner: EvaConversationOwner, id: string): Promise<void> {
    await db
      .delete(evaConversations)
      .where(
        and(
          eq(evaConversations.id, id),
          eq(evaConversations.organizationId, owner.organizationId),
          eq(evaConversations.userId, owner.userId)
        )
      );
  }

  /** Rejects a patient or visit of another clinic, or of a branch this person may not open. */
  static async assertPatient(
    owner: EvaConversationOwner,
    patientId: string | null,
    appointmentId: string | null
  ): Promise<void> {
    if (!patientId && !appointmentId) return;
    const missing = () => new EvaConversationError("Patient not found in this clinic.", 404, "NOT_FOUND");
    const allowed = (branchId: string | null) =>
      !owner.branchLimit || (branchId !== null && owner.branchLimit.includes(branchId));
    if (appointmentId) {
      const [visit] = await db
        .select({ patientId: appointments.patientId, branchId: appointments.branchId })
        .from(appointments)
        .where(
          and(
            eq(appointments.id, appointmentId),
            eq(appointments.organizationId, owner.organizationId)
          )
        )
        .limit(1);
      if (!visit || (patientId && visit.patientId !== patientId) || !allowed(visit.branchId)) {
        throw missing();
      }
      return;
    }
    const [patient] = await db
      .select({ branchId: patients.branchId })
      .from(patients)
      .where(and(eq(patients.id, patientId!), eq(patients.organizationId, owner.organizationId)))
      .limit(1);
    if (!patient || !allowed(patient.branchId)) throw missing();
  }

  /** Where the forms, the prescription and the bill of each visit stand now. */
  static async visitStates(
    organizationId: string,
    appointmentIds: string[]
  ): Promise<Map<string, EvaVisitStates>> {
    const ids = [...new Set(appointmentIds)];
    const states = new Map<string, EvaVisitStates>(
      ids.map((id) => [id, { ...EMPTY_VISIT, workups: {} }])
    );
    if (ids.length === 0) return states;
    const [forms, saved, drafts, bills] = await Promise.all([
      db
        .select({
          visit: opdConsultations.appointmentId,
          reason: opdConsultations.workupReason,
          status: opdConsultations.status,
        })
        .from(opdConsultations)
        .where(
          and(
            eq(opdConsultations.organizationId, organizationId),
            inArray(opdConsultations.appointmentId, ids)
          )
        ),
      db
        .select({ visit: prescriptions.appointmentId, status: prescriptions.status })
        .from(prescriptions)
        .where(
          and(
            eq(prescriptions.organizationId, organizationId),
            inArray(prescriptions.appointmentId, ids)
          )
        ),
      db
        .select({ visit: opdRxDrafts.appointmentId })
        .from(opdRxDrafts)
        .where(
          and(
            eq(opdRxDrafts.organizationId, organizationId),
            inArray(opdRxDrafts.appointmentId, ids)
          )
        )
        .catch((error: unknown) => {
          // Shared drafts are off until database update 0015 is applied.
          if (isMissingTable(error)) return [];
          throw error;
        }),
      db
        .select({ visit: invoices.appointmentId, status: invoices.status })
        .from(invoices)
        .where(
          and(eq(invoices.organizationId, organizationId), inArray(invoices.appointmentId, ids))
        ),
    ]);
    for (const { visit, reason, status } of forms) {
      const state = states.get(visit ?? "");
      if (state) state.workups[reason] = status === "FINALIZED" ? "finalized" : "draft";
    }
    // Something that is still open says more than what was finished before it.
    for (const { visit, status } of saved) {
      const state = states.get(visit ?? "");
      if (state && state.rx !== "draft") state.rx = status === "APPROVED" ? "approved" : "draft";
    }
    for (const { visit } of drafts) {
      const state = states.get(visit);
      if (state) state.rx = "draft";
    }
    for (const { visit, status } of bills) {
      const state = states.get(visit ?? "");
      if (!state || state.bill === "draft") continue;
      if (status === "DRAFT") state.bill = "draft";
      else if (status !== "VOID") state.bill = "issued";
      else if (state.bill === "not_saved") state.bill = "cancelled";
    }
    return states;
  }

  static async appointmentStates(
    owner: EvaConversationOwner,
    ids: string[]
  ): Promise<Record<string, EvaFormState>> {
    if (ids.length === 0) return {};
    const rows = await db
      .select({ id: appointments.id, status: appointments.status, branchId: appointments.branchId })
      .from(appointments)
      .where(
        and(eq(appointments.organizationId, owner.organizationId), inArray(appointments.id, ids))
      );
    return Object.fromEntries(
      rows
        .filter((r) => !owner.branchLimit || (r.branchId && owner.branchLimit.includes(r.branchId)))
        .map((r) => [r.id, r.status === "cancelled" ? "cancelled" : "saved"])
    );
  }
}

/** Only the states of the pages that this person may open. */
export function visibleStates(
  visit: EvaVisitStates | undefined,
  made: Record<string, EvaFormState>,
  sees: EvaFormAccess
): EvaFormStates {
  return {
    visit: visit
      ? {
          ...(sees.opd ? { workups: visit.workups, rx: visit.rx } : {}),
          ...(sees.billing ? { bill: visit.bill } : {}),
        }
      : null,
    appointments: sees.appointments || sees.opd ? made : {},
  };
}
