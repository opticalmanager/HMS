import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { appointments } from "@/db/schema/appointments";
import { opdRxDrafts } from "@/db/schema/patient-documents";
import type { RxDraftContent } from "@/lib/validations/rx-draft";
import { OpdNotFoundError } from "@/services/domain/opd-service";

export interface StoredRxDraft {
  draft: RxDraftContent;
  updatedAt: string;
}

/** Another computer saved this draft in between. */
export class RxDraftConflictError extends Error {
  constructor(public readonly current: StoredRxDraft) {
    super("This prescription was changed on another computer.");
    this.name = "RxDraftConflictError";
  }
}

const stored = (row: typeof opdRxDrafts.$inferSelect): StoredRxDraft => ({
  draft: row.draftJson as RxDraftContent,
  updatedAt: row.updatedAt.toISOString(),
});

/** Prescriptions that are still being written, one for each appointment. */
export class RxDraftService {
  /** Rejects an appointment of another clinic, or of a branch this person may not open. */
  static async assertAppointment(
    organizationId: string,
    appointmentId: string,
    branchLimit: string[] | null
  ): Promise<void> {
    const [row] = await db
      .select({ branchId: appointments.branchId })
      .from(appointments)
      .where(
        and(eq(appointments.id, appointmentId), eq(appointments.organizationId, organizationId))
      )
      .limit(1);
    if (!row || (branchLimit && (!row.branchId || !branchLimit.includes(row.branchId)))) {
      throw new OpdNotFoundError("Appointment not found in this clinic.");
    }
  }

  static async get(organizationId: string, appointmentId: string): Promise<StoredRxDraft | null> {
    const [row] = await db
      .select()
      .from(opdRxDrafts)
      .where(
        and(
          eq(opdRxDrafts.organizationId, organizationId),
          eq(opdRxDrafts.appointmentId, appointmentId)
        )
      )
      .limit(1);
    return row ? stored(row) : null;
  }

  static async save(
    organizationId: string,
    userId: string,
    input: { appointmentId: string; draft: RxDraftContent; expectedUpdatedAt: string | null }
  ): Promise<StoredRxDraft> {
    return db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`rx-draft:${input.appointmentId}`}))`
      );
      const mine = and(
        eq(opdRxDrafts.organizationId, organizationId),
        eq(opdRxDrafts.appointmentId, input.appointmentId)
      );
      const [existing] = await tx.select().from(opdRxDrafts).where(mine).limit(1);
      const expected = input.expectedUpdatedAt ? Date.parse(input.expectedUpdatedAt) : null;
      if (existing && existing.updatedAt.getTime() !== expected) {
        throw new RxDraftConflictError(stored(existing));
      }
      const values = {
        draftJson: input.draft as unknown as Record<string, unknown>,
        updatedByUserId: userId,
        updatedAt: new Date(),
      };
      const [row] = existing
        ? await tx.update(opdRxDrafts).set(values).where(mine).returning()
        : await tx
            .insert(opdRxDrafts)
            .values({ ...values, organizationId, appointmentId: input.appointmentId })
            .returning();
      return stored(row);
    });
  }

  static async remove(organizationId: string, appointmentId: string): Promise<void> {
    await db
      .delete(opdRxDrafts)
      .where(
        and(
          eq(opdRxDrafts.organizationId, organizationId),
          eq(opdRxDrafts.appointmentId, appointmentId)
        )
      );
  }
}
