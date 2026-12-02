import "dotenv/config";
import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import crypto from "node:crypto";
import { eq, and, desc } from "drizzle-orm";
import { db } from "../lib/drizzle";
import {
  organizations,
  clinicProfiles,
  patients,
  webhookOutbox,
  auditLogs,
  user,
  member,
} from "../db/schema";
import { BranchService } from "../services/domain/branch-service";
import { DoctorService } from "../services/domain/doctor-service";
import { AppointmentTypeService } from "../services/domain/appointment-type-service";
import {
  ScheduleService,
  ScheduleValidationError,
} from "../services/domain/schedule-service";
import {
  AppointmentDomainService,
  SlotConflictError,
  SchedulingRuleError,
} from "../services/domain/appointment-service";
import {
  upsertMonthlyVisitCalendarSchema,
  createClinicHolidaySchema,
} from "../lib/validations/master-data";
import {
  branchInchargeRole,
  doctorRole,
  receptionistRole,
} from "../lib/auth-permissions";
import { auth } from "../lib/auth";
import {
  VISUAL_EYEZ_ORG_ID,
  DR_RAJEEV_DOCTOR_ID,
} from "../db/seed-visual-eyez";

function extractCookieHeader(headers: Headers): string {
  const setCookies =
    typeof (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie === "function"
      ? (headers as unknown as { getSetCookie: () => string[] }).getSetCookie()
      : [];
  if (setCookies.length > 0) {
    return setCookies.map((c) => c.split(";")[0]).join("; ");
  }
  const raw = headers.get("set-cookie");
  if (!raw) return "";
  return raw
    .split(/,(?=[^;]+=[^;]+)/)
    .map((c) => c.split(";")[0].trim())
    .join("; ");
}

function addDays(baseDateStr: string, days: number): string {
  const [y, m, d] = baseDateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().split("T")[0];
}

function getNextWeekday(baseDateStr: string, targetDow: number, minDaysAhead = 3): string {
  let candidate = addDays(baseDateStr, minDaysAhead);
  while (true) {
    const [y, m, d] = candidate.split("-").map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (dow === targetDow) return candidate;
    candidate = addDays(candidate, 1);
  }
}

describe("Phase 2: Branch-Aware Scheduling Engine, Monthly Visit Calendars & Holiday Closures", () => {
  let orgId: string;
  let noidaId: string;
  let lajpatId: string;
  let patnaId: string;

  let rajeevId: string;
  let manishId: string;
  let kartikId: string;
  let sumonId: string;

  let patientId: string;
  let existingPatientId: string;

  let sclTypeId: string;
  let vtTypeId: string;
  let prosthesisTypeId: string;
  let outstationTypeId: string;
  let lowVisionTypeId: string;

  let actorOwnerId: string;
  let actorReceptionistId: string;
  let actorInchargeId: string;

  const createdUserIds: string[] = [];
  const fixedNow = new Date("2026-12-02T04:00:00.000Z"); // 09:30 AM IST on 2026-12-02 (Wednesday)

  before(async () => {
    const ts = Date.now();
    const [uOwner] = await db
      .insert(user)
      .values({ name: "P2 Owner", email: `p2-owner-${ts}@phase2.test`, emailVerified: true })
      .returning();
    actorOwnerId = uOwner.id;
    createdUserIds.push(uOwner.id);

    const [uRec] = await db
      .insert(user)
      .values({ name: "P2 Receptionist", email: `p2-rec-${ts}@phase2.test`, emailVerified: true })
      .returning();
    actorReceptionistId = uRec.id;
    createdUserIds.push(uRec.id);

    const [uIncharge] = await db
      .insert(user)
      .values({ name: "P2 Incharge", email: `p2-inc-${ts}@phase2.test`, emailVerified: true })
      .returning();
    actorInchargeId = uIncharge.id;
    createdUserIds.push(uIncharge.id);

    const [org] = await db
      .insert(organizations)
      .values({ name: "Phase 2 Test Clinic", slug: `p2-clinic-${ts}`, isActive: true })
      .returning();
    orgId = org.id;

    await db.insert(clinicProfiles).values({
      organizationId: orgId,
      timezone: "Asia/Kolkata",
      defaultSlotMinutes: 15,
    });

    const noida = await BranchService.createBranch(orgId, {
      name: "Noida HQ",
      branchCode: "NOIDA",
      branchType: "PRIMARY",
      isPrimary: true,
      addressLine1: "Sec 18",
      city: "Noida",
      pincode: "201301",
      phone: "+911204730505",
      advanceBookingWindowDays: 30,
    });
    noidaId = noida.id;

    const lajpat = await BranchService.createBranch(orgId, {
      name: "Lajpat Nagar",
      branchCode: "LAJPAT",
      branchType: "PRIMARY",
      addressLine1: "Lajpat II",
      city: "New Delhi",
      pincode: "110024",
      phone: "+919205240505",
      advanceBookingWindowDays: 30,
    });
    lajpatId = lajpat.id;

    const patna = await BranchService.createBranch(orgId, {
      name: "Patna Outstation",
      branchCode: "PATNA",
      branchType: "OUTSTATION",
      addressLine1: "Boring Rd",
      city: "Patna",
      pincode: "800001",
      phone: "+918409984505",
      advanceBookingWindowDays: 21,
      visitsPerMonth: 2,
    });
    patnaId = patna.id;

    const rajeev = await DoctorService.createDoctor(orgId, {
      fullName: "Dr. Rajeev Prasad",
      specialty: "Low Vision & Prosthesis",
      primaryBranchId: noidaId,
      minAdvanceNoticeHours: 48,
      isVisitingConsultant: true,
      consultationFee: "1500.00",
    });
    rajeevId = rajeev.id;

    const manish = await DoctorService.createDoctor(orgId, {
      fullName: "Manish Bhagat",
      specialty: "Specialty CL & Myopia",
      primaryBranchId: lajpatId,
      blockedAppointmentTypeCodes: ["CUSTOM_OCULAR_PROSTHESIS", "OUTSTATION_CONSULT"],
      consultationFee: "1000.00",
    });
    manishId = manish.id;

    const kartik = await DoctorService.createDoctor(orgId, {
      fullName: "Kartik Varma",
      specialty: "Support Optometrist",
      primaryBranchId: noidaId,
      blockedAppointmentTypeCodes: [
        "NEURO_VISION_REHAB",
        "CUSTOM_OCULAR_PROSTHESIS",
        "LOW_VISION_REHAB",
        "OUTSTATION_CONSULT",
      ],
      consultationFee: "700.00",
    });
    kartikId = kartik.id;

    const sumon = await DoctorService.createDoctor(orgId, {
      fullName: "Sumon K. Sarkar",
      specialty: "Vision Therapy",
      primaryBranchId: noidaId,
      consultationFee: "800.00",
    });
    sumonId = sumon.id;

    // Matrix assignments
    await DoctorService.upsertBranchAssignment(orgId, {
      doctorId: rajeevId,
      branchId: noidaId,
      assignmentMode: "SCHEDULED_VISITS",
      minNoticeHours: 48,
    });
    await DoctorService.upsertBranchAssignment(orgId, {
      doctorId: rajeevId,
      branchId: lajpatId,
      assignmentMode: "SCHEDULED_VISITS",
      minNoticeHours: 48,
    });
    await DoctorService.upsertBranchAssignment(orgId, {
      doctorId: rajeevId,
      branchId: patnaId,
      assignmentMode: "OUTSTATION",
      allowedAppointmentTypeCodes: ["OUTSTATION_CONSULT"],
      minNoticeHours: 48,
    });

    await DoctorService.upsertBranchAssignment(orgId, {
      doctorId: manishId,
      branchId: lajpatId,
      assignmentMode: "PRIMARY",
    });
    await DoctorService.upsertBranchAssignment(orgId, {
      doctorId: manishId,
      branchId: noidaId,
      assignmentMode: "ON_DEMAND",
      allowedAppointmentTypeCodes: ["SPECIALTY_CONTACT_LENS", "MYOPIA_MGMT"],
    });
    await DoctorService.upsertBranchAssignment(orgId, {
      doctorId: manishId,
      branchId: patnaId,
      assignmentMode: "UNAVAILABLE",
    });

    await DoctorService.upsertBranchAssignment(orgId, {
      doctorId: kartikId,
      branchId: noidaId,
      assignmentMode: "ROSTERED_SUPPORT",
    });
    await DoctorService.upsertBranchAssignment(orgId, {
      doctorId: sumonId,
      branchId: noidaId,
      assignmentMode: "PRIMARY",
    });
    await DoctorService.upsertBranchAssignment(orgId, {
      doctorId: sumonId,
      branchId: lajpatId,
      assignmentMode: "ON_DEMAND",
    });

    // Weekly schedules (15m cadence)
    for (const dow of [1, 2, 3, 4, 5, 6]) {
      await ScheduleService.createSchedule(orgId, {
        doctorId: manishId,
        branchId: lajpatId,
        dayOfWeek: dow,
        startTime: "09:30",
        endTime: "19:00",
        slotDurationMins: 15,
      });
      await ScheduleService.createSchedule(orgId, {
        doctorId: sumonId,
        branchId: noidaId,
        dayOfWeek: dow,
        startTime: "09:30",
        endTime: "19:00",
        slotDurationMins: 15,
      });
      await ScheduleService.createSchedule(orgId, {
        doctorId: kartikId,
        branchId: noidaId,
        dayOfWeek: dow,
        startTime: "09:30",
        endTime: "19:00",
        slotDurationMins: 15,
      });
    }
    for (const dow of [1, 3, 5]) {
      await ScheduleService.createSchedule(orgId, {
        doctorId: rajeevId,
        branchId: noidaId,
        dayOfWeek: dow,
        startTime: "10:00",
        endTime: "18:00",
        slotDurationMins: 15,
      });
    }
    for (const dow of [2, 4, 6]) {
      await ScheduleService.createSchedule(orgId, {
        doctorId: rajeevId,
        branchId: lajpatId,
        dayOfWeek: dow,
        startTime: "10:00",
        endTime: "18:00",
        slotDurationMins: 15,
      });
    }

    // Appointment types
    const scl = await AppointmentTypeService.createAppointmentType(orgId, {
      code: "SPECIALTY_CONTACT_LENS",
      name: "Specialty Contact Lens",
      durationMinutes: 45,
      bufferAfterMinutes: 15,
      allowedBranchIds: [noidaId, lajpatId],
      practitionerRule: "SPECIFIC_LIST",
      allowedDoctorIds: [manishId, kartikId],
      preferredDoctorId: manishId,
      preRegMode: "REQUIRED",
    });
    sclTypeId = scl.id;

    const vt = await AppointmentTypeService.createAppointmentType(orgId, {
      code: "VISION_THERAPY",
      name: "Vision Therapy (Binocular Vision)",
      category: "THERAPY",
      durationMinutes: 45,
      durationMaxMinutes: 60,
      allowedBranchIds: [noidaId, lajpatId],
      practitionerRule: "ANY_AVAILABLE",
      preferredDoctorId: sumonId,
    });
    vtTypeId = vt.id;

    const prosthesis = await AppointmentTypeService.createAppointmentType(orgId, {
      code: "CUSTOM_OCULAR_PROSTHESIS",
      name: "Custom Made Ocular Prosthesis",
      category: "PROSTHESIS",
      durationMinutes: 60,
      allowedBranchIds: [lajpatId],
      practitionerRule: "REQUIRED",
      allowedDoctorIds: [rajeevId],
      preferredDoctorId: rajeevId,
      requiresReferral: true,
      requiresDoctorApproval: true,
    });
    prosthesisTypeId = prosthesis.id;

    const outstation = await AppointmentTypeService.createAppointmentType(orgId, {
      code: "OUTSTATION_CONSULT",
      name: "Outstation Consultation",
      category: "OUTSTATION",
      durationMinutes: 45,
      allowedBranchIds: [patnaId],
      practitionerRule: "REQUIRED",
      allowedDoctorIds: [rajeevId],
      preferredDoctorId: rajeevId,
    });
    outstationTypeId = outstation.id;

    const lowVision = await AppointmentTypeService.createAppointmentType(orgId, {
      code: "LOW_VISION_REHAB",
      name: "Low Vision Rehabilitation",
      category: "REHABILITATION",
      durationMinutes: 60,
      allowedBranchIds: [noidaId, lajpatId],
      practitionerRule: "PREFERRED",
      allowedDoctorIds: [rajeevId, sumonId, manishId],
      preferredDoctorId: rajeevId,
      requiresDoctorApproval: true,
    });
    lowVisionTypeId = lowVision.id;

    // Patients
    const [p1] = await db
      .insert(patients)
      .values({
        organizationId: orgId,
        uhid: `P2-PAT-1-${ts}`,
        fullName: "Aarav Sharma",
        gender: "male",
        phone: "+919811111111",
        phoneE164: "+919811111111",
      })
      .returning();
    patientId = p1.id;

    const [p2] = await db
      .insert(patients)
      .values({
        organizationId: orgId,
        uhid: `P2-PAT-2-${ts}`,
        fullName: "Meera Verma",
        gender: "female",
        phone: "+919822222222",
        phoneE164: "+919822222222",
      })
      .returning();
    existingPatientId = p2.id;
  });

  after(async () => {
    for (const uid of createdUserIds) {
      await db.delete(user).where(eq(user.id, uid));
    }
    if (orgId) {
      await db.delete(organizations).where(eq(organizations.id, orgId));
    }
    if (globalThis.__hmsPostgresClient) {
      await globalThis.__hmsPostgresClient.end({ timeout: 2 });
    }
  });

  describe("1. Zod Validations & RBAC Permissions", () => {
    it("rejects malformed monthly visit calendars and holiday payloads", () => {
      const badMonth = upsertMonthlyVisitCalendarSchema.safeParse({
        doctorId: rajeevId,
        branchId: patnaId,
        calendarMonth: "2026-13",
        visitType: "OUTSTATION",
        visitDates: [{ date: "2026-13-01" }],
      });
      assert.strictEqual(badMonth.success, false);

      const badTime = upsertMonthlyVisitCalendarSchema.safeParse({
        doctorId: rajeevId,
        branchId: patnaId,
        calendarMonth: "2026-12",
        visitType: "OUTSTATION",
        visitDates: [{ date: "2026-12-12", startTime: "18:00", endTime: "10:00" }],
      });
      assert.strictEqual(badTime.success, false);

      const badHoliday = createClinicHolidaySchema.safeParse({
        holidayDate: "12-12-2026",
        name: "Bad",
      });
      assert.strictEqual(badHoliday.success, false);
    });

    it("separates doctor appointment:approve from branch_incharge appointment:override_duration", () => {
      assert.strictEqual(doctorRole.authorize({ appointment: ["approve"] }).success, true);
      assert.strictEqual(doctorRole.authorize({ appointment: ["override_duration"] }).success, false);

      assert.strictEqual(branchInchargeRole.authorize({ appointment: ["override_duration"] }).success, true);
      assert.strictEqual(branchInchargeRole.authorize({ appointment: ["approve"] }).success, false);

      assert.strictEqual(receptionistRole.authorize({ appointment: ["approve"] }).success, false);
      assert.strictEqual(receptionistRole.authorize({ appointment: ["override_duration"] }).success, false);
    });
  });

  describe("2. Monthly Visit Calendars, Outstation 21-Day Window & 30-Min Cancellation Outbox", () => {
    let patnaCalId: string;

    it("blocks slots when ON_DEMAND or unpublished DRAFT outstation calendar, tracks 1st-of-month publish & enforces visitsPerMonth", async () => {
      // Sumon is ON_DEMAND at Lajpat with NO schedule -> MUST return [] (no default shift leak!)
      const sumonLajpat = await AppointmentDomainService.getAvailableSlots({
        organizationId: orgId,
        doctorId: sumonId,
        branchId: lajpatId,
        date: "2026-12-07",
        now: fixedNow,
      });
      assert.deepStrictEqual(sumonLajpat, []);

      // Exceeding Patna's visitsPerMonth (2) -> rejected
      await assert.rejects(
        async () => {
          await ScheduleService.upsertMonthlyVisitCalendar(orgId, {
            doctorId: rajeevId,
            branchId: patnaId,
            calendarMonth: "2026-12",
            visitType: "OUTSTATION",
            visitDates: [
              { date: "2026-12-12", status: "ACTIVE" },
              { date: "2026-12-19", status: "ACTIVE" },
              { date: "2026-12-26", status: "ACTIVE" },
            ],
            publish: false,
          });
        },
        (err: unknown) => err instanceof ScheduleValidationError && err.code === "VISITS_PER_MONTH_EXCEEDED"
      );

      // Sunday date in monthly calendar -> rejected
      await assert.rejects(
        async () => {
          await ScheduleService.upsertMonthlyVisitCalendar(orgId, {
            doctorId: rajeevId,
            branchId: patnaId,
            calendarMonth: "2026-12",
            visitType: "OUTSTATION",
            visitDates: [{ date: "2026-12-13", status: "ACTIVE" }], // Sunday
          });
        },
        (err: unknown) => err instanceof ScheduleValidationError
      );

      // Create DRAFT calendar for Patna (Dec 12 = 10d ahead, Dec 26 = 24d ahead from Dec 2)
      const draftRes = await ScheduleService.upsertMonthlyVisitCalendar(orgId, {
        doctorId: rajeevId,
        branchId: patnaId,
        calendarMonth: "2026-12",
        visitType: "OUTSTATION",
        visitDates: [
          { date: "2026-12-12", startTime: "09:30", endTime: "19:00", status: "ACTIVE" },
          { date: "2026-12-26", startTime: "09:30", endTime: "19:00", status: "ACTIVE" },
        ],
        publish: false,
      });
      patnaCalId = draftRes.calendar.id;
      assert.strictEqual(draftRes.calendar.status, "DRAFT");

      // DRAFT calendar must NOT expose slots
      const draftSlots = await AppointmentDomainService.getAvailableSlots({
        organizationId: orgId,
        doctorId: rajeevId,
        branchId: patnaId,
        date: "2026-12-12",
        appointmentTypeId: outstationTypeId,
        now: fixedNow,
      });
      assert.deepStrictEqual(draftSlots, []);

      // Publish with 1st-of-month timestamp -> isPublishedOnTime === true
      const pubRes = await ScheduleService.publishMonthlyVisitCalendar(
        orgId,
        patnaCalId,
        undefined,
        new Date("2026-12-01T03:30:00.000Z")
      );
      assert.ok(pubRes);
      assert.strictEqual(pubRes.calendar.status, "PUBLISHED");
      assert.strictEqual(pubRes.isPublishedOnTime, true);

      // Dec 12 (10d ahead <= 21d window) -> open slots!
      const openDec12 = await AppointmentDomainService.getAvailableSlotsWithContext({
        organizationId: orgId,
        doctorId: rajeevId,
        branchId: patnaId,
        date: "2026-12-12",
        appointmentTypeId: outstationTypeId,
        now: fixedNow,
      });
      assert.ok(openDec12.slots.length > 0);
      assert.strictEqual(openDec12.slots[0].timeSlot, "09:30");

      // Dec 26 (24d ahead > 21d window from Dec 2) -> blocked by 21-day advance booking window!
      const blockedDec26 = await AppointmentDomainService.getAvailableSlotsWithContext({
        organizationId: orgId,
        doctorId: rajeevId,
        branchId: patnaId,
        date: "2026-12-26",
        appointmentTypeId: outstationTypeId,
        now: fixedNow,
      });
      assert.deepStrictEqual(blockedDec26.slots, []);
      assert.strictEqual(blockedDec26.unavailableCode, "BOOKING_WINDOW_EXCEEDED");
    });

    it("cancels an outstation visit date, cancels affected bookings & enqueues 30-min outbox alerts with alternate options", async () => {
      // Book an outstation appointment on Dec 12
      const { appointment } = await AppointmentDomainService.createAppointment(orgId, {
        patientId,
        doctorId: rajeevId,
        branchId: patnaId,
        appointmentTypeId: outstationTypeId,
        department: "Outstation Consultation",
        appointmentDate: "2026-12-12",
        timeSlot: "10:00",
        now: fixedNow,
      });
      assert.strictEqual(appointment.status, "scheduled");

      // Cancel Dec 12 visit
      const cancelRes = await ScheduleService.cancelMonthlyVisit(orgId, {
        id: patnaCalId,
        visitDate: "2026-12-12",
        reason: "Flight cancelled due to fog",
        alternateDates: ["2026-12-26"],
      });
      assert.ok(cancelRes);
      assert.strictEqual(cancelRes.affectedAppointmentsCount, 1);
      assert.ok(cancelRes.notifyByDeadlineAt);
      assert.ok(cancelRes.alternateOptions.length > 0);

      // Appointment should now be cancelled
      const updatedApt = await AppointmentDomainService.getAppointmentById(orgId, appointment.id);
      assert.strictEqual(updatedApt?.status, "cancelled");

      // Slots on Dec 12 should now be empty
      const afterCancelSlots = await AppointmentDomainService.getAvailableSlots({
        organizationId: orgId,
        doctorId: rajeevId,
        branchId: patnaId,
        date: "2026-12-12",
        appointmentTypeId: outstationTypeId,
        now: fixedNow,
      });
      assert.deepStrictEqual(afterCancelSlots, []);

      // Outbox must contain visit_calendar.visit_cancelled & appointment.reschedule_needed with slaMinutes: 30
      const outboxRows = await db
        .select()
        .from(webhookOutbox)
        .where(eq(webhookOutbox.organizationId, orgId))
        .orderBy(desc(webhookOutbox.createdAt));

      const reschedEvent = outboxRows.find(
        (r) =>
          r.eventType === "appointment.reschedule_needed" &&
          (r.payloadJson as Record<string, unknown>).appointmentId === appointment.id
      );
      assert.ok(reschedEvent, "appointment.reschedule_needed outbox event must be queued");
      assert.strictEqual((reschedEvent.payloadJson as Record<string, unknown>).slaMinutes, 30);
    });
  });

  describe("3. Holidays, Sunday Closure, 7-Day Branch Closure Validation & Emergency Same-Day Closure", () => {
    it("enforces >= 7 days advance entry for non-emergency branch closures and blocks national holidays across branches", async () => {
      // Dec 5 is only 3 days ahead from Dec 2 -> non-emergency BRANCH_CLOSURE must fail!
      await assert.rejects(
        async () => {
          await ScheduleService.createHoliday(
            orgId,
            {
              branchId: noidaId,
              holidayDate: "2026-12-05",
              name: "Short Notice Maintenance",
              holidayType: "BRANCH_CLOSURE",
              isEmergency: false,
            },
            undefined,
            fixedNow
          );
        },
        (err: unknown) =>
          err instanceof ScheduleValidationError && err.code === "CLOSURE_ADVANCE_NOTICE_REQUIRED"
      );

      // Dec 14 is 12 days ahead (>= 7 days) -> succeeds
      const planned = await ScheduleService.createHoliday(
        orgId,
        {
          branchId: noidaId,
          holidayDate: "2026-12-14",
          name: "Noida Calibration Day",
          holidayType: "BRANCH_CLOSURE",
          isEmergency: false,
        },
        undefined,
        fixedNow
      );
      assert.ok(planned.holiday?.id);

      // Noida on Dec 14 must return 0 slots (HOLIDAY_CLOSED), while Lajpat remains open!
      const noidaClosed = await AppointmentDomainService.getAvailableSlotsWithContext({
        organizationId: orgId,
        doctorId: sumonId,
        branchId: noidaId,
        date: "2026-12-14",
        now: fixedNow,
      });
      assert.deepStrictEqual(noidaClosed.slots, []);
      assert.strictEqual(noidaClosed.unavailableCode, "HOLIDAY_CLOSED");

      const lajpatOpen = await AppointmentDomainService.getAvailableSlots({
        organizationId: orgId,
        doctorId: manishId,
        branchId: lajpatId,
        date: "2026-12-14",
        now: fixedNow,
      });
      assert.ok(lajpatOpen.length > 0);

      // National public holiday blocks ALL branches
      await ScheduleService.createHoliday(
        orgId,
        {
          branchId: null,
          holidayDate: "2026-12-25",
          name: "Christmas Day",
          holidayType: "NATIONAL_PUBLIC",
        },
        undefined,
        fixedNow
      );
      const lajpatXmas = await AppointmentDomainService.getAvailableSlotsWithContext({
        organizationId: orgId,
        doctorId: manishId,
        branchId: lajpatId,
        date: "2026-12-25",
        now: fixedNow,
      });
      assert.deepStrictEqual(lajpatXmas.slots, []);
      assert.strictEqual(lajpatXmas.unavailableCode, "HOLIDAY_CLOSED");
    });

    it("allows same-day EMERGENCY_CLOSURE and queues 30-min outbox alerts for booked patients", async () => {
      // Book an appointment for Sumon at Noida on today (2026-12-02) at 15:00
      const { appointment } = await AppointmentDomainService.createAppointment(orgId, {
        patientId,
        doctorId: sumonId,
        branchId: noidaId,
        department: "Vision Therapy",
        appointmentDate: "2026-12-02",
        timeSlot: "15:00",
        now: fixedNow,
      });

      const emergency = await ScheduleService.createHoliday(
        orgId,
        {
          branchId: noidaId,
          holidayDate: "2026-12-02",
          name: "Power Grid Failure",
          holidayType: "EMERGENCY_CLOSURE",
          isEmergency: true,
          reason: "Emergency transformer outage at Noida clinic",
        },
        undefined,
        fixedNow
      );
      assert.strictEqual(emergency.holiday?.isEmergency, true);
      assert.strictEqual(emergency.affectedAppointmentsCount, 1);
      assert.ok(emergency.notifyByDeadlineAt);

      const noidaToday = await AppointmentDomainService.getAvailableSlotsWithContext({
        organizationId: orgId,
        doctorId: sumonId,
        branchId: noidaId,
        date: "2026-12-02",
        now: fixedNow,
      });
      assert.deepStrictEqual(noidaToday.slots, []);
      assert.strictEqual(noidaToday.unavailableCode, "HOLIDAY_CLOSED");

      const outboxRows = await db
        .select()
        .from(webhookOutbox)
        .where(eq(webhookOutbox.organizationId, orgId));
      assert.ok(
        outboxRows.some(
          (r) =>
            r.eventType === "branch.emergency_closure" &&
            (r.payloadJson as Record<string, unknown>).holidayDate === "2026-12-02"
        )
      );
      assert.ok(
        outboxRows.some(
          (r) =>
            r.eventType === "appointment.reschedule_needed" &&
            (r.payloadJson as Record<string, unknown>).appointmentId === appointment.id
        )
      );
    });
  });

  describe("4. Contiguous Buffer Occupancy (45m + 15m), 48h Advance Notice, Doctor Approval & Duration Override", () => {
    it("enforces 48h advance notice for Dr. Rajeev scheduled visits", async () => {
      // fixedNow is 2026-12-02 09:30 IST. 48h later is 2026-12-04 09:30 IST.
      // Lajpat is Thu Dec 3 (< 48h) -> Dr. Rajeev must return 0 slots!
      const thuTooSoon = await AppointmentDomainService.getAvailableSlotsWithContext({
        organizationId: orgId,
        doctorId: rajeevId,
        branchId: lajpatId,
        date: "2026-12-03",
        now: fixedNow,
      });
      assert.deepStrictEqual(thuTooSoon.slots, []);
      assert.strictEqual(thuTooSoon.unavailableCode, "ADVANCE_NOTICE_REQUIRED");

      // Fri Dec 4 at 10:00 IST is 48.5h ahead -> Noida slots open!
      const friOk = await AppointmentDomainService.getAvailableSlots({
        organizationId: orgId,
        doctorId: rajeevId,
        branchId: noidaId,
        date: "2026-12-04",
        now: fixedNow,
      });
      assert.ok(friOk.length > 0);
      assert.strictEqual(friOk[0].timeSlot, "10:00");
    });

    it("reserves contiguous duration + post-slot buffer (45m + 15m = 60m) and blocks overlapping bookings", async () => {
      const targetMon = getNextWeekday("2026-12-15", 1, 2); // Future Monday outside Noida Dec 14 closure

      // Book Specialty Contact Lens (45m + 15m buffer = 60m) for Manish at Lajpat at 10:00
      const { appointment } = await AppointmentDomainService.createAppointment(orgId, {
        patientId,
        doctorId: manishId,
        branchId: lajpatId,
        appointmentTypeId: sclTypeId,
        department: "Specialty Contact Lens",
        appointmentDate: targetMon,
        timeSlot: "10:00",
        now: fixedNow,
      });
      assert.strictEqual(appointment.durationMinutes, 45);
      assert.strictEqual(appointment.bufferMinutes, 15);

      // Attempting to book 10:30 (overlaps 10:00-11:00) MUST fail with SlotConflictError (409)
      await assert.rejects(
        async () => {
          await AppointmentDomainService.createAppointment(orgId, {
            patientId: existingPatientId,
            doctorId: manishId,
            branchId: lajpatId,
            appointmentTypeId: sclTypeId,
            department: "Specialty Contact Lens",
            appointmentDate: targetMon,
            timeSlot: "10:30",
            now: fixedNow,
          });
        },
        (err: unknown) => err instanceof SlotConflictError && err.status === 409
      );

      // Verify getAvailableSlots skips 09:15..10:45 (which would overlap 10:00-11:00) and offers 11:00
      const open = await AppointmentDomainService.getAvailableSlots({
        organizationId: orgId,
        doctorId: manishId,
        branchId: lajpatId,
        date: targetMon,
        appointmentTypeId: sclTypeId,
        maxSlots: 10,
        now: fixedNow,
      });
      assert.ok(!open.some((s) => ["09:15", "09:30", "09:45", "10:00", "10:15", "10:30", "10:45"].includes(s.timeSlot)));
      assert.ok(open.some((s) => s.timeSlot === "11:00"));
    });

    it("enforces Custom Ocular Prosthesis branch/referral/approval workflow & Branch Incharge duration override audit", async () => {
      const targetSat = getNextWeekday("2026-12-06", 6, 1);

      // 1. Kartik blocked from LOW_VISION_REHAB
      await assert.rejects(
        async () => {
          await AppointmentDomainService.createAppointment(orgId, {
            patientId,
            doctorId: kartikId,
            branchId: noidaId,
            appointmentTypeId: lowVisionTypeId,
            department: "Low Vision",
            appointmentDate: targetSat,
            timeSlot: "10:00",
            now: fixedNow,
          });
        },
        (err: unknown) => err instanceof SchedulingRuleError && err.code === "PRACTITIONER_NOT_ELIGIBLE"
      );

      // 2. Custom Ocular Prosthesis at Noida -> BRANCH_NOT_ELIGIBLE + recommends Lajpat!
      await assert.rejects(
        async () => {
          await AppointmentDomainService.createAppointment(orgId, {
            patientId,
            doctorId: rajeevId,
            branchId: noidaId,
            appointmentTypeId: prosthesisTypeId,
            department: "Custom Ocular Prosthesis",
            appointmentDate: targetSat,
            timeSlot: "10:00",
            hasReferral: true,
            now: fixedNow,
          });
        },
        (err: unknown) =>
          err instanceof SchedulingRuleError &&
          err.code === "BRANCH_NOT_ELIGIBLE" &&
          err.alternateBranches.some((b) => b.branchId === lajpatId)
      );

      // 3. Custom Ocular Prosthesis at Lajpat without referral -> REFERRAL_REQUIRED
      await assert.rejects(
        async () => {
          await AppointmentDomainService.createAppointment(orgId, {
            patientId,
            doctorId: rajeevId,
            branchId: lajpatId,
            appointmentTypeId: prosthesisTypeId,
            department: "Custom Ocular Prosthesis",
            appointmentDate: targetSat,
            timeSlot: "10:00",
            hasReferral: false,
            now: fixedNow,
          });
        },
        (err: unknown) => err instanceof SchedulingRuleError && err.code === "REFERRAL_REQUIRED"
      );

      // 4. Custom Ocular Prosthesis at Lajpat with referral -> created as pending_approval
      const { appointment: pendingApt } = await AppointmentDomainService.createAppointment(orgId, {
        patientId,
        doctorId: rajeevId,
        branchId: lajpatId,
        appointmentTypeId: prosthesisTypeId,
        department: "Custom Ocular Prosthesis",
        appointmentDate: targetSat,
        timeSlot: "11:00",
        hasReferral: true,
        now: fixedNow,
      });
      assert.strictEqual(pendingApt.status, "pending_approval");
      assert.strictEqual(pendingApt.approvalStatus, "PENDING");

      // Cannot bypass approval via normal status PATCH
      await assert.rejects(
        async () => {
          await AppointmentDomainService.updateAppointment(orgId, pendingApt.id, {
            status: "arrived",
          });
        },
        (err: unknown) => err instanceof SchedulingRuleError && err.code === "APPROVAL_REQUIRED"
      );

      // Doctor approval confirms appointment + writes audit log
      const approved = await AppointmentDomainService.reviewAppointmentApproval(
        orgId,
        pendingApt.id,
        {
          action: "APPROVE",
          notes: "Approved by Dr. Rajeev",
          actor: { userId: actorOwnerId, role: "owner" },
        }
      );
      assert.strictEqual(approved?.status, "scheduled");
      assert.strictEqual(approved?.approvalStatus, "APPROVED");

      // 5. Vision Therapy duration override (45m -> 60m): receptionist denied (403), branch_incharge allowed + audited
      const targetMon = getNextWeekday("2026-12-15", 1, 2);
      await assert.rejects(
        async () => {
          await AppointmentDomainService.createAppointment(
            orgId,
            {
              patientId,
              doctorId: sumonId,
              branchId: noidaId,
              appointmentTypeId: vtTypeId,
              durationMinutes: 60,
              department: "Vision Therapy",
              appointmentDate: targetMon,
              timeSlot: "14:00",
              now: fixedNow,
            },
            { userId: actorReceptionistId, role: "receptionist" }
          );
        },
        (err: unknown) => err instanceof SchedulingRuleError && err.status === 403
      );

      const { appointment: extendedVt } = await AppointmentDomainService.createAppointment(
        orgId,
        {
          patientId,
          doctorId: sumonId,
          branchId: noidaId,
          appointmentTypeId: vtTypeId,
          durationMinutes: 60,
          durationOverrideReason: "Extended binocular prism workup",
          department: "Vision Therapy",
          appointmentDate: targetMon,
          timeSlot: "14:00",
          now: fixedNow,
        },
        {
          userId: actorInchargeId,
          role: "branch_incharge",
          userEmail: "incharge@vei.in",
        }
      );
      assert.strictEqual(extendedVt.durationMinutes, 60);
      assert.strictEqual(extendedVt.durationOverrideMinutes, 60);

      const [overrideAudit] = await db
        .select()
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.organizationId, orgId),
            eq(auditLogs.entityId, extendedVt.id),
            eq(auditLogs.action, "SLOT_DURATION_OVERRIDE")
          )
        )
        .limit(1);
      assert.ok(overrideAudit, "Duration override must create immutable audit_logs entry");
      assert.strictEqual(overrideAudit.userRole, "branch_incharge");
    });
  });

  describe("5. Authenticated HTTP Roundtrips & Visual Eyez India Live Seed Verification", () => {
    it("enforces RBAC on /api/crm/schedules/visit-calendars, /holidays & /appointments/[id]/approve", async () => {
      const { NextRequest } = await import("next/server");
      const calRoute = await import("../app/api/crm/schedules/visit-calendars/route");
      const holRoute = await import("../app/api/crm/schedules/holidays/route");
      const approveRoute = await import("../app/api/crm/appointments/[id]/approve/route");

      // 401 checks
      assert.strictEqual(
        (await calRoute.GET(new NextRequest("http://localhost:3000/api/crm/schedules/visit-calendars"))).status,
        401
      );
      assert.strictEqual(
        (await holRoute.GET(new NextRequest("http://localhost:3000/api/crm/schedules/holidays"))).status,
        401
      );

      const createSignedUser = async (roleName: "owner" | "branch_incharge" | "doctor" | "receptionist") => {
        const ts = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const email = `${roleName}.${ts}@phase2.test`;
        const signUpRes = await auth.handler(
          new Request("http://localhost:3000/api/auth/sign-up/email", {
            method: "POST",
            headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
            body: JSON.stringify({ name: `P2 ${roleName}`, email, password: "Password123!" }),
          })
        );
        assert.strictEqual(signUpRes.status, 200);
        const body = (await signUpRes.json()) as { user: { id: string } };
        createdUserIds.push(body.user.id);

        await db.insert(member).values({
          id: crypto.randomUUID(),
          organizationId: orgId,
          userId: body.user.id,
          role: roleName,
          createdAt: new Date(),
        });

        let cookie = extractCookieHeader(signUpRes.headers);
        const setActive = await auth.handler(
          new Request("http://localhost:3000/api/auth/organization/set-active", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Origin: "http://localhost:3000",
              Cookie: cookie,
            },
            body: JSON.stringify({ organizationId: orgId }),
          })
        );
        const nextCookie = extractCookieHeader(setActive.headers);
        if (nextCookie) cookie = nextCookie;
        return { userId: body.user.id, cookie };
      };

      const ownerAuth = await createSignedUser("owner");
      const inchargeAuth = await createSignedUser("branch_incharge");
      const recAuth = await createSignedUser("receptionist");
      const docAuth = await createSignedUser("doctor");

      // Link docAuth to Manish (NOT Rajeev) to verify wrong-doctor 403 on Rajeev's prosthesis approval
      await DoctorService.updateDoctor(orgId, manishId, { userId: docAuth.userId });

      const authedReq = (url: string, cookie: string, method = "GET", body?: unknown) =>
        new NextRequest(url, {
          method,
          headers: {
            Cookie: cookie,
            ...(body ? { "Content-Type": "application/json" } : {}),
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });

      // Receptionist cannot create holiday (403)
      const recHolPost = await holRoute.POST(
        authedReq("http://localhost:3000/api/crm/schedules/holidays", recAuth.cookie, "POST", {
          holidayDate: "2026-12-20",
          name: "Denied",
          holidayType: "BRANCH_CLOSURE",
        })
      );
      assert.strictEqual(recHolPost.status, 403);

      // Branch Incharge creates planned closure >= 7 days ahead (201)
      const futureHolDate = addDays(new Date().toISOString().split("T")[0], 10);
      const inchargeHolPost = await holRoute.POST(
        authedReq("http://localhost:3000/api/crm/schedules/holidays", inchargeAuth.cookie, "POST", {
          branchId: lajpatId,
          holidayDate: futureHolDate,
          name: "Lajpat Annual Audit",
          holidayType: "BRANCH_CLOSURE",
        })
      );
      assert.strictEqual(inchargeHolPost.status, 201);

      // Create pending prosthesis appointment and test HTTP approval guards
      const targetSat = getNextWeekday("2026-12-20", 6, 1);
      const { appointment: p2Pending } = await AppointmentDomainService.createAppointment(orgId, {
        patientId,
        doctorId: rajeevId,
        branchId: lajpatId,
        appointmentTypeId: prosthesisTypeId,
        department: "Custom Ocular Prosthesis",
        appointmentDate: targetSat,
        timeSlot: "14:00",
        hasReferral: true,
        now: fixedNow,
      });

      // Branch Incharge cannot approve clinical prosthesis (403)
      const inchargeApprove = await approveRoute.POST(
        authedReq(
          `http://localhost:3000/api/crm/appointments/${p2Pending.id}/approve`,
          inchargeAuth.cookie,
          "POST",
          { action: "APPROVE" }
        ),
        { params: Promise.resolve({ id: p2Pending.id }) }
      );
      assert.strictEqual(inchargeApprove.status, 403);

      // Manish (wrong doctor) cannot approve Rajeev's prosthesis (403)
      const wrongDocApprove = await approveRoute.POST(
        authedReq(
          `http://localhost:3000/api/crm/appointments/${p2Pending.id}/approve`,
          docAuth.cookie,
          "POST",
          { action: "APPROVE" }
        ),
        { params: Promise.resolve({ id: p2Pending.id }) }
      );
      assert.strictEqual(wrongDocApprove.status, 403);

      // Owner approves (200)
      const ownerApprove = await approveRoute.POST(
        authedReq(
          `http://localhost:3000/api/crm/appointments/${p2Pending.id}/approve`,
          ownerAuth.cookie,
          "POST",
          { action: "APPROVE", notes: "Confirmed for prosthesis molding" }
        ),
        { params: Promise.resolve({ id: p2Pending.id }) }
      );
      assert.strictEqual(ownerApprove.status, 200);
    });

    it("verifies Visual Eyez India live seed calendars, national holidays & 21-day outstation window", async () => {
      const branches = await BranchService.listBranches(VISUAL_EYEZ_ORG_ID);
      const noida = branches.find((b) => b.branchCode === "NOIDA")!;
      const patna = branches.find((b) => b.branchCode === "PATNA")!;

      const calendars = await ScheduleService.listMonthlyVisitCalendars(VISUAL_EYEZ_ORG_ID);
      assert.ok(calendars.length >= 8, "Should have 2026-12 & 2027-01 calendars for 4 branches");

      const holidays = await ScheduleService.listHolidays(VISUAL_EYEZ_ORG_ID);
      assert.ok(holidays.some((h) => h.holidayDate === "2026-12-25"));
      assert.ok(holidays.some((h) => h.holidayDate === "2027-01-26"));

      // Christmas Dec 25 (Friday) must be closed at Noida despite Mon/Wed/Fri schedule
      const xmasNoida = await AppointmentDomainService.getAvailableSlotsWithContext({
        organizationId: VISUAL_EYEZ_ORG_ID,
        doctorId: DR_RAJEEV_DOCTOR_ID,
        branchId: noida.id,
        date: "2026-12-25",
        now: fixedNow,
      });
      assert.deepStrictEqual(xmasNoida.slots, []);
      assert.strictEqual(xmasNoida.unavailableCode, "HOLIDAY_CLOSED");

      // Patna Dec 12 (10d from Dec 2) -> open for Dr. Rajeev
      const patnaOpen = await AppointmentDomainService.getAvailableSlots({
        organizationId: VISUAL_EYEZ_ORG_ID,
        doctorId: DR_RAJEEV_DOCTOR_ID,
        branchId: patna.id,
        date: "2026-12-12",
        now: fixedNow,
      });
      assert.ok(patnaOpen.length > 0);

      // Patna Dec 26 (24d from Dec 2 > 21d window) -> blocked
      const patnaTooFar = await AppointmentDomainService.getAvailableSlotsWithContext({
        organizationId: VISUAL_EYEZ_ORG_ID,
        doctorId: DR_RAJEEV_DOCTOR_ID,
        branchId: patna.id,
        date: "2026-12-26",
        now: fixedNow,
      });
      assert.deepStrictEqual(patnaTooFar.slots, []);
      assert.strictEqual(patnaTooFar.unavailableCode, "BOOKING_WINDOW_EXCEEDED");
    });
  });
});
