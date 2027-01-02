import { z } from "zod";

const hhmmRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const DEFAULT_THERAPY_SLOT_CONFIG = {
  startTime: "09:40",
  closingTime: "18:45",
  slotDurationMinutes: 45,
  stationCount: 6,
  stationLabelsJson: [] as string[],
  activeDaysJson: [0, 1, 2, 3, 4, 5, 6] as number[],
  isActive: true,
};

export const upsertTherapySlotConfigSchema = z
  .object({
    branchId: z.string().uuid().optional().nullable(),
    startTime: z.string().regex(hhmmRegex, "Start time must be HH:mm (24h)"),
    closingTime: z.string().regex(hhmmRegex, "Closing time must be HH:mm (24h)"),
    slotDurationMinutes: z.number().int().min(30).max(120),
    stationCount: z.number().int().min(1).max(24),
    stationLabelsJson: z.array(z.string().trim().max(40)).max(24).optional(),
    activeDaysJson: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
    isActive: z.boolean().optional(),
    force: z.boolean().optional(),
  })
  .refine(
    (val) => {
      const [sh, sm] = val.startTime.split(":").map(Number);
      const [ch, cm] = val.closingTime.split(":").map(Number);
      return sh * 60 + sm < ch * 60 + cm;
    },
    { message: "Closing time must be after start time.", path: ["closingTime"] }
  );

export const expandTherapyStationsSchema = z.object({
  branchId: z.string().uuid().optional().nullable(),
  delta: z.number().int().min(1).max(6).default(1),
});

export const bookTherapySessionSchema = z.object({
  branchId: z.string().uuid("A valid branch is required"),
  patientId: z.string().uuid("A valid patient is required"),
  doctorId: z.string().uuid().optional().nullable(),
  appointmentTypeId: z.string().uuid().optional().nullable(),
  sessions: z
    .array(
      z.object({
        appointmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
        timeSlot: z.string().regex(hhmmRegex, "Time slot must be HH:mm"),
        stationNumber: z.number().int().min(1).max(24).optional().nullable(),
      })
    )
    .min(1, "Select at least one therapy slot")
    .max(30, "Maximum 30 sessions per booking"),
  visitType: z.enum(["ON_CENTRE", "TELECOMMUNICATION"]).default("ON_CENTRE"),
  isWalkIn: z.boolean().optional(),
  bookingChannel: z
    .enum([
      "WEB",
      "WHATSAPP",
      "PHONE_IVR",
      "WEBSITE",
      "WALK_IN",
      "GOOGLE",
      "JUSTDIAL",
      "SOCIAL_MEDIA",
      "VOICE_DOGRAH",
    ])
    .optional(),
  chiefComplaints: z.string().max(1000).optional().nullable(),
  followUpDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable()
    .or(z.literal("")),
  remarks: z.string().max(1000).optional().nullable(),
  planName: z.string().max(160).optional().nullable(),
  /** The prescribed therapy plan that these sessions belong to. */
  carePlanId: z.string().uuid().optional().nullable(),
  feePerSession: z.number().min(0).max(1000000).optional(),
});

export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function minutesToTime(total: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(total)));
  const h = String(Math.floor(clamped / 60)).padStart(2, "0");
  const m = String(clamped % 60).padStart(2, "0");
  return `${h}:${m}`;
}

export function formatTime12h(hhmm: string): string {
  const [rawH, rawM] = hhmm.split(":").map(Number);
  const h = Number.isFinite(rawH) ? rawH : 0;
  const m = Number.isFinite(rawM) ? rawM : 0;
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

export interface GeneratedTherapySlot {
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  label: string; // "9:40 AM – 10:25 AM"
  durationMinutes: number;
}

export function generateTherapyTimeSlots(
  startTime: string,
  closingTime: string,
  durationMinutes: number
): GeneratedTherapySlot[] {
  const start = timeToMinutes(startTime);
  const end = timeToMinutes(closingTime);
  const step = Math.max(15, Math.min(180, durationMinutes));
  const out: GeneratedTherapySlot[] = [];

  for (let cur = start; cur + step <= end; cur += step) {
    const s = minutesToTime(cur);
    const e = minutesToTime(cur + step);
    out.push({
      startTime: s,
      endTime: e,
      label: `${formatTime12h(s)} – ${formatTime12h(e)}`,
      durationMinutes: step,
    });
  }
  return out;
}
