import { z } from "zod";

const short = z.string().max(500);
const long = z.string().max(5000);

/** A prescription that is still being written. It becomes a prescription only when saved. */
export const rxDraftSchema = z
  .object({
    chiefComplaint: long,
    symptoms: z.array(short).max(100),
    diagnosis: long,
    followUpDays: z.string().max(20),
    followUpInstructions: long,
    clinicalAdvice: long,
    items: z
      .array(
        z
          .object({
            id: z.string().min(1).max(100),
            spokenName: short,
            genericName: short.optional(),
            strength: short.optional(),
            medicineMasterId: z.string().uuid().optional(),
            dosage: short,
            frequency: short,
            durationDays: z.number().min(0).max(3650),
            instructions: long,
          })
          .strict()
      )
      .max(100),
    therapies: z
      .array(
        z
          .object({
            id: z.string().min(1).max(100),
            itemType: z.enum(["therapy", "test"]).optional(),
            therapyName: short,
            frequency: short,
            duration: short,
            instructions: long,
            fromOpd: z.boolean().optional(),
          })
          .strict()
      )
      .max(100),
    /** Set while a prescription that is already saved as a draft is being changed. */
    prescriptionId: z.string().uuid().optional(),
  })
  .strict();

export type RxDraftContent = z.infer<typeof rxDraftSchema>;

export function emptyRxDraft(start: Partial<RxDraftContent> = {}): RxDraftContent {
  return {
    chiefComplaint: "",
    symptoms: [],
    diagnosis: "",
    followUpDays: "",
    followUpInstructions: "",
    clinicalAdvice: "",
    items: [],
    therapies: [],
    ...start,
  };
}

export const saveRxDraftSchema = z
  .object({
    appointmentId: z.string().uuid(),
    draft: rxDraftSchema,
    /** `updatedAt` of the version the edits started from, null for a new draft. */
    expectedUpdatedAt: z.string().datetime().nullable(),
  })
  .strict();
