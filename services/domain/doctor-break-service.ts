import "server-only";
import { and, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { appointments } from "@/db/schema/appointments";
import { auditLogs } from "@/db/schema/audit";
import { branches } from "@/db/schema/branches";
import { doctors } from "@/db/schema/doctors";
import { patients } from "@/db/schema/patients";
import { doctorSlotBlocks } from "@/db/schema/schedules";
import type { DoctorBreak } from "@/lib/doctor-breaks";
import type { ClinicRole } from "@/lib/auth-permissions";
import { AppointmentDomainService, localToUtc } from "./appointment-service";
import {
  ScheduleService,
  ScheduleValidationError,
  type ConflictingAppointment,
} from "./schedule-service";

const DAY_MS = 86_400_000;

const nextDay = (date: string) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);

function localStamp(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  })
    .format(date)
    .replace(" ", "T");
}

export interface PlanBreakInput {
  doctorIds: string[];
  branchId: string | null;
  startDate: string;
  endDate: string;
  /** Both missing means full days. */
  startTime: string | null;
  endTime: string | null;
  reason: string;
  dryRun: boolean;
  notifyPatients: boolean;
}

export class DoctorBreakService {
  /** Breaks that touch the given clinic days. */
  static async list(
    organizationId: string,
    options: { from: string; to: string; branchIds: string[] | null }
  ): Promise<DoctorBreak[]> {
    const timeZone = await AppointmentDomainService.getClinicTimeZone(organizationId);
    const rows = await db
      .select({
        id: doctorSlotBlocks.id,
        doctorId: doctorSlotBlocks.doctorId,
        doctorName: doctors.fullName,
        branchId: doctorSlotBlocks.branchId,
        startAt: doctorSlotBlocks.startAt,
        endAt: doctorSlotBlocks.endAt,
        reason: doctorSlotBlocks.reason,
      })
      .from(doctorSlotBlocks)
      .innerJoin(doctors, eq(doctors.id, doctorSlotBlocks.doctorId))
      .where(
        and(
          eq(doctorSlotBlocks.organizationId, organizationId),
          lt(doctorSlotBlocks.startAt, localToUtc(nextDay(options.to), "00:00", timeZone)),
          gt(doctorSlotBlocks.endAt, localToUtc(options.from, "00:00", timeZone)),
          options.branchIds
            ? or(isNull(doctorSlotBlocks.branchId), inArray(doctorSlotBlocks.branchId, options.branchIds))
            : undefined
        )
      )
      .orderBy(doctorSlotBlocks.startAt)
      .limit(1000);
    return rows.map(({ startAt, endAt, reason, ...row }) => ({
      ...row,
      startsAt: localStamp(startAt, timeZone),
      endsAt: localStamp(endAt, timeZone),
      reason: reason || "Unavailable",
    }));
  }

  /**
   * Blocks the same hours on every chosen day for every chosen doctor. With `dryRun` it only
   * reports the appointments that are already booked in that time.
   */
  static async plan(
    organizationId: string,
    input: PlanBreakInput,
    actor: { userId: string; role: ClinicRole; userEmail?: string }
  ): Promise<{ conflicts: ConflictingAppointment[]; created: number }> {
    const timeZone = await AppointmentDomainService.getClinicTimeZone(organizationId);
    const windows: Array<{ startAt: Date; endAt: Date }> = [];
    if (input.startTime && input.endTime) {
      for (let day = input.startDate; day <= input.endDate; day = nextDay(day)) {
        windows.push({
          startAt: localToUtc(day, input.startTime, timeZone),
          endAt: localToUtc(day, input.endTime, timeZone),
        });
      }
    } else {
      windows.push({
        startAt: localToUtc(input.startDate, "00:00", timeZone),
        endAt: localToUtc(nextDay(input.endDate), "00:00", timeZone),
      });
    }
    const first = windows[0].startAt;
    const last = windows[windows.length - 1].endAt;

    const doctorRows = await db
      .select({ id: doctors.id, fullName: doctors.fullName })
      .from(doctors)
      .where(and(eq(doctors.organizationId, organizationId), inArray(doctors.id, input.doctorIds)));
    if (doctorRows.length !== new Set(input.doctorIds).size) {
      throw new ScheduleValidationError("Doctor does not belong to this clinic.");
    }
    if (input.branchId) {
      const [branch] = await db
        .select({ id: branches.id })
        .from(branches)
        .where(and(eq(branches.organizationId, organizationId), eq(branches.id, input.branchId)))
        .limit(1);
      if (!branch) throw new ScheduleValidationError("Branch does not belong to this clinic.");
    }

    const slotEnd = sql<Date>`COALESCE(${appointments.slotEnd}, ${appointments.slotStart} + INTERVAL '15 minutes')`;
    const booked = await db
      .select({
        appointmentId: appointments.id,
        patientId: appointments.patientId,
        patientName: patients.fullName,
        patientPhone: patients.phoneE164,
        doctorId: appointments.doctorId,
        branchId: appointments.branchId,
        slotStart: appointments.slotStart,
        slotEnd: slotEnd.mapWith(appointments.slotEnd),
        appointmentDate: appointments.appointmentDate,
        timeSlot: appointments.timeSlot,
      })
      .from(appointments)
      .innerJoin(patients, eq(patients.id, appointments.patientId))
      .where(
        and(
          eq(appointments.organizationId, organizationId),
          inArray(appointments.doctorId, input.doctorIds),
          inArray(appointments.status, ["pending_approval", "scheduled", "arrived", "in_consultation"]),
          lt(appointments.slotStart, last),
          gt(slotEnd, first.toISOString()),
          input.branchId ? eq(appointments.branchId, input.branchId) : undefined
        )
      )
      .orderBy(appointments.slotStart);
    const conflicts: ConflictingAppointment[] = booked.filter(
      (a) =>
        a.slotStart &&
        a.slotEnd &&
        windows.some((w) => a.slotStart! < w.endAt && new Date(a.slotEnd!) > w.startAt)
    );

    if (input.dryRun) return { conflicts, created: 0 };

    const created = await db.transaction(async (tx) => {
      // A second click must not add the same break twice.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`breaks:${organizationId}`}))`);
      const present = await tx
        .select({
          doctorId: doctorSlotBlocks.doctorId,
          startAt: doctorSlotBlocks.startAt,
          endAt: doctorSlotBlocks.endAt,
        })
        .from(doctorSlotBlocks)
        .where(
          and(
            eq(doctorSlotBlocks.organizationId, organizationId),
            inArray(doctorSlotBlocks.doctorId, input.doctorIds),
            lt(doctorSlotBlocks.startAt, last),
            gt(doctorSlotBlocks.endAt, first),
            input.branchId
              ? eq(doctorSlotBlocks.branchId, input.branchId)
              : isNull(doctorSlotBlocks.branchId)
          )
        );
      const key = (doctorId: string, w: { startAt: Date; endAt: Date }) =>
        `${doctorId}|${w.startAt.getTime()}|${w.endAt.getTime()}`;
      const known = new Set(present.map((row) => key(row.doctorId, row)));
      const rows = doctorRows
        .flatMap((doctor) => windows.map((w) => ({ doctorId: doctor.id, ...w })))
        .filter((row) => !known.has(key(row.doctorId, row)));
      if (rows.length === 0) return 0;

      await tx.insert(doctorSlotBlocks).values(
        rows.map((row) => ({
          ...row,
          organizationId,
          branchId: input.branchId,
          reason: input.reason,
          createdVia: "WEB" as const,
          createdByUserId: actor.userId,
        }))
      );
      if (input.notifyPatients) {
        await ScheduleService.askPatientsToRebook(tx, organizationId, conflicts, {
          doctorNames: new Map(doctorRows.map((d) => [d.id, d.fullName])),
          branchId: input.branchId,
          reason: input.reason,
        });
      }
      await tx.insert(auditLogs).values({
        organizationId,
        branchId: input.branchId,
        actorUserId: actor.userId,
        userEmail: actor.userEmail || "staff@clinic.local",
        userRole: actor.role,
        action: "DOCTOR_BREAK_ADDED",
        module: "appointments",
        entityType: "doctor",
        entityId: input.doctorIds.join(","),
        newData: {
          startDate: input.startDate,
          endDate: input.endDate,
          startTime: input.startTime,
          endTime: input.endTime,
          reason: input.reason,
          bookedAppointments: conflicts.length,
        },
      });
      return rows.length;
    });
    return { conflicts, created };
  }
}
