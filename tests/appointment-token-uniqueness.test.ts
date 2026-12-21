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
import { AppointmentDomainService } from "../services/domain/appointment-service";

describe("Daily Token Uniqueness & Sequential Assignment", () => {
  const createdOrgIds: string[] = [];

  after(async () => {
    for (const orgId of createdOrgIds) {
      await db.delete(organizations).where(eq(organizations.id, orgId));
    }
  });

  test("assigns sequential daily tokens, resets per date, and rejects duplicate (org, date, token) at the DB level", async () => {
    const orgId = crypto.randomUUID();
    createdOrgIds.push(orgId);

    await db.insert(organizations).values({
      id: orgId,
      name: "Token Uniqueness Clinic",
      slug: `token-${orgId.slice(0, 8)}`,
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
        fullName: "Token Sequence Patient",
        phone: "+919876543210",
        gender: "male",
        age: 34,
      })
      .returning();

    const [doctor] = await db
      .insert(doctors)
      .values({
        organizationId: orgId,
        primaryBranchId: branch.id,
        fullName: "Dr. Token Sequence",
        specialty: "General Ophthalmology",
      })
      .returning();

    await db.insert(doctorBranchAssignments).values({
      organizationId: orgId,
      doctorId: doctor.id,
      branchId: branch.id,
      assignmentMode: "PRIMARY",
      isActive: true,
    });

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

    const futureNow = new Date("2027-02-01T08:00:00Z"); // Monday 13:30 IST

    const book = (appointmentDate: string, timeSlot: string) =>
      AppointmentDomainService.createAppointment(orgId, {
        patientId: patient.id,
        doctorId: doctor.id,
        branchId: branch.id,
        department: "General OPD",
        appointmentDate,
        timeSlot,
        now: futureNow,
      });

    const first = await book("2027-02-02", "10:00");
    const second = await book("2027-02-02", "10:30");
    const nextDay = await book("2027-02-03", "10:00");

    assert.equal(first.appointment.tokenNumber, 1);
    assert.equal(second.appointment.tokenNumber, 2);
    assert.equal(
      nextDay.appointment.tokenNumber,
      1,
      "Token sequence must reset to 1 on a new calendar date"
    );

    // Raw duplicate token for the same (organization, appointmentDate) must be rejected by the
    // appointments_org_date_token_uidx unique index with Postgres 23505.
    let duplicateError: { code?: string; cause?: { code?: string }; constraint?: string } | null = null;
    try {
      await db.insert(appointments).values({
        organizationId: orgId,
        patientId: patient.id,
        doctorId: doctor.id,
        department: "General OPD",
        tokenNumber: 1,
        appointmentDate: "2027-02-02",
        timeSlot: "11:00",
      });
    } catch (err: unknown) {
      duplicateError = err as { code?: string; cause?: { code?: string }; constraint?: string };
    }

    assert.ok(duplicateError, "Duplicate token insert must be rejected");
    assert.strictEqual(
      duplicateError.code || duplicateError.cause?.code,
      "23505",
      "Duplicate token must violate appointments_org_date_token_uidx with code 23505"
    );
  });
});
