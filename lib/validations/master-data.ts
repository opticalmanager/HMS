import { z } from "zod";
import { normalizePhoneE164, normalizeClinicPhoneE164 } from "@/lib/phone";

export const medicineForms = [
  "TABLET",
  "CAPSULE",
  "SYRUP",
  "INJECTION",
  "DROPS",
  "OINTMENT",
  "OTHER",
] as const;

export const medicineFrequencies = ["OD", "BD", "TDS", "SOS"] as const;

export const tariffCategories = [
  "CONSULTATION",
  "LAB",
  "PROCEDURE",
  "DIAGNOSTIC",
  "OTHER",
] as const;

export const branchTypes = ["PRIMARY", "OUTSTATION"] as const;

export const appointmentTypeCategories = [
  "CONSULTATION",
  "THERAPY",
  "REHABILITATION",
  "PROSTHESIS",
  "DIAGNOSTIC",
  "FOLLOW_UP",
  "OUTSTATION",
  "WALK_IN",
] as const;

export const practitionerRules = [
  "ANY_AVAILABLE",
  "PREFERRED",
  "REQUIRED",
  "SPECIFIC_LIST",
] as const;

export const preRegModes = ["NONE", "REQUIRED", "AUTO"] as const;

export const assignmentModes = [
  "PRIMARY",
  "ON_DEMAND",
  "SCHEDULED_VISITS",
  "ROSTERED_SUPPORT",
  "OUTSTATION",
  "UNAVAILABLE",
] as const;

export const timeFormatRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

export const operatingHoursDaySchema = z
  .object({
    start: z.string().regex(timeFormatRegex, "Format: HH:mm"),
    end: z.string().regex(timeFormatRegex, "Format: HH:mm"),
    enabled: z.boolean().default(true),
  })
  .refine((d) => !d.enabled || d.start < d.end, {
    message: "Operating start time must be before end time",
    path: ["end"],
  });

export const operatingHoursMapSchema = z.record(z.string(), operatingHoursDaySchema);

export const updateClinicProfileSchema = z.object({
  timezone: z.string().min(1).default("Asia/Kolkata"),
  defaultSlotMinutes: z.number().int().min(5).max(120).default(15),
  workingHoursJson: z
    .record(
      z.string(),
      z.object({
        start: z.string().regex(timeFormatRegex, "Format: HH:mm"),
        end: z.string().regex(timeFormatRegex, "Format: HH:mm"),
        enabled: z.boolean().optional(),
      })
    )
    .optional(),
  wabaId: z.string().trim().nullable().optional(),
  broadcastWebhookUrl: z.string().url().trim().nullable().optional().or(z.literal("")),
  broadcastApiKey: z.string().trim().nullable().optional(),
  gstin: z
    .string()
    .trim()
    .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/, "Invalid 15-char Indian GSTIN")
    .nullable()
    .optional()
    .or(z.literal("")),
  invoicePrefix: z.string().min(1).max(10).default("INV"),
  clinicName: z.string().trim().min(2).max(120).optional(),
  legalName: z.string().trim().max(160).nullable().optional(),
  code: z.string().trim().max(20).nullable().optional(),
  primaryContactPhone: z.string().trim().max(30).nullable().optional(),
  primaryContactEmail: z
    .string()
    .trim()
    .email("Invalid primary contact email")
    .nullable()
    .optional()
    .or(z.literal("")),
  logoUrl: z.string().trim().nullable().optional(),
});

export const createBranchSchema = z.object({
  name: z.string().trim().min(2, "Branch name is required"),
  branchCode: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase().replace(/[^A-Z0-9_-]/g, ""))
    .pipe(
      z
        .string()
        .min(2, "Branch code must be at least 2 alphanumeric characters")
        .max(24, "Branch code cannot exceed 24 characters")
    ),
  branchType: z.enum(branchTypes).default("PRIMARY"),
  isPrimary: z.boolean().default(false),
  gstin: z
    .string()
    .trim()
    .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/, "Invalid 15-char Indian GSTIN")
    .nullable()
    .optional()
    .or(z.literal("")),
  stateCode: z.string().trim().min(2).max(2).default("27"),
  addressLine1: z.string().trim().min(2, "Address is required"),
  addressLine2: z.string().trim().nullable().optional(),
  city: z.string().trim().min(2, "City is required"),
  pincode: z.string().trim().min(4, "Pincode is required").max(10),
  phone: z
    .string()
    .trim()
    .min(7, "Phone number is required")
    .refine((val) => normalizeClinicPhoneE164(val) !== null, {
      message: "Invalid clinic phone number format",
    }),
  wabaPhoneNumber: z
    .string()
    .trim()
    .refine((val) => !val || normalizeClinicPhoneE164(val) !== null, {
      message: "Invalid WABA phone number format",
    })
    .nullable()
    .optional()
    .or(z.literal("")),
  wabaPhoneNumberId: z.string().trim().nullable().optional(),
  email: z.string().trim().email("Invalid email").nullable().optional().or(z.literal("")),
  timezone: z.string().trim().min(1).default("Asia/Kolkata"),
  operatingHoursJson: operatingHoursMapSchema.nullable().optional(),
  advanceBookingWindowDays: z.coerce.number().int().min(1).max(365).default(30),
  visitsPerMonth: z.coerce.number().int().min(1).max(31).nullable().optional(),
  isActive: z.boolean().default(true),
});

export const updateBranchSchema = createBranchSchema.partial();

export const createAppointmentTypeSchema = z
  .object({
    code: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase().replace(/[^A-Z0-9_]/g, "_").replace(/^_+|_+$/g, ""))
      .pipe(
        z
          .string()
          .min(2, "Code must contain at least 2 alphanumeric characters")
          .max(48, "Code cannot exceed 48 characters")
      ),
    name: z.string().trim().min(2, "Appointment type name is required"),
    category: z.enum(appointmentTypeCategories).default("CONSULTATION"),
    durationMinutes: z.coerce.number().int().min(5).max(240).default(30),
    durationMaxMinutes: z.coerce.number().int().min(5).max(240).nullable().optional(),
    bufferAfterMinutes: z.coerce.number().int().min(0).max(120).default(0),
    allowedBranchIds: z.array(z.string().uuid("Invalid branch UUID")).default([]),
    practitionerRule: z.enum(practitionerRules).default("ANY_AVAILABLE"),
    allowedDoctorIds: z.array(z.string().uuid("Invalid doctor UUID")).default([]),
    preferredDoctorId: z.string().uuid("Invalid preferred doctor UUID").nullable().optional(),
    preRegMode: z.enum(preRegModes).default("NONE"),
    requiresReferral: z.boolean().default(false),
    requiresExistingPatient: z.boolean().default(false),
    allowExistingOrReferral: z.boolean().default(false),
    requiresDoctorApproval: z.boolean().default(false),
    defaultTariffId: z.string().uuid("Invalid tariff UUID").nullable().optional(),
    notes: z.string().trim().nullable().optional(),
    displayOrder: z.coerce.number().int().min(0).max(1000).default(0),
    isActive: z.boolean().default(true),
  })
  .refine(
    (data) =>
      data.durationMaxMinutes === null ||
      data.durationMaxMinutes === undefined ||
      data.durationMaxMinutes >= data.durationMinutes,
    {
      message: "Max duration must be >= base duration",
      path: ["durationMaxMinutes"],
    }
  );

export const updateAppointmentTypeBaseSchema = z.object({
  code: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase().replace(/[^A-Z0-9_]/g, "_").replace(/^_+|_+$/g, ""))
    .pipe(
      z
        .string()
        .min(2, "Code must contain at least 2 alphanumeric characters")
        .max(48, "Code cannot exceed 48 characters")
    )
    .optional(),
  name: z.string().trim().min(2).optional(),
  category: z.enum(appointmentTypeCategories).optional(),
  durationMinutes: z.coerce.number().int().min(5).max(240).optional(),
  durationMaxMinutes: z.coerce.number().int().min(5).max(240).nullable().optional(),
  bufferAfterMinutes: z.coerce.number().int().min(0).max(120).optional(),
  allowedBranchIds: z.array(z.string().uuid("Invalid branch UUID")).optional(),
  practitionerRule: z.enum(practitionerRules).optional(),
  allowedDoctorIds: z.array(z.string().uuid("Invalid doctor UUID")).optional(),
  preferredDoctorId: z.string().uuid("Invalid preferred doctor UUID").nullable().optional(),
  preRegMode: z.enum(preRegModes).optional(),
  requiresReferral: z.boolean().optional(),
  requiresExistingPatient: z.boolean().optional(),
  allowExistingOrReferral: z.boolean().optional(),
  requiresDoctorApproval: z.boolean().optional(),
  defaultTariffId: z.string().uuid("Invalid tariff UUID").nullable().optional(),
  notes: z.string().trim().nullable().optional(),
  displayOrder: z.coerce.number().int().min(0).max(1000).optional(),
  isActive: z.boolean().optional(),
});

export const updateAppointmentTypeSchema = updateAppointmentTypeBaseSchema.refine(
  (data) =>
    data.durationMaxMinutes === null ||
    data.durationMaxMinutes === undefined ||
    data.durationMinutes === undefined ||
    data.durationMaxMinutes >= data.durationMinutes,
  {
    message: "Max duration must be >= base duration",
    path: ["durationMaxMinutes"],
  }
);

export const createDoctorSchema = z.object({
  userId: z.string().uuid("Invalid user UUID").nullable().optional(),
  primaryBranchId: z.string().uuid("Invalid primary branch UUID").nullable().optional(),
  fullName: z.string().trim().min(2, "Full name must be at least 2 characters"),
  roleTitle: z.string().trim().nullable().optional(),
  specialty: z.string().trim().min(2, "Specialty is required"),
  phone: z
    .string()
    .trim()
    .refine((val) => !val || normalizePhoneE164(val) !== null, {
      message: "Invalid phone number format",
    })
    .optional(),
  consultationFee: z
    .string()
    .or(z.number())
    .transform((val) => String(val))
    .default("500.00"),
  minAdvanceNoticeHours: z.coerce.number().int().min(0).max(720).default(0),
  isVisitingConsultant: z.boolean().default(false),
  coveredAppointmentTypeCodes: z.array(z.string().trim()).default([]),
  blockedAppointmentTypeCodes: z.array(z.string().trim()).default([]),
  notes: z.string().trim().nullable().optional(),
  isActive: z.boolean().default(true),
});

export const updateDoctorSchema = createDoctorSchema.partial();

export const upsertDoctorBranchAssignmentSchema = z.object({
  doctorId: z.string().uuid("Invalid doctor UUID"),
  branchId: z.string().uuid("Invalid branch UUID"),
  assignmentMode: z.enum(assignmentModes).default("PRIMARY"),
  allowedAppointmentTypeCodes: z.array(z.string().trim()).default([]),
  minNoticeHours: z.coerce.number().int().min(0).max(720).default(0),
  isActive: z.boolean().default(true),
  notes: z.string().trim().nullable().optional(),
});

export const createDoctorScheduleSchema = z
  .object({
    doctorId: z.string().uuid("Invalid doctor UUID"),
    branchId: z.string().uuid("Invalid branch UUID").nullable().optional(),
    dayOfWeek: z.number().int().min(0).max(6), // 0 = Sun, 6 = Sat
    startTime: z.string().regex(timeFormatRegex, "Start time must be HH:mm (24h)"),
    endTime: z.string().regex(timeFormatRegex, "End time must be HH:mm (24h)"),
    slotDurationMins: z.number().int().min(5).max(120).default(15),
    isActive: z.boolean().default(true),
  })
  .refine((data) => data.startTime < data.endTime, {
    message: "Start time must be earlier than end time",
    path: ["endTime"],
  });

export const updateDoctorScheduleBaseSchema = z.object({
  branchId: z.string().uuid("Invalid branch UUID").nullable().optional(),
  dayOfWeek: z.number().int().min(0).max(6).optional(),
  startTime: z.string().regex(timeFormatRegex, "Start time must be HH:mm (24h)").optional(),
  endTime: z.string().regex(timeFormatRegex, "End time must be HH:mm (24h)").optional(),
  slotDurationMins: z.number().int().min(5).max(120).optional(),
  isActive: z.boolean().optional(),
});

export const updateDoctorScheduleSchema = updateDoctorScheduleBaseSchema.refine(
  (data) => {
    if (data.startTime && data.endTime) {
      return data.startTime < data.endTime;
    }
    return true;
  },
  { message: "Start time must be earlier than end time", path: ["endTime"] }
);

export const createDoctorSlotBlockSchema = z
  .object({
    doctorId: z.string().uuid("Invalid doctor UUID"),
    branchId: z.string().uuid("Invalid branch UUID").nullable().optional(),
    startAt: z.string().datetime({ offset: true, message: "Valid ISO datetime with timezone required" }),
    endAt: z.string().datetime({ offset: true, message: "Valid ISO datetime with timezone required" }),
    reason: z.string().trim().optional().nullable(),
    createdVia: z.enum(["WEB", "WHATSAPP"]).default("WEB"),
  })
  .refine((data) => new Date(data.startAt) < new Date(data.endAt), {
    message: "Start timestamp must be strictly before end timestamp",
    path: ["endAt"],
  });

export const createMedicineSchema = z.object({
  brandName: z.string().trim().min(1, "Brand name is required"),
  genericName: z.string().trim().min(1, "Generic name is required"),
  strength: z.string().trim().optional().nullable(),
  form: z.enum(medicineForms),
  defaultDosage: z.string().trim().optional().nullable(),
  defaultFrequency: z.enum(medicineFrequencies).optional().nullable(),
  defaultDurationDays: z.number().int().positive().optional().nullable(),
  isActive: z.boolean().default(true),
});

export const updateMedicineSchema = createMedicineSchema.partial();

export const createTariffSchema = z.object({
  name: z.string().trim().min(1, "Tariff/service name is required"),
  category: z.enum(tariffCategories),
  price: z.string().or(z.number()).transform((val) => String(val)),
  taxRate: z.string().or(z.number()).transform((val) => String(val)).default("0.00"),
  hsnSacCode: z.string().trim().optional().nullable(),
  isActive: z.boolean().default(true),
});

export const updateTariffSchema = createTariffSchema.partial();

export const visitTypes = ["SCHEDULED_VISIT", "OUTSTATION"] as const;
export const holidayTypes = ["NATIONAL_PUBLIC", "BRANCH_CLOSURE", "EMERGENCY_CLOSURE"] as const;
export const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
export const monthRegex = /^\d{4}-(0[1-9]|1[0-2])$/;

export const visitDateEntrySchema = z
  .object({
    date: z.string().regex(dateRegex, "Format: YYYY-MM-DD"),
    startTime: z.string().regex(timeFormatRegex, "Start time must be HH:mm (24h)").optional(),
    endTime: z.string().regex(timeFormatRegex, "End time must be HH:mm (24h)").optional(),
    slotDurationMins: z.coerce.number().int().min(5).max(120).optional(),
    shifts: z
      .array(
        z
          .object({
            startTime: z.string().regex(timeFormatRegex, "Start time must be HH:mm (24h)"),
            endTime: z.string().regex(timeFormatRegex, "End time must be HH:mm (24h)"),
            slotDurationMins: z.coerce.number().int().min(5).max(120).optional(),
          })
          .refine((s) => s.startTime < s.endTime, {
            message: "Shift startTime must be before endTime",
            path: ["endTime"],
          })
      )
      .optional(),
    status: z.enum(["ACTIVE", "CANCELLED"]).default("ACTIVE"),
    cancellationReason: z.string().trim().nullable().optional(),
    cancelledAt: z.string().nullable().optional(),
    notes: z.string().trim().nullable().optional(),
  })
  .refine(
    (d) => {
      if (d.startTime && d.endTime) {
        return d.startTime < d.endTime;
      }
      return true;
    },
    { message: "Visit startTime must be before endTime", path: ["endTime"] }
  );

export const upsertMonthlyVisitCalendarSchema = z.object({
  doctorId: z.string().uuid("Invalid doctor UUID"),
  branchId: z.string().uuid("Invalid branch UUID"),
  calendarMonth: z.string().regex(monthRegex, "Format: YYYY-MM"),
  visitType: z.enum(visitTypes),
  visitDates: z.array(visitDateEntrySchema).min(1, "At least one visit date is required"),
  publish: z.boolean().default(false),
  publishedAt: z.string().datetime({ offset: true }).optional(),
  notes: z.string().trim().nullable().optional(),
});

export const publishMonthlyVisitCalendarSchema = z.object({
  id: z.string().uuid("Invalid visit calendar UUID"),
  publishedAt: z.string().datetime({ offset: true }).optional(),
});

export const cancelMonthlyVisitSchema = z.object({
  id: z.string().uuid("Invalid visit calendar UUID"),
  visitDate: z.string().regex(dateRegex, "Format: YYYY-MM-DD").optional(),
  reason: z.string().trim().min(3, "Cancellation reason is required (min 3 characters)"),
  alternateDates: z.array(z.string().regex(dateRegex)).optional(),
});

export const createClinicHolidaySchema = z.object({
  branchId: z.string().uuid("Invalid branch UUID").nullable().optional(),
  holidayDate: z.string().regex(dateRegex, "Format: YYYY-MM-DD"),
  name: z.string().trim().min(2, "Holiday or closure name is required"),
  holidayType: z.enum(holidayTypes).default("BRANCH_CLOSURE"),
  isEmergency: z.boolean().default(false),
  reason: z.string().trim().nullable().optional(),
  dryRun: z.boolean().default(false),
});

export const bulkUpsertWeeklySchedulesSchema = z
  .object({
    action: z.literal("BULK_UPSERT"),
    doctorId: z.string().uuid("Invalid doctor UUID"),
    branchId: z.string().uuid("Invalid branch UUID").nullable().optional(),
    daysOfWeek: z
      .array(z.coerce.number().int().min(0).max(6))
      .min(1, "Select at least one day of the week")
      .max(7),
    startTime: z.string().regex(timeFormatRegex, "Start time must be HH:mm (24h)"),
    endTime: z.string().regex(timeFormatRegex, "End time must be HH:mm (24h)"),
    slotDurationMins: z.coerce.number().int().min(5).max(120).default(15),
    isActive: z.boolean().default(true),
    replaceExisting: z.boolean().default(true),
    confirmBookingConflicts: z.boolean().default(false),
  })
  .refine((data) => data.startTime < data.endTime, {
    message: "Start time must be earlier than end time",
    path: ["endTime"],
  });

export const bulkSyncWeeklyGridSchema = z.object({
  action: z.literal("BULK_SYNC_GRID"),
  doctorId: z.string().uuid("Invalid doctor UUID"),
  branchId: z.string().uuid("Invalid branch UUID").nullable().optional(),
  slotDurationMins: z.coerce.number().int().min(5).max(120).default(15),
  confirmBookingConflicts: z.boolean().default(false),
  days: z
    .array(
      z.object({
        dayOfWeek: z.coerce.number().int().min(0).max(6),
        shifts: z.array(
          z
            .object({
              startTime: z.string().regex(timeFormatRegex, "Start time must be HH:mm (24h)"),
              endTime: z.string().regex(timeFormatRegex, "End time must be HH:mm (24h)"),
            })
            .refine((s) => s.startTime < s.endTime, {
              message: "Start time must be earlier than end time",
              path: ["endTime"],
            })
        ),
      })
    )
    .min(1)
    .max(7),
});

export const bulkUpdateSlotDurationSchema = z.object({
  action: z.literal("UPDATE_DURATION"),
  doctorId: z.string().uuid("Invalid doctor UUID"),
  branchId: z.string().uuid("Invalid branch UUID").nullable().optional(),
  slotDurationMins: z.coerce.number().int().min(5).max(120),
  confirmBookingConflicts: z.boolean().default(false),
});

export const bulkScheduleActionSchema = z.union([
  bulkUpsertWeeklySchedulesSchema,
  bulkSyncWeeklyGridSchema,
  bulkUpdateSlotDurationSchema,
]);
