import { z } from "zod";

export const counterBillItemSchema = z.object({
  description: z.string().min(1, "Item description is required"),
  category: z.string().optional(),
  quantity: z.coerce.number().positive().default(1),
  unitPrice: z.coerce.number().min(0),
  gstRate: z.coerce.number().min(0).max(100).default(0),
  discount: z.coerce.number().min(0).default(0),
  testOrderId: z.string().uuid().optional(),
  carePlanId: z.string().uuid().optional(),
  /** The prescribed medicine that this line bills. Both fields go together. */
  prescriptionId: z.string().uuid().optional(),
  prescriptionItem: z.number().int().min(0).max(200).optional(),
});

export const billPaymentSchema = z.object({
  amount: z.coerce.number().positive(),
  paymentMode: z.enum(["cash", "upi", "card", "netbanking", "insurance"]),
  transactionReference: z.string().trim().max(120).optional().nullable(),
  isAdvance: z.boolean().optional(),
});

/** Everything about a bill except its items, shared by a new bill and a saved draft. */
export const billHeaderSchema = z.object({
  patientId: z.string().uuid("Invalid patient UUID"),
  appointmentId: z.string().uuid("Invalid appointment UUID").optional().nullable(),
  branchId: z.string().uuid("Invalid branch UUID").optional().nullable(),
  billingEntityId: z.string().uuid("Invalid billing entity UUID").optional().nullable(),
  allowGstOverride: z.boolean().optional().default(false),
  invoiceType: z
    .enum(["opd", "ipd", "pharmacy", "lab", "combined"])
    .optional()
    .default("opd"),
  gstMode: z.enum(["exclude", "include", "exempt"]).optional().default("exclude"),
  invoiceDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Invoice date must be YYYY-MM-DD")
    .optional()
    .nullable(),
  placeOfSupply: z.string().trim().max(100).optional().nullable(),
  notes: z.string().optional().nullable(),
  issueImmediately: z.boolean().optional().default(false),
  payment: billPaymentSchema.optional().nullable(),
});

/** The New Bill form saved over an existing draft. The draft keeps its own branch. */
export const replaceDraftBillSchema = billHeaderSchema.omit({ branchId: true }).extend({
  items: z.array(counterBillItemSchema).min(1, "At least one billable item is required"),
  /** `updatedAt` of the copy on screen. A newer saved copy is never overwritten. */
  expectedUpdatedAt: z.string().datetime({ offset: true }).optional().nullable(),
});

export type CounterBillItem = z.infer<typeof counterBillItemSchema>;
export type BillPayment = z.infer<typeof billPaymentSchema>;
export type BillHeader = z.infer<typeof billHeaderSchema>;
