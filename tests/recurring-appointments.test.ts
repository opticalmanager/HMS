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
        { appointmentDate: "2027-01-04", timeSlot: "10:00" },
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
});
