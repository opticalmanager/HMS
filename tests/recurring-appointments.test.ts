import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../lib/drizzle";
import {
  organizations,
  patients,
  doctors,
  branches,
  doctorBranchAssignments,
  doctorSchedules,
  appointments,
  appointmentTypes,
  enquiryTickets,
  webhookOutbox,
  user,
} from "../db/schema";
import { AppointmentDomainService, SlotConflictError } from "../services/domain/appointment-service";

describe("Recurring Care Plan / Therapy Session Booking", () => {
  const createdOrgIds: string[] = [];

  after(async () => {
    for (const orgId of createdOrgIds) {
      await db.delete(organizations).where(eq(organizations.id, orgId));
    }
  });

  test("books a multi-session recurring care plan atomically with shared seriesId and rejects conflicting series cleanly", async () => {
    const orgId = crypto.randomUUID();
    createdOrgIds.push(orgId);

    await db.insert(organizations).values({
      id: orgId,
      name: "Recurring Care Plan Clinic",
      slug: `recur-${orgId.slice(0, 8)}`,
    });

    const [branch] = await db
      .insert(branches)
      .values({
        organizationId: orgId,
        name: "Main Branch",
        branchCode: "MAIN",
        branchType: "PRIMARY",
        isPrimary: true,
        addressLine1: "1 Clinic Road",
        city: "Noida",
        pincode: "201301",
        phone: "+911122334455",
      })
      .returning();

    const [patient] = await db
      .insert(patients)
      .values({
        organizationId: orgId,
        uhid: `UHID-${Date.now()}`,
        fullName: "Therapy Plan Patient",
        phone: "+919876543210",
        gender: "female",
        age: 11,
      })
      .returning();

    const [doctor] = await db
      .insert(doctors)
      .values({
        organizationId: orgId,
        primaryBranchId: branch.id,
        fullName: "Dr. Vision Therapist",
        specialty: "Binocular Vision",
      })
      .returning();

    await db.insert(doctorBranchAssignments).values({
      organizationId: orgId,
      doctorId: doctor.id,
      branchId: branch.id,
      assignmentMode: "PRIMARY",
      isActive: true,
    });

    // Enable Mon-Sat schedules
    await db.insert(doctorSchedules).values(
      [1, 2, 3, 4, 5, 6].map((dow) => ({
        organizationId: orgId,
        doctorId: doctor.id,
        branchId: branch.id,
        dayOfWeek: dow,
        startTime: "09:00",
        endTime: "18:00",
        slotDurationMinutes: 30,
        isActive: true,
      }))
    );

    // Pick next 3 Mondays in the future (2027-01-04, 2027-01-11, 2027-01-18)
    const futureNow = new Date("2027-01-01T08:00:00Z");
    const result = await AppointmentDomainService.createRecurringAppointments(
      orgId,
      {
        patientId: patient.id,
        doctorId: doctor.id,
        branchId: branch.id,
        department: "Vision Therapy",
        now: futureNow,
      },
      [
        { appointmentDate: "2027-01-04", timeSlot: "10:00", sessionNotes: "Baseline assessment" },
        { appointmentDate: "2027-01-11", timeSlot: "10:00" },
        { appointmentDate: "2027-01-18", timeSlot: "10:00" },
      ]
    );

    assert.equal(result.appointments.length, 3);
    assert.ok(result.seriesId);
    assert.equal(result.appointments[0].sessionNumber, 1);
    assert.equal(result.appointments[1].sessionNumber, 2);
    assert.equal(result.appointments[2].sessionNumber, 3);
    assert.equal(result.appointments[0].totalSessions, 3);
    assert.equal(result.appointments[0].seriesId, result.seriesId);
    assert.equal(result.appointments[0].sessionNotes, "Baseline assessment");
    assert.equal(result.appointments[1].sessionNotes, null);

    // Attempt another series overlapping 2027-01-11 at 10:00 — should reject upfront with 0 partial inserts
    await assert.rejects(
      () =>
        AppointmentDomainService.createRecurringAppointments(
          orgId,
          {
            patientId: patient.id,
            doctorId: doctor.id,
            branchId: branch.id,
            department: "Vision Therapy",
            now: futureNow,
          },
          [
            { appointmentDate: "2027-01-06", timeSlot: "10:00" },
            { appointmentDate: "2027-01-11", timeSlot: "10:00" },
          ]
        ),
      SlotConflictError
    );

    // Verify 2027-01-06 was NOT partially created
    const remaining = await db
      .select()
      .from(appointments)
      .where(eq(appointments.organizationId, orgId));
    assert.equal(remaining.length, 3);
  });

  test("series management: per-session overrides, single ticket/notification, cancel, extend and reschedule", async () => {
    const orgId = crypto.randomUUID();
    createdOrgIds.push(orgId);

    await db.insert(organizations).values({
      id: orgId,
      name: "Therapy Series Management Clinic",
      slug: `series-${orgId.slice(0, 8)}`,
    });

    const ts = Date.now();
    const [recUser] = await db
      .insert(user)
      .values({ name: "Series Receptionist", email: `series-rec-${ts}@test.local`, emailVerified: true })
      .returning();
    const [ownerUser] = await db
      .insert(user)
      .values({ name: "Series Owner", email: `series-owner-${ts}@test.local`, emailVerified: true })
      .returning();

    const [branch] = await db
      .insert(branches)
      .values({
        organizationId: orgId,
        name: "Main Branch",
        branchCode: "MAIN",
        branchType: "PRIMARY",
        isPrimary: true,
        addressLine1: "1 Clinic Road",
        city: "Noida",
        pincode: "201301",
        phone: "+911122334455",
        advanceBookingWindowDays: 90,
      })
      .returning();

    const [patient] = await db
      .insert(patients)
      .values({
        organizationId: orgId,
        uhid: `UHID-SER-${Date.now()}`,
        fullName: "Series Management Patient",
        phone: "+919876543211",
        gender: "male",
        age: 34,
      })
      .returning();

    const [doctor1] = await db
      .insert(doctors)
      .values({
        organizationId: orgId,
        primaryBranchId: branch.id,
        fullName: "Dr. Therapy Lead",
        specialty: "Vision Therapy",
        phoneE164: "+919876500001",
      })
      .returning();

    const [doctor2] = await db
      .insert(doctors)
      .values({
        organizationId: orgId,
        primaryBranchId: branch.id,
        fullName: "Dr. Therapy Associate",
        specialty: "Vision Therapy",
      })
      .returning();

    await db.insert(doctorBranchAssignments).values([
      {
        organizationId: orgId,
        doctorId: doctor1.id,
        branchId: branch.id,
        assignmentMode: "PRIMARY",
        isActive: true,
      },
      {
        organizationId: orgId,
        doctorId: doctor2.id,
        branchId: branch.id,
        assignmentMode: "PRIMARY",
        isActive: true,
      },
    ]);

    await db.insert(doctorSchedules).values(
      [doctor1.id, doctor2.id].flatMap((docId) =>
        [1, 2, 3, 4, 5, 6].map((dow) => ({
          organizationId: orgId,
          doctorId: docId,
          branchId: branch.id,
          dayOfWeek: dow,
          startTime: "09:00",
          endTime: "18:00",
          slotDurationMinutes: 30,
          isActive: true,
        }))
      )
    );

    const [type1] = await db
      .insert(appointmentTypes)
      .values({
        organizationId: orgId,
        code: "VISION_THERAPY",
        name: "Vision Therapy Session",
        category: "THERAPY",
        durationMinutes: 30,
      })
      .returning();

    const [type2] = await db
      .insert(appointmentTypes)
      .values({
        organizationId: orgId,
        code: "ORTHOPTIC_TRAINING",
        name: "Orthoptic Training",
        category: "THERAPY",
        durationMinutes: 30,
      })
      .returning();

    const futureNow = new Date("2027-01-01T08:00:00Z");

    const created = await AppointmentDomainService.createRecurringAppointments(
      orgId,
      {
        patientId: patient.id,
        doctorId: doctor1.id,
        branchId: branch.id,
        appointmentTypeId: type1.id,
        department: "Vision Therapy",
        now: futureNow,
      },
      [
        { appointmentDate: "2027-02-01", timeSlot: "10:00" },
        { appointmentDate: "2027-02-08", timeSlot: "10:00", doctorId: doctor2.id },
        { appointmentDate: "2027-02-15", timeSlot: "10:00", appointmentTypeId: type2.id },
      ]
    );

    assert.equal(created.appointments.length, 3);
    assert.equal(created.isDuplicate, false);
    assert.equal(created.appointments[0].doctorId, doctor1.id);
    assert.equal(created.appointments[0].appointmentTypeId, type1.id);
    assert.equal(created.appointments[1].doctorId, doctor2.id);
    assert.equal(created.appointments[1].appointmentTypeId, type1.id);
    assert.equal(created.appointments[2].doctorId, doctor1.id);
    assert.equal(created.appointments[2].appointmentTypeId, type2.id);

    // Only ONE enquiry ticket and ONE confirmation (+ one doctor notification) for the whole series
    const tickets = await db
      .select()
      .from(enquiryTickets)
      .where(eq(enquiryTickets.organizationId, orgId));
    assert.equal(tickets.length, 1);
    assert.ok(created.appointments.every((a) => a.enquiryTicketId === tickets[0].id));

    const outboxRows = await db
      .select()
      .from(webhookOutbox)
      .where(eq(webhookOutbox.organizationId, orgId));
    const confirmedEvents = outboxRows.filter((e) => e.eventType === "appointment.confirmed");
    const doctorEvents = outboxRows.filter((e) => e.eventType === "appointment.doctor_notified");
    assert.equal(confirmedEvents.length, 1);
    assert.equal(doctorEvents.length, 1);

    // Series listing + detail
    const listed = await AppointmentDomainService.listSeries(orgId, { patientId: patient.id });
    assert.equal(listed.length, 1);
    assert.equal(listed[0].seriesId, created.seriesId);
    assert.equal(listed[0].totalSessions, 3);
    assert.equal(listed[0].status, "ACTIVE");

    const detail = await AppointmentDomainService.getSeriesById(orgId, created.seriesId);
    assert.ok(detail);
    assert.equal(detail.appointments.length, 3);
    assert.deepEqual(
      detail.appointments.map((a) => a.sessionNumber),
      [1, 2, 3]
    );

    // Complete session 1, then cancel remaining sessions (session 1 must be preserved)
    const completed = await AppointmentDomainService.updateAppointment(
      orgId,
      created.appointments[0].id,
      { status: "completed", consultationNotes: "Completed session 1", now: futureNow }
    );
    assert.equal(completed?.status, "completed");

    const cancelled = await AppointmentDomainService.cancelSeries(
      orgId,
      created.seriesId,
      { reason: "Patient paused therapy", now: futureNow },
      { userId: recUser.id, role: "receptionist", userEmail: recUser.email }
    );
    assert.ok(cancelled);
    assert.equal(cancelled.cancelledAppointments.length, 2);
    assert.equal(cancelled.skippedCount, 1);

    const afterCancel = await AppointmentDomainService.getSeriesById(orgId, created.seriesId);
    assert.ok(afterCancel);
    assert.equal(afterCancel.appointments[0].status, "completed");
    assert.equal(afterCancel.appointments[1].status, "cancelled");
    assert.equal(afterCancel.appointments[2].status, "cancelled");
    assert.deepEqual(
      afterCancel.appointments.map((a) => a.sessionNumber),
      [1, 2, 3]
    );
    assert.equal(afterCancel.summary.status, "COMPLETED");

    // Extend the series by 2 sessions: numbering continues at 4, totalSessions updates on all rows
    const extended = await AppointmentDomainService.extendSeries(
      orgId,
      created.seriesId,
      {
        sessions: [
          { appointmentDate: "2027-02-22", timeSlot: "10:00" },
          { appointmentDate: "2027-03-01", timeSlot: "10:00" },
        ],
        now: futureNow,
      },
      { userId: recUser.id, role: "receptionist", userEmail: recUser.email }
    );
    assert.ok(extended);
    assert.equal(extended.added.length, 2);
    assert.equal(extended.totalSessions, 5);
    assert.deepEqual(
      extended.added.map((a) => a.sessionNumber),
      [4, 5]
    );
    assert.ok(extended.added.every((a) => a.totalSessions === 5));
    assert.ok(extended.added.every((a) => a.enquiryTicketId === tickets[0].id));

    const afterExtend = await AppointmentDomainService.getSeriesById(orgId, created.seriesId);
    assert.ok(afterExtend);
    assert.equal(afterExtend.appointments.length, 5);
    assert.ok(afterExtend.appointments.every((a) => a.totalSessions === 5));
    assert.equal(afterExtend.summary.status, "ACTIVE");

    const session4 = extended.added[0];
    const session5 = extended.added[1];
    const rescheduled = await AppointmentDomainService.rescheduleSeries(
      orgId,
      created.seriesId,
      {
        sessions: [
          { appointmentId: session4.id, appointmentDate: "2027-02-23", timeSlot: "11:00" },
        ],
        reason: "Practitioner leave",
        practitionerApproved: true,
        now: futureNow,
      },
      { userId: ownerUser.id, role: "owner", userEmail: ownerUser.email }
    );
    assert.ok(rescheduled);
    assert.equal(rescheduled.rescheduled.length, 1);
    assert.equal(rescheduled.rescheduled[0].appointmentDate, "2027-02-23");
    assert.equal(rescheduled.rescheduled[0].timeSlot, "11:00");

    // Rescheduling session 5 onto session 4's new slot must fail with a slot conflict
    await assert.rejects(
      () =>
        AppointmentDomainService.rescheduleSeries(
          orgId,
          created.seriesId,
          {
            sessions: [
              { appointmentId: session5.id, appointmentDate: "2027-02-23", timeSlot: "11:00" },
            ],
            practitionerApproved: true,
            now: futureNow,
          },
          { userId: ownerUser.id, role: "owner", userEmail: ownerUser.email }
        ),
      SlotConflictError
    );
  });
});
