import { z } from "zod";
import type { EvaFormRequest } from "@/lib/eva/form-request";
import { OPD_WORKUP_REASONS } from "@/lib/validations/opd-workup";

const text = (max: number) => z.string().max(max);

/** The newest messages are kept. A visit never needs more. */
export const MAX_CONVERSATION_MESSAGES = 200;

const billLineSchema = z.object({
  id: text(100),
  description: text(500),
  category: z.enum(["consultation", "procedure", "medicine", "lab_test", "nursing", "room_rent", "other"]),
  quantity: z.number().finite(),
  unitPrice: z.number().finite(),
  gstRate: z.number().finite(),
  discount: z.number().finite(),
  amount: z.number().finite(),
  testOrderId: z.string().uuid().optional(),
  carePlanId: z.string().uuid().optional(),
  prescriptionId: z.string().uuid().optional(),
  prescriptionItem: z.number().int().min(0).max(200).optional(),
});

/** What stands in the bill form but is not in any bill yet. */
export const unsavedBillSchema = z.object({
  /** The saved draft that these changes belong to, or null for a new bill. */
  draft: z.object({ id: z.string().uuid(), updatedAt: text(60) }).nullable(),
  /** Null while only the consultation fee that the form starts with is there. */
  items: z.array(billLineSchema).max(200).nullable(),
  settings: z.object({
    entityKey: text(100),
    placeOfSupply: text(100).optional(),
    gstMode: z.enum(["exclude", "include", "exempt"]).optional(),
    paymentOption: z.enum(["full", "partial", "unpaid"]).optional(),
    paymentMode: z.enum(["cash", "upi", "card", "netbanking", "insurance"]).optional(),
  }),
  invoiceDate: text(20),
  partialPaid: text(30),
  transactionRef: text(300),
});
export type UnsavedBill = z.infer<typeof unsavedBillSchema>;

const formRequestSchema = z.custom<EvaFormRequest>(
  (value) =>
    z
      .object({
        form: z.enum([
          "register_patient",
          "edit_patient",
          "book_appointment",
          "edit_appointment",
          "block_time",
          "new_enquiry",
        ]),
      })
      .safeParse(value).success
);

/** A built-in form that Eva filled. Its state is looked up, except for a pop-up without a record. */
export const evaFormRefSchema = z.object({
  /** The same form of the same record always has the same key. */
  key: text(200),
  kind: z.enum(["workup", "rx", "bill", "popup"]),
  label: text(120),
  patientName: text(200).optional(),
  workupReason: z.enum(OPD_WORKUP_REASONS).optional(),
  /** What Eva put in, in a few words. */
  filled: text(600).optional(),
  /** Opens a pop-up form again with the same values. */
  request: formRequestSchema.optional(),
  /** Set when a person saved the pop-up form. */
  saved: z
    .object({
      appointmentId: z.string().uuid().optional(),
      patientId: z.string().uuid().optional(),
    })
    .optional(),
});
export type EvaFormRef = z.infer<typeof evaFormRefSchema>;

export const evaMessageSchema = z.object({
  id: text(80),
  at: z.string().datetime(),
  role: z.enum(["user", "assistant"]),
  content: text(20_000),
  appliedActions: z.array(text(600)).max(60).optional(),
  forms: z.array(evaFormRefSchema).max(30).optional(),
  actionCards: z
    .array(
      z.object({
        id: text(80),
        cardType: text(60),
        payload: z.record(z.string(), z.unknown()),
        status: z.enum(["pending", "confirming", "confirmed", "cancelled"]),
      })
    )
    .max(20)
    .optional(),
  /** Eva asked which patient is meant, so this belongs to the one that is picked next. */
  asksPatient: z.boolean().optional(),
});
export type EvaChatMessage = z.infer<typeof evaMessageSchema>;

export const evaConversationContentSchema = z.object({
  messages: z.array(evaMessageSchema).max(MAX_CONVERSATION_MESSAGES),
  /** The tab that is open next to the OPD forms. */
  tab: z.enum(["rx", "bill"]).nullable(),
  bill: unsavedBillSchema.nullable(),
});
export type EvaConversationContent = z.infer<typeof evaConversationContentSchema>;

export const saveEvaConversationSchema = evaConversationContentSchema
  .extend({
    patientId: z.string().uuid().nullable(),
    appointmentId: z.string().uuid().nullable(),
    /** Messages that went to the conversation of the patient they are about. */
    moved: z.array(text(80)).max(100).optional(),
  })
  .refine((value) => JSON.stringify(value).length <= 1_000_000, "The conversation is too long.");
export type SaveEvaConversation = z.infer<typeof saveEvaConversationSchema>;

export interface EvaVisit {
  patientId: string;
  patientName: string;
  appointmentId: string | null;
}

/** What the server sends for one conversation. */
export interface StoredEvaConversation extends EvaConversationContent {
  id: string;
  visit: EvaVisit | null;
  updatedAt: string;
}

export interface EvaConversationSummary {
  id: string;
  title: string;
  patientName: string | null;
  patientUhid: string | null;
  updatedAt: string;
  /** The forms that Eva filled in it, with what went in and where each stands now. */
  forms: EvaFormSummary[];
  /** Drafts and unsaved forms among them. */
  openDrafts: number;
}

export interface EvaFormSummary extends Pick<EvaFormRef, "key" | "kind" | "label" | "filled"> {
  popupForm?: EvaFormRequest["form"];
  /** Null for a form that this person may not open. */
  state: EvaFormState | null;
}

export type EvaFormState =
  | "not_saved"
  | "draft"
  | "saved"
  | "finalized"
  | "approved"
  | "issued"
  | "cancelled";

/** The real state of the forms of one visit, and of records that pop-up forms made. */
export interface EvaVisitStates {
  workups: Partial<Record<(typeof OPD_WORKUP_REASONS)[number], EvaFormState>>;
  rx: EvaFormState;
  bill: EvaFormState;
}
export interface EvaFormStates {
  /** Null without a visit, or for the parts that this person may not open. */
  visit: Partial<EvaVisitStates> | null;
  appointments: Record<string, EvaFormState>;
}

/** Both copies of a conversation in one, for a person who has it open on two computers. */
export function joinMessages(
  stored: EvaChatMessage[],
  sent: EvaChatMessage[],
  moved: string[] = []
): EvaChatMessage[] {
  const byId = new Map(stored.map((message) => [message.id, message]));
  for (const message of sent) byId.set(message.id, message);
  for (const id of moved) byId.delete(id);
  return [...byId.values()]
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(-MAX_CONVERSATION_MESSAGES);
}
