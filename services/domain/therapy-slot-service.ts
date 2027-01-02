import "server-only";
import { eq, and, asc, gte, inArray, isNotNull, isNull, gt, or, ilike, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { therapySlotConfigs } from "@/db/schema/therapy";
import { branches } from "@/db/schema/branches";
import { appointments } from "@/db/schema/appointments";
import { patients } from "@/db/schema/patients";
import { doctors } from "@/db/schema/doctors";
import { appointmentTypes } from "@/db/schema/appointment-types";
import { carePlans } from "@/db/schema/care-plans";
import { TherapyOrderService } from "@/services/domain/therapy-order-service";
import {
  DEFAULT_THERAPY_SLOT_CONFIG,
  generateTherapyTimeSlots,
  minutesToTime,
  timeToMinutes,
  type GeneratedTherapySlot,
} from "@/lib/validations/therapy-slots";

export class TherapySlotError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;

  constructor(message: string, status = 400, code = "THERAPY_SLOT_ERROR", details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface EffectiveTherapyConfig {
  id: string | null;
  organizationId: string;
  branchId: string | null;
  source: "BRANCH" | "ORG_DEFAULT" | "SYSTEM_DEFAULT";
  startTime: string;
  closingTime: string;
  slotDurationMinutes: number;
  stationCount: number;
  stationLabelsJson: string[];
  activeDaysJson: number[];
  isActive: boolean;
}

export interface TherapyStationMeta {
  stationNumber: number;
  code: string; // "S1"
  label: string; // custom label or "S1"
}

export interface TherapyMatrixBooking {
  id: string;
  tokenNumber: number;
  appointmentDate: string;
  timeSlot: string;
  endTime: string;
  stationNumber: number | null;
  status: string;
  visitType: string;
  patientId: string;
  patientName: string;
  patientUhid: string;
  patientPhone: string;
  doctorId: string;
  doctorName: string;
  appointmentTypeName: string | null;
  chiefComplaints: string | null;
  followUpDate: string | null;
  remarks: string | null;
  seriesId: string | null;
  sessionNumber: number | null;
  totalSessions: number | null;
  sameDayBookingCount: number;
  sameDaySlots: string[];
}

export interface TherapyDayMatrix {
  date: string;
  branchId: string | null;
  isDayActive: boolean;
  config: EffectiveTherapyConfig;
  stations: TherapyStationMeta[];
  slots: Array<
    GeneratedTherapySlot & {
      cells: Array<{
        stationNumber: number;
        booking: TherapyMatrixBooking | null;
      }>;
      bookedCount: number;
      openCount: number;
    }
  >;
  unalignedBookings: TherapyMatrixBooking[];
  stats: {
    totalSlots: number;
    stationCount: number;
    totalCapacity: number;
    totalBooked: number;
    totalAvailable: number;
    unalignedCount: number;
  };
}

function buildStations(stationCount: number, labels: string[]): TherapyStationMeta[] {
  const result: TherapyStationMeta[] = [];
  for (let i = 1; i <= stationCount; i++) {
    const code = `S${i}`;
    const custom = labels[i - 1]?.trim();
    result.push({
      stationNumber: i,
      code,
      label: custom || code,
    });
  }
  return result;
}

const ACTIVE_STATUSES = ["pending_approval", "scheduled", "arrived", "in_consultation"] as const;

export interface TherapyBranchMatrix {
  branchId: string;
  branchName: string;
  branchCode: string;
  matrix: TherapyDayMatrix;
}

export class TherapySlotService {
  static async getEffectiveConfig(
    organizationId: string,
    branchId?: string | null
  ): Promise<EffectiveTherapyConfig> {
    if (branchId) {
      const [branchCfg] = await db
        .select()
        .from(therapySlotConfigs)
        .where(
          and(
            eq(therapySlotConfigs.organizationId, organizationId),
            eq(therapySlotConfigs.branchId, branchId)
          )
        )
        .limit(1);

      if (branchCfg) {
        return {
          id: branchCfg.id,
          organizationId,
          branchId: branchCfg.branchId,
          source: "BRANCH",
          startTime: branchCfg.startTime,
          closingTime: branchCfg.closingTime,
          slotDurationMinutes: branchCfg.slotDurationMinutes,
          stationCount: branchCfg.stationCount,
          stationLabelsJson: branchCfg.stationLabelsJson ?? [],
          activeDaysJson: branchCfg.activeDaysJson ?? DEFAULT_THERAPY_SLOT_CONFIG.activeDaysJson,
          isActive: branchCfg.isActive,
        };
      }
    }

    const [orgCfg] = await db
      .select()
      .from(therapySlotConfigs)
      .where(
        and(
          eq(therapySlotConfigs.organizationId, organizationId),
          isNull(therapySlotConfigs.branchId)
        )
      )
      .limit(1);

    if (orgCfg) {
      return {
        id: orgCfg.id,
        organizationId,
        branchId: branchId ?? null,
        source: "ORG_DEFAULT",
        startTime: orgCfg.startTime,
        closingTime: orgCfg.closingTime,
        slotDurationMinutes: orgCfg.slotDurationMinutes,
        stationCount: orgCfg.stationCount,
        stationLabelsJson: orgCfg.stationLabelsJson ?? [],
        activeDaysJson: orgCfg.activeDaysJson ?? DEFAULT_THERAPY_SLOT_CONFIG.activeDaysJson,
        isActive: orgCfg.isActive,
      };
    }

    return {
      id: null,
      organizationId,
      branchId: branchId ?? null,
      source: "SYSTEM_DEFAULT",
      ...DEFAULT_THERAPY_SLOT_CONFIG,
    };
  }

  static async upsertConfig(
    organizationId: string,
    input: {
      branchId?: string | null;
      startTime: string;
      closingTime: string;
      slotDurationMinutes: number;
      stationCount: number;
      stationLabelsJson?: string[];
      activeDaysJson?: number[];
      isActive?: boolean;
      force?: boolean;
    }
  ): Promise<EffectiveTherapyConfig> {
    const branchId = input.branchId || null;
    const todayStr = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

    // Warn before reducing stationCount below active future bookings
    if (!input.force) {
      const conds = [
        eq(appointments.organizationId, organizationId),
        gte(appointments.appointmentDate, todayStr),
        inArray(appointments.status, [...ACTIVE_STATUSES]),
        gt(appointments.therapyStationNumber, input.stationCount),
      ];
      if (branchId) conds.push(eq(appointments.branchId, branchId));

      const [conflict] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(appointments)
        .where(and(...conds));

      if (conflict && conflict.count > 0) {
        throw new TherapySlotError(
          `There are ${conflict.count} upcoming therapy booking(s) assigned above station S${input.stationCount}. Existing bookings will stay visible in the overflow tray — confirm to proceed.`,
          409,
          "STATION_SHRINK_WARNING",
          { affectedBookings: conflict.count }
        );
      }
    }

    const existingRows = await db
      .select({ id: therapySlotConfigs.id })
      .from(therapySlotConfigs)
      .where(
        and(
          eq(therapySlotConfigs.organizationId, organizationId),
          branchId ? eq(therapySlotConfigs.branchId, branchId) : isNull(therapySlotConfigs.branchId)
        )
      )
      .limit(1);

    const payload = {
      startTime: input.startTime,
      closingTime: input.closingTime,
      slotDurationMinutes: input.slotDurationMinutes,
      stationCount: input.stationCount,
      stationLabelsJson: input.stationLabelsJson ?? [],
      activeDaysJson: input.activeDaysJson ?? DEFAULT_THERAPY_SLOT_CONFIG.activeDaysJson,
      isActive: input.isActive ?? true,
      updatedAt: new Date(),
    };

    let savedId: string;
    if (existingRows[0]) {
      const [updated] = await db
        .update(therapySlotConfigs)
        .set(payload)
        .where(
          and(
            eq(therapySlotConfigs.organizationId, organizationId),
            eq(therapySlotConfigs.id, existingRows[0].id)
          )
        )
        .returning({ id: therapySlotConfigs.id });
      savedId = updated.id;
    } else {
      const [inserted] = await db
        .insert(therapySlotConfigs)
        .values({
          organizationId,
          branchId,
          ...payload,
        })
        .returning({ id: therapySlotConfigs.id });
      savedId = inserted.id;
    }

    return {
      id: savedId,
      organizationId,
      branchId,
      source: branchId ? "BRANCH" : "ORG_DEFAULT",
      ...payload,
    };
  }

  static async expandStations(
    organizationId: string,
    branchId: string | null | undefined,
    delta = 1
  ): Promise<EffectiveTherapyConfig> {
    const current = await this.getEffectiveConfig(organizationId, branchId);
    const nextCount = Math.min(24, current.stationCount + Math.max(1, delta));
    if (nextCount === current.stationCount) {
      throw new TherapySlotError("Maximum limit of 24 therapy stations reached.", 400, "MAX_STATIONS_REACHED");
    }
    return this.upsertConfig(organizationId, {
      branchId: branchId || null,
      startTime: current.startTime,
      closingTime: current.closingTime,
      slotDurationMinutes: current.slotDurationMinutes,
      stationCount: nextCount,
      stationLabelsJson: current.stationLabelsJson,
      activeDaysJson: current.activeDaysJson,
      isActive: current.isActive,
      force: true,
    });
  }

  static async getDayMatrix(
    organizationId: string,
    branchId: string | null | undefined,
    dateStr: string
  ): Promise<TherapyDayMatrix> {
    const config = await this.getEffectiveConfig(organizationId, branchId);
    const [yr, mo, dy] = dateStr.split("-").map(Number);
    const dayOfWeek = new Date(Date.UTC(yr, (mo || 1) - 1, dy || 1)).getUTCDay();
    const isDayActive = (config.activeDaysJson ?? [0, 1, 2, 3, 4, 5, 6]).includes(dayOfWeek);
    const generatedSlots = isDayActive
      ? generateTherapyTimeSlots(
          config.startTime,
          config.closingTime,
          config.slotDurationMinutes
        )
      : [];

    const conditions = [
      eq(appointments.organizationId, organizationId),
      eq(appointments.appointmentDate, dateStr),
      sql`${appointments.status} != 'cancelled'`,
      or(
        isNotNull(appointments.therapyStationNumber),
        isNotNull(appointments.seriesId),
        ilike(appointments.department, "%therapy%"),
        inArray(appointmentTypes.category, ["THERAPY", "REHABILITATION"])
      ),
    ];
    if (branchId) {
      conditions.push(eq(appointments.branchId, branchId));
    }

    const rows = await db
      .select({
        id: appointments.id,
        tokenNumber: appointments.tokenNumber,
        appointmentDate: appointments.appointmentDate,
        timeSlot: appointments.timeSlot,
        therapySlotEndTime: appointments.therapySlotEndTime,
        therapyStationNumber: appointments.therapyStationNumber,
        therapyFollowUpDate: appointments.therapyFollowUpDate,
        therapyRemarks: appointments.therapyRemarks,
        status: appointments.status,
        visitType: appointments.visitType,
        patientId: appointments.patientId,
        patientName: patients.fullName,
        patientUhid: patients.uhid,
        patientPhone: patients.phone,
        doctorId: appointments.doctorId,
        doctorName: doctors.fullName,
        appointmentTypeName: appointmentTypes.name,
        chiefComplaints: appointments.chiefComplaints,
        seriesId: appointments.seriesId,
        sessionNumber: appointments.sessionNumber,
        totalSessions: appointments.totalSessions,
      })
      .from(appointments)
      .leftJoin(patients, eq(appointments.patientId, patients.id))
      .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
      .leftJoin(appointmentTypes, eq(appointments.appointmentTypeId, appointmentTypes.id))
      .where(and(...conditions))
      .orderBy(asc(appointments.timeSlot), asc(appointments.therapyStationNumber));

    // Count same-day therapy sessions per patient (e.g. Patient A at 9:40 and 5:30)
    const patientDaySlots = new Map<string, string[]>();
    for (const r of rows) {
      const existing = patientDaySlots.get(r.patientId) || [];
      existing.push(r.timeSlot);
      patientDaySlots.set(r.patientId, existing);
    }

    const bookings: TherapyMatrixBooking[] = rows.map((r) => {
      const daySlots = patientDaySlots.get(r.patientId) || [r.timeSlot];
      return {
        id: r.id,
        tokenNumber: r.tokenNumber,
        appointmentDate: r.appointmentDate,
        timeSlot: r.timeSlot,
        endTime:
          r.therapySlotEndTime ||
          minutesToTime(timeToMinutes(r.timeSlot) + config.slotDurationMinutes),
        stationNumber: r.therapyStationNumber,
        status: r.status,
        visitType: r.visitType,
        patientId: r.patientId,
        patientName: r.patientName || "Patient",
        patientUhid: r.patientUhid || "",
        patientPhone: r.patientPhone || "",
        doctorId: r.doctorId,
        doctorName: r.doctorName || "Staff",
        appointmentTypeName: r.appointmentTypeName || null,
        chiefComplaints: r.chiefComplaints || null,
        followUpDate: r.therapyFollowUpDate || null,
        remarks: r.therapyRemarks || null,
        seriesId: r.seriesId || null,
        sessionNumber: r.sessionNumber ?? null,
        totalSessions: r.totalSessions ?? null,
        sameDayBookingCount: daySlots.length,
        sameDaySlots: daySlots,
      };
    });

    const maxBookedStation = bookings.reduce(
      (max, b) => (b.stationNumber && b.stationNumber > max ? b.stationNumber : max),
      0
    );
    const displayStationCount = Math.max(config.stationCount, maxBookedStation);
    const stations = buildStations(displayStationCount, config.stationLabelsJson);

    const placedIds = new Set<string>();

    // First pass: place bookings with explicit stationNumber on their exact slot
    const slots = generatedSlots.map((slot) => {
      const cells = stations.map((st) => {
        const booking =
          bookings.find(
            (b) =>
              b.timeSlot === slot.startTime &&
              b.stationNumber === st.stationNumber &&
              !placedIds.has(b.id)
          ) || null;
        if (booking) placedIds.add(booking.id);
        return {
          stationNumber: st.stationNumber,
          booking,
        };
      });
      return {
        ...slot,
        cells,
        bookedCount: 0,
        openCount: 0,
      };
    });

    // Second pass: auto-place legacy Therapy Plan bookings (without explicit stationNumber)
    // into their matching time slot's (or closest slot's) first open station
    for (const slot of slots) {
      const slotStartMin = timeToMinutes(slot.startTime);
      const slotEndMin = timeToMinutes(slot.endTime);
      for (const cell of slot.cells) {
        if (cell.booking) continue;
        const legacy = bookings.find((b) => {
          if (placedIds.has(b.id) || b.stationNumber !== null) return false;
          const bMin = timeToMinutes(b.timeSlot);
          return b.timeSlot === slot.startTime || (bMin >= slotStartMin && bMin < slotEndMin);
        });
        if (legacy) {
          placedIds.add(legacy.id);
          cell.booking = { ...legacy, stationNumber: cell.stationNumber };
        }
      }
      const bookedCount = slot.cells.filter((c) => Boolean(c.booking)).length;
      slot.bookedCount = bookedCount;
      slot.openCount = Math.max(0, config.stationCount - bookedCount);
    }

    const unalignedBookings = bookings.filter((b) => !placedIds.has(b.id));

    const totalCapacity = generatedSlots.length * config.stationCount;
    const totalBooked = bookings.length;

    return {
      date: dateStr,
      branchId: branchId || null,
      isDayActive,
      config,
      stations,
      slots,
      unalignedBookings,
      stats: {
        totalSlots: generatedSlots.length,
        stationCount: config.stationCount,
        totalCapacity,
        totalBooked,
        totalAvailable: Math.max(0, totalCapacity - (totalBooked - unalignedBookings.length)),
        unalignedCount: unalignedBookings.length,
      },
    };
  }

  /**
   * Returns separate per-branch matrices when "All Centres" view is active.
   */
  static async getMultiBranchMatrices(
    organizationId: string,
    allowedBranchIds: string[] | undefined,
    dateStr: string
  ): Promise<TherapyBranchMatrix[]> {
    const conds = [
      eq(branches.organizationId, organizationId),
      eq(branches.isActive, true),
    ];
    if (allowedBranchIds && allowedBranchIds.length > 0) {
      conds.push(inArray(branches.id, allowedBranchIds));
    }

    const branchRows = await db
      .select({
        id: branches.id,
        name: branches.name,
        branchCode: branches.branchCode,
      })
      .from(branches)
      .where(and(...conds))
      .orderBy(asc(branches.createdAt));

    const results = await Promise.all(
      branchRows.map(async (b) => ({
        branchId: b.id,
        branchName: b.name,
        branchCode: b.branchCode,
        matrix: await this.getDayMatrix(organizationId, b.id, dateStr),
      }))
    );

    return results;
  }

  /**
   * Atomically books 1 (single-day) or 2..30 (multi-day Care Plan) therapy station sessions.
   * Uses a Postgres advisory lock scoped to org + branch so parallel station assignment never collides.
   */
  static async bookTherapySessions(
    organizationId: string,
    actorUserId: string,
    input: {
      branchId: string;
      patientId: string;
      doctorId?: string | null;
      appointmentTypeId?: string | null;
      sessions: Array<{
        appointmentDate: string;
        timeSlot: string;
        stationNumber?: number | null;
      }>;
      visitType?: "ON_CENTRE" | "TELECOMMUNICATION";
      isWalkIn?: boolean;
      bookingChannel?:
        | "WEB"
        | "WHATSAPP"
        | "PHONE_IVR"
        | "WEBSITE"
        | "WALK_IN"
        | "GOOGLE"
        | "JUSTDIAL"
        | "SOCIAL_MEDIA"
        | "VOICE_DOGRAH";
      chiefComplaints?: string | null;
      followUpDate?: string | null;
      remarks?: string | null;
      planName?: string | null;
      feePerSession?: number;
      /** Books the sessions of a therapy plan that a doctor prescribed. */
      carePlanId?: string | null;
      /** Branches whose plans this person may use, null for all. */
      planBranchLimit?: string[] | null;
    }
  ) {
    const config = await this.getEffectiveConfig(organizationId, input.branchId);

    // Resolve supervising doctor (optional from UI; auto-pick first active doctor in clinic if omitted)
    let resolvedDoctorId = input.doctorId || null;
    if (!resolvedDoctorId) {
      const [fallbackDoc] = await db
        .select({ id: doctors.id })
        .from(doctors)
        .where(and(eq(doctors.organizationId, organizationId), eq(doctors.isActive, true)))
        .limit(1);
      if (!fallbackDoc) {
        throw new TherapySlotError("No active supervising practitioner found for this clinic.", 400, "DOCTOR_REQUIRED");
      }
      resolvedDoctorId = fallbackDoc.id;
    }

    return db.transaction(async (tx) => {
      // Lock per org+branch to make station auto-assignment & token numbering race-free
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`therapy:${organizationId}:${input.branchId}`}))`
      );

      // Verify patient belongs to org
      const [pat] = await tx
        .select({ id: patients.id })
        .from(patients)
        .where(and(eq(patients.organizationId, organizationId), eq(patients.id, input.patientId)))
        .limit(1);
      if (!pat) {
        throw new TherapySlotError("Patient not found in this clinic.", 404, "PATIENT_NOT_FOUND");
      }

      // Reject exact duplicate (date, timeSlot) entries in the same submission
      const seenPayloadSlots = new Set<string>();
      for (const s of input.sessions) {
        const key = `${s.appointmentDate}::${s.timeSlot}`;
        if (seenPayloadSlots.has(key)) {
          throw new TherapySlotError(
            `Duplicate therapy slot selected for ${s.appointmentDate} at ${s.timeSlot}. Choose different timings for multiple same-day sessions.`,
            400,
            "DUPLICATE_SESSION_SLOT"
          );
        }
        seenPayloadSlots.add(key);
      }

      const prescribed = input.carePlanId
        ? await TherapyOrderService.lockForBooking(
            tx,
            organizationId,
            input.carePlanId,
            input.patientId,
            input.planBranchLimit ?? null
          )
        : null;
      // The doctor who prescribed the therapy supervises it, unless another one was chosen.
      if (prescribed && !input.doctorId) resolvedDoctorId = prescribed.plan.doctorId;
      const firstNumber = (prescribed?.lastSession ?? 0) + 1;
      const totalSessions = Math.max(
        prescribed?.plan.totalSessions ?? 0,
        (prescribed?.booked ?? 0) + input.sessions.length
      );

      // Create Care Plan automatically when booking >= 2 sessions
      let seriesId: string | null = prescribed?.plan.id ?? null;
      const isMultiSession = input.sessions.length > 1;
      const uniqueDates = new Set(input.sessions.map((s) => s.appointmentDate));
      const isSameDayMulti = isMultiSession && uniqueDates.size === 1;
      if (prescribed) {
        const { plan } = prescribed;
        const dates = input.sessions.map((s) => s.appointmentDate);
        const known = (date: string | null) => (date ? [date] : []);
        await tx
          .update(carePlans)
          .set({
            status: "ACTIVE",
            branchId: plan.branchId ?? input.branchId,
            totalSessions,
            startDate: [...known(plan.startDate), ...dates].sort()[0],
            endDate: [...known(plan.endDate), ...dates].sort().at(-1),
            recurrencePattern: plan.recurrencePattern ?? "CUSTOM_DATES",
            updatedAt: new Date(),
          })
          .where(and(eq(carePlans.organizationId, organizationId), eq(carePlans.id, plan.id)));
        await tx
          .update(appointments)
          .set({ totalSessions })
          .where(
            and(eq(appointments.organizationId, organizationId), eq(appointments.seriesId, plan.id))
          );
      } else if (isMultiSession) {
        const sortedDates = input.sessions.map((s) => s.appointmentDate).sort();
        const [plan] = await tx
          .insert(carePlans)
          .values({
            organizationId,
            branchId: input.branchId,
            patientId: input.patientId,
            doctorId: resolvedDoctorId!,
            appointmentTypeId: input.appointmentTypeId || null,
            department: "Vision Therapy",
            planName:
              input.planName?.trim() ||
              (isSameDayMulti ? "Same-Day Therapy Sessions" : "Therapy Station Plan"),
            notes: input.remarks?.trim() || null,
            status: "ACTIVE",
            totalSessions: input.sessions.length,
            startDate: sortedDates[0],
            endDate: sortedDates[sortedDates.length - 1],
            recurrencePattern: "CUSTOM_DATES",
            packagePrice: String((input.feePerSession || 0) * input.sessions.length),
            source: "DIRECT",
            createdByUserId: actorUserId,
          })
          .returning({ id: carePlans.id });
        seriesId = plan.id;
      }

      const created: Array<typeof appointments.$inferSelect> = [];
      const isWalkInBooking = Boolean(input.isWalkIn) || input.bookingChannel === "WALK_IN";
      const resolvedChannel = isWalkInBooking
        ? "WALK_IN"
        : input.bookingChannel || "WEB";

      for (let idx = 0; idx < input.sessions.length; idx++) {
        const sess = input.sessions[idx];
        const slotEnd = minutesToTime(timeToMinutes(sess.timeSlot) + config.slotDurationMinutes);

        // Guard exact same-slot duplicate for this patient, while ALLOWING other slots on the same day
        const [sameSlotExisting] = await tx
          .select({ id: appointments.id, station: appointments.therapyStationNumber })
          .from(appointments)
          .where(
            and(
              eq(appointments.organizationId, organizationId),
              eq(appointments.branchId, input.branchId),
              eq(appointments.patientId, input.patientId),
              eq(appointments.appointmentDate, sess.appointmentDate),
              eq(appointments.timeSlot, sess.timeSlot),
              inArray(appointments.status, [...ACTIVE_STATUSES])
            )
          )
          .limit(1);
        if (sameSlotExisting) {
          throw new TherapySlotError(
            `This patient already has a therapy session booked on ${sess.appointmentDate} at ${sess.timeSlot}${sameSlotExisting.station ? ` (S${sameSlotExisting.station})` : ""}. Please pick a different time slot.`,
            409,
            "PATIENT_ALREADY_IN_SLOT"
          );
        }

        // Fetch already-occupied stations for (org, branch, date, timeSlot)
        const occupiedRows = await tx
          .select({ station: appointments.therapyStationNumber })
          .from(appointments)
          .where(
            and(
              eq(appointments.organizationId, organizationId),
              eq(appointments.branchId, input.branchId),
              eq(appointments.appointmentDate, sess.appointmentDate),
              eq(appointments.timeSlot, sess.timeSlot),
              inArray(appointments.status, [...ACTIVE_STATUSES]),
              isNotNull(appointments.therapyStationNumber)
            )
          );
        const occupied = new Set(occupiedRows.map((r) => r.station).filter((n): n is number => n !== null));

        let stationNumber = sess.stationNumber ?? null;
        if (stationNumber) {
          if (occupied.has(stationNumber)) {
            throw new TherapySlotError(
              `Station S${stationNumber} on ${sess.appointmentDate} at ${sess.timeSlot} is already booked.`,
              409,
              "STATION_OCCUPIED"
            );
          }
        } else {
          // Auto-assign lowest open station from 1..stationCount
          for (let s = 1; s <= config.stationCount; s++) {
            if (!occupied.has(s)) {
              stationNumber = s;
              break;
            }
          }
          if (!stationNumber) {
            throw new TherapySlotError(
              `All ${config.stationCount} therapy stations on ${sess.appointmentDate} at ${sess.timeSlot} are full. Expand stations (+) or pick another time.`,
              409,
              "STATION_FULL"
            );
          }
        }

        // Next token number for (org, date)
        const [maxTok] = await tx
          .select({ maxToken: sql<number>`COALESCE(MAX(${appointments.tokenNumber}), 0)::int` })
          .from(appointments)
          .where(
            and(
              eq(appointments.organizationId, organizationId),
              eq(appointments.appointmentDate, sess.appointmentDate)
            )
          );
        const nextToken = (maxTok?.maxToken || 0) + 1;

        const [appt] = await tx
          .insert(appointments)
          .values({
            organizationId,
            branchId: input.branchId,
            appointmentTypeId: input.appointmentTypeId || null,
            patientId: input.patientId,
            doctorId: resolvedDoctorId!,
            department: "Vision Therapy",
            tokenNumber: nextToken,
            appointmentDate: sess.appointmentDate,
            timeSlot: sess.timeSlot,
            durationMinutes: config.slotDurationMinutes,
            therapyStationNumber: stationNumber,
            therapySlotEndTime: slotEnd,
            therapyFollowUpDate: input.followUpDate?.trim() || null,
            therapyRemarks: input.remarks?.trim() || null,
            source: "WEB",
            visitType: input.visitType || "ON_CENTRE",
            bookingChannel: resolvedChannel,
            priority: isWalkInBooking ? "urgent" : "normal",
            status: "scheduled",
            approvalStatus: "NOT_REQUIRED",
            chiefComplaints: input.chiefComplaints?.trim() || null,
            seriesId,
            sessionNumber: seriesId ? firstNumber + idx : null,
            totalSessions: seriesId ? totalSessions : null,
            consultationFee: String(input.feePerSession ?? 0),
          })
          .returning();

        created.push(appt);
      }

      if (prescribed) {
        await TherapyOrderService.refreshPlans(tx, organizationId, [prescribed.plan.id]);
      }
      return { appointments: created, carePlanId: seriesId };
    });
  }

  /**
   * Atomically moves, postpones, or edits an existing therapy station booking
   * (drag-and-drop across rows/columns OR inline Edit / Postpone modal).
   */
  static async updateTherapyBooking(
    organizationId: string,
    input: {
      appointmentId: string;
      allowedBranchIds?: string[];
      appointmentDate?: string;
      timeSlot?: string;
      stationNumber?: number | null;
      followUpDate?: string | null;
      remarks?: string | null;
    }
  ) {
    return db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(appointments)
        .where(
          and(
            eq(appointments.organizationId, organizationId),
            eq(appointments.id, input.appointmentId)
          )
        )
        .limit(1);

      if (!existing) {
        throw new TherapySlotError("Therapy booking not found.", 404, "BOOKING_NOT_FOUND");
      }
      if (
        input.allowedBranchIds &&
        (!existing.branchId || !input.allowedBranchIds.includes(existing.branchId))
      ) {
        throw new TherapySlotError(
          "Forbidden: You do not have access to modify bookings in this branch.",
          403,
          "BRANCH_FORBIDDEN"
        );
      }
      if (existing.status === "cancelled") {
        throw new TherapySlotError(
          "Cancelled bookings cannot be moved or edited.",
          400,
          "BOOKING_CANCELLED"
        );
      }

      const branchId = existing.branchId;
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`therapy:${organizationId}:${branchId ?? "org"}`}))`
      );

      const config = await this.getEffectiveConfig(organizationId, branchId);
      const nextDate = input.appointmentDate ?? existing.appointmentDate;
      const nextSlot = input.timeSlot ?? existing.timeSlot;
      const nextStation =
        input.stationNumber !== undefined ? input.stationNumber : existing.therapyStationNumber;
      const nextEnd = minutesToTime(timeToMinutes(nextSlot) + config.slotDurationMinutes);

      // Guard exact same-slot duplicate for the same patient when date or time changes
      if (nextDate !== existing.appointmentDate || nextSlot !== existing.timeSlot) {
        const [dupPatientSlot] = await tx
          .select({ id: appointments.id, station: appointments.therapyStationNumber })
          .from(appointments)
          .where(
            and(
              eq(appointments.organizationId, organizationId),
              branchId ? eq(appointments.branchId, branchId) : isNull(appointments.branchId),
              eq(appointments.patientId, existing.patientId),
              eq(appointments.appointmentDate, nextDate),
              eq(appointments.timeSlot, nextSlot),
              inArray(appointments.status, [...ACTIVE_STATUSES]),
              sql`${appointments.id} != ${existing.id}`
            )
          )
          .limit(1);

        if (dupPatientSlot) {
          throw new TherapySlotError(
            `This patient already has another therapy session on ${nextDate} at ${nextSlot}${dupPatientSlot.station ? ` (S${dupPatientSlot.station})` : ""}.`,
            409,
            "PATIENT_ALREADY_IN_SLOT"
          );
        }
      }

      // Check target station occupancy (ignoring this booking itself)
      let resolvedStation = nextStation;
      if (resolvedStation !== null && resolvedStation !== undefined) {
        const [occupied] = await tx
          .select({ id: appointments.id })
          .from(appointments)
          .where(
            and(
              eq(appointments.organizationId, organizationId),
              branchId ? eq(appointments.branchId, branchId) : isNull(appointments.branchId),
              eq(appointments.appointmentDate, nextDate),
              eq(appointments.timeSlot, nextSlot),
              eq(appointments.therapyStationNumber, resolvedStation),
              inArray(appointments.status, [...ACTIVE_STATUSES]),
              sql`${appointments.id} != ${existing.id}`
            )
          )
          .limit(1);

        if (occupied) {
          throw new TherapySlotError(
            `Station S${resolvedStation} on ${nextDate} at ${nextSlot} is already occupied.`,
            409,
            "STATION_OCCUPIED"
          );
        }
      } else {
        // Auto-assign first free station on target slot
        const occRows = await tx
          .select({ station: appointments.therapyStationNumber })
          .from(appointments)
          .where(
            and(
              eq(appointments.organizationId, organizationId),
              branchId ? eq(appointments.branchId, branchId) : isNull(appointments.branchId),
              eq(appointments.appointmentDate, nextDate),
              eq(appointments.timeSlot, nextSlot),
              inArray(appointments.status, [...ACTIVE_STATUSES]),
              isNotNull(appointments.therapyStationNumber),
              sql`${appointments.id} != ${existing.id}`
            )
          );
        const occSet = new Set(occRows.map((r) => r.station).filter((n): n is number => n !== null));
        resolvedStation = null;
        for (let s = 1; s <= config.stationCount; s++) {
          if (!occSet.has(s)) {
            resolvedStation = s;
            break;
          }
        }
        if (!resolvedStation) {
          throw new TherapySlotError(
            `All ${config.stationCount} stations on ${nextDate} at ${nextSlot} are full.`,
            409,
            "STATION_FULL"
          );
        }
      }

      const [updated] = await tx
        .update(appointments)
        .set({
          appointmentDate: nextDate,
          timeSlot: nextSlot,
          therapySlotEndTime: nextEnd,
          therapyStationNumber: resolvedStation,
          durationMinutes: config.slotDurationMinutes,
          therapyFollowUpDate:
            input.followUpDate !== undefined ? input.followUpDate || null : existing.therapyFollowUpDate,
          therapyRemarks:
            input.remarks !== undefined ? input.remarks || null : existing.therapyRemarks,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(appointments.organizationId, organizationId),
            eq(appointments.id, existing.id)
          )
        )
        .returning();

      return updated;
    });
  }
}
