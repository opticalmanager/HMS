import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { eq, and } from "drizzle-orm";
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
  carePlans,
  user,
} from "../db/schema";
import {
  AppointmentDomainService,
  SchedulingRuleError,
} from "../services/domain/appointment-service";
import {
  CarePlanDomainService,
  CarePlanValidationError,
} from "../services/domain/care-plan-service";
import { OpdDomainService } from "../services/domain/opd-service";
import { createEmptyWorkupData } from "../lib/validations/opd-workup";

describe("Care Plans (Phase 2): first-class plans, package billing & OPD therapies link", () => {
  const createdOrgIds: string[] = [];

  after(async () => {
    for (const orgId of createdOrgIds) {
      await db.delete(organizations).where(eq(organizations.id, orgId));
    }
  });

  test("auto-creates a care plan for a recurring series, syncs progress, supports updates and package invoicing, and enforces tenant isolation", async () => {
    const orgA = crypto.randomUUID();
    const orgB = crypto.randomUUID();
    createdOrgIds.push(orgA, orgB);

    await db.insert(organizations).values([
      { id: orgA, name: "Care Plan Clinic A", slug: `cp-a-${orgA.slice(0, 8)}` },
      { id: orgB, name: "Care Plan Clinic B", slug: `cp-b-${orgB.slice(0, 8)}` },
    ]);

    const ts = Date.now();
    const [ownerUser] = await db
      .insert(user)
      .values({ name: "Care Plan Owner", email: `cp-owner-${ts}@test.local`, emailVerified: true })
      .returning();

    const [branch] = await db
      .insert(branches)
      .values({
        organizationId: orgA,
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
        organizationId: orgA,
        uhid: `UHID-CP-${ts}`,
        fullName: "Care Plan Patient",
        phone: "+919876543212",
        gender: "female",
        age: 12,
      })
      .returning();

    const [doctor] = await db
      .insert(doctors)
      .values({
        organizationId: orgA,
        primaryBranchId: branch.id,
        fullName: "Dr. Care Plan Therapist",
        specialty: "Vision Therapy",
      })
      .returning();

    await db.insert(doctorBranchAssignments).values({
      organizationId: orgA,
      doctorId: doctor.id,
      branchId: branch.id,
      assignmentMode: "PRIMARY",
      isActive: true,
    });

    await db.insert(doctorSchedules).values(
      [1, 2, 3, 4, 5, 6].map((dow) => ({
        organizationId: orgA,
        doctorId: doctor.id,
        branchId: branch.id,
        dayOfWeek: dow,
        startTime: "09:00",
        endTime: "18:00",
        slotDurationMinutes: 30,
        isActive: true,
      }))
    );

    const [type] = await db
      .insert(appointmentTypes)
      .values({
        organizationId: orgA,
        code: "VISION_THERAPY",
        name: "Vision Therapy Session",
        category: "THERAPY",
        durationMinutes: 30,
      })
      .returning();

    const futureNow = new Date("2027-01-01T08:00:00Z");
    const actor = { userId: ownerUser.id, role: "owner" as const, userEmail: ownerUser.email };

    const created = await AppointmentDomainService.createRecurringAppointments(
      orgA,
      {
        patientId: patient.id,
        doctorId: doctor.id,
        branchId: branch.id,
        appointmentTypeId: type.id,
        department: "Vision Therapy",
        now: futureNow,
      },
      [
        { appointmentDate: "2027-02-01", timeSlot: "10:00" },
        { appointmentDate: "2027-02-08", timeSlot: "10:00" },
        { appointmentDate: "2027-02-15", timeSlot: "10:00" },
      ],
      actor
    );

    // Care plan row is created atomically with id = seriesId
    const [planRow] = await db
      .select()
      .from(carePlans)
      .where(and(eq(carePlans.organizationId, orgA), eq(carePlans.id, created.seriesId)));
    assert.ok(planRow, "Expected a care_plans row for the new series");
    assert.equal(planRow.status, "ACTIVE");
    assert.equal(planRow.totalSessions, 3);
    assert.equal(planRow.startDate, "2027-02-01");
    assert.equal(planRow.endDate, "2027-02-15");
    assert.equal(planRow.planName, "Vision Therapy Session Care Plan");
    assert.equal(planRow.source, "DIRECT");
    assert.equal(planRow.patientId, patient.id);
    assert.equal(planRow.doctorId, doctor.id);

    // Listing + detail include live progress and joined names
    const listed = await CarePlanDomainService.listCarePlans(orgA, { patientId: patient.id });
    assert.equal(listed.length, 1);
    assert.equal(listed[0].id, created.seriesId);
    assert.equal(listed[0].patientName, "Care Plan Patient");
    assert.equal(listed[0].doctorName, "Dr. Care Plan Therapist");
    assert.equal(listed[0].appointmentTypeName, "Vision Therapy Session");
    assert.equal(listed[0].progress.completedSessions, 0);
    assert.equal(listed[0].progress.upcomingSessions, 3);
    assert.equal(listed[0].progress.status, "ACTIVE");

    const detail = await CarePlanDomainService.getCarePlanById(orgA, created.seriesId);
    assert.ok(detail);
    assert.equal(detail.appointments.length, 3);
    assert.equal(detail.carePlan.id, created.seriesId);
    assert.equal(detail.invoice, null);

    // Update metadata + package price
    const updated = await CarePlanDomainService.updateCarePlan(
      orgA,
      created.seriesId,
      {
        planName: "Binocular Vision Therapy Plan",
        diagnosis: "Convergence insufficiency",
        notes: "Weekly review after session 3",
        packagePrice: 4500,
      },
      actor
    );
    assert.ok(updated);
    assert.equal(updated.planName, "Binocular Vision Therapy Plan");
    assert.equal(updated.diagnosis, "Convergence insufficiency");
    assert.equal(updated.packagePrice, "4500.00");

    // Session count for a scheduled plan is managed by Extend Plan / Cancel Remaining
    await assert.rejects(
      () =>
        CarePlanDomainService.updateCarePlan(
          orgA,
          created.seriesId,
          { totalSessions: 5 },
          actor
        ),
      (err: unknown) =>
        err instanceof CarePlanValidationError && err.code === "TOTAL_SESSIONS_MANAGED"
    );

    // Package invoice: created, issued, linked back to the plan
    const invoiced = await CarePlanDomainService.createPackageInvoice(
      orgA,
      created.seriesId,
      {},
      actor
    );
    assert.ok(invoiced);
    assert.equal(invoiced.alreadyInvoiced, false);
    assert.equal(invoiced.invoice.status, "ISSUED");
    assert.equal(invoiced.invoice.grandTotal, "4500.00");
    assert.equal(invoiced.carePlan.invoiceId, invoiced.invoice.id);
    assert.equal(invoiced.carePlan.billingStatus, "INVOICED");

    // Idempotent replay returns the same invoice
    const invoicedAgain = await CarePlanDomainService.createPackageInvoice(
      orgA,
      created.seriesId,
      {},
      actor
    );
    assert.ok(invoicedAgain);
    assert.equal(invoicedAgain.alreadyInvoiced, true);
    assert.equal(invoicedAgain.invoice.id, invoiced.invoice.id);

    // Package price is locked once the invoice is issued
    await assert.rejects(
      () =>
        CarePlanDomainService.updateCarePlan(
          orgA,
          created.seriesId,
          { packagePrice: 5000 },
          actor
        ),
      (err: unknown) =>
        err instanceof CarePlanValidationError && err.code === "PACKAGE_PRICE_LOCKED"
    );

    const detailWithInvoice = await CarePlanDomainService.getCarePlanById(orgA, created.seriesId);
    assert.ok(detailWithInvoice);
    assert.ok(detailWithInvoice.invoice);
    assert.equal(detailWithInvoice.carePlan.billingStatus, "INVOICED");
    assert.equal(detailWithInvoice.carePlan.invoiceNumber, invoiced.invoice.invoiceNumber);

    // Completing session 1 syncs care plan progress
    const completed = await AppointmentDomainService.updateAppointment(
      orgA,
      created.appointments[0].id,
      { status: "completed", consultationNotes: "Session 1 completed", now: futureNow },
      actor
    );
    assert.equal(completed?.status, "completed");
    const afterComplete = await CarePlanDomainService.getCarePlanById(orgA, created.seriesId);
    assert.ok(afterComplete);
    assert.equal(afterComplete.progress.completedSessions, 1);
    assert.equal(afterComplete.progress.upcomingSessions, 2);
    assert.equal(afterComplete.progress.status, "ACTIVE");

    // Cancelling remaining sessions syncs care plan status to COMPLETED (session 1 preserved)
    const cancelled = await AppointmentDomainService.cancelSeries(
      orgA,
      created.seriesId,
      { reason: "Patient paused therapy", now: futureNow },
      actor
    );
    assert.ok(cancelled);
    assert.equal(cancelled.cancelledAppointments.length, 2);
    const afterCancel = await CarePlanDomainService.getCarePlanById(orgA, created.seriesId);
    assert.ok(afterCancel);
    assert.equal(afterCancel.progress.completedSessions, 1);
    assert.equal(afterCancel.progress.cancelledSessions, 2);
    assert.equal(afterCancel.progress.status, "COMPLETED");
    assert.equal(afterCancel.carePlan.status, "COMPLETED");

    // Tenant isolation: clinic B cannot list, read, update or invoice clinic A's care plan
    const otherList = await CarePlanDomainService.listCarePlans(orgB);
    assert.equal(otherList.length, 0);
    assert.equal(await CarePlanDomainService.getCarePlanById(orgB, created.seriesId), null);
    assert.equal(
      await CarePlanDomainService.updateCarePlan(
        orgB,
        created.seriesId,
        { planName: "Hack" },
        actor
      ),
      null
    );
    assert.equal(
      await CarePlanDomainService.createPackageInvoice(orgB, created.seriesId, {}, actor),
      null
    );
  });

  test("OPD finalize auto-creates a DRAFT care plan from therapiesJson and scheduling it activates the plan", async () => {
    const orgId = crypto.randomUUID();
    createdOrgIds.push(orgId);

    await db.insert(organizations).values({
      id: orgId,
      name: "OPD Care Plan Clinic",
      slug: `cp-opd-${orgId.slice(0, 8)}`,
    });

    const ts = Date.now();
    const [ownerUser] = await db
      .insert(user)
      .values({ name: "OPD Owner", email: `cp-opd-owner-${ts}@test.local`, emailVerified: true })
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
        uhid: `UHID-OPD-CP-${ts}`,
        fullName: "OPD Therapy Patient",
        phone: "+919876543213",
        gender: "male",
        age: 9,
      })
      .returning();

    const [doctor] = await db
      .insert(doctors)
      .values({
        organizationId: orgId,
        primaryBranchId: branch.id,
        fullName: "Dr. OPD Therapist",
        specialty: "Vision Therapy",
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

    const [type] = await db
      .insert(appointmentTypes)
      .values({
        organizationId: orgId,
        code: "VISION_THERAPY",
        name: "Vision Therapy Session",
        category: "THERAPY",
        durationMinutes: 30,
      })
      .returning();

    const [appt] = await db
      .insert(appointments)
      .values({
        organizationId: orgId,
        branchId: branch.id,
        patientId: patient.id,
        doctorId: doctor.id,
        appointmentTypeId: type.id,
        department: "Vision Therapy",
        tokenNumber: 1,
        appointmentDate: "2027-01-25",
        timeSlot: "09:00",
        status: "arrived",
      })
      .returning();

    // 1. Finalized Copilot dictation with therapies auto-creates a DRAFT care plan
    const finalized = await OpdDomainService.saveCopilotDictationWorkup(orgId, {
      patientId: patient.id,
      doctorId: doctor.id,
      appointmentId: appt.id,
      chiefComplaint: "Eye strain while reading",
      diagnosis: "Convergence insufficiency",
      clinicalSummary: "Patient presents with eye strain and convergence insufficiency.",
      therapies: [
        {
          therapyName: "Vision Therapy",
          frequency: "Weekly",
          duration: "12 weeks",
          instructions: "Home exercises daily",
        },
      ],
      status: "FINALIZED",
    });
    assert.equal(finalized.status, "FINALIZED");

    const opdPlans = await db
      .select()
      .from(carePlans)
      .where(
        and(
          eq(carePlans.organizationId, orgId),
          eq(carePlans.opdConsultationId, finalized.id)
        )
      );
    assert.equal(opdPlans.length, 1);
    const opdPlan = opdPlans[0];
    assert.equal(opdPlan.status, "DRAFT");
    assert.equal(opdPlan.source, "OPD_CONSULTATION");
    assert.equal(opdPlan.totalSessions, 0);
    assert.equal(opdPlan.planName, "Vision Therapy Care Plan");
    assert.equal(opdPlan.department, "Vision Therapy");
    assert.equal(opdPlan.doctorId, doctor.id);
    assert.equal(opdPlan.therapiesJson.length, 1);
    assert.equal(opdPlan.therapiesJson[0].therapyName, "Vision Therapy");
    assert.equal(opdPlan.therapiesJson[0].frequency, "Weekly");

    // 2. Re-finalizing the same consultation does not duplicate the care plan
    await OpdDomainService.saveCopilotDictationWorkup(orgId, {
      patientId: patient.id,
      doctorId: doctor.id,
      appointmentId: appt.id,
      therapies: [{ therapyName: "Vision Therapy", frequency: "Weekly" }],
      status: "FINALIZED",
    });
    const opdPlansAfter = await db
      .select()
      .from(carePlans)
      .where(
        and(
          eq(carePlans.organizationId, orgId),
          eq(carePlans.opdConsultationId, finalized.id)
        )
      );
    assert.equal(opdPlansAfter.length, 1);

    // 3. Scheduling the DRAFT care plan activates it (id = seriesId)
    const futureNow = new Date("2027-01-01T08:00:00Z");
    const actor = { userId: ownerUser.id, role: "owner" as const, userEmail: ownerUser.email };
    const scheduled = await AppointmentDomainService.createRecurringAppointments(
      orgId,
      {
        patientId: patient.id,
        doctorId: doctor.id,
        branchId: branch.id,
        appointmentTypeId: type.id,
        department: "Vision Therapy",
        carePlanId: opdPlan.id,
        now: futureNow,
      },
      [
        { appointmentDate: "2027-02-01", timeSlot: "10:00" },
        { appointmentDate: "2027-02-08", timeSlot: "10:00" },
      ],
      actor
    );
    assert.equal(scheduled.seriesId, opdPlan.id);

    const activated = await CarePlanDomainService.getCarePlanById(orgId, opdPlan.id);
    assert.ok(activated);
    assert.equal(activated.carePlan.status, "ACTIVE");
    assert.equal(activated.carePlan.totalSessions, 2);
    assert.equal(activated.carePlan.startDate, "2027-02-01");
    assert.equal(activated.carePlan.endDate, "2027-02-08");
    assert.equal(activated.appointments.length, 2);
    assert.equal(activated.progress.upcomingSessions, 2);

    // 4. Scheduling the same care plan again is rejected
    await assert.rejects(
      () =>
        AppointmentDomainService.createRecurringAppointments(
          orgId,
          {
            patientId: patient.id,
            doctorId: doctor.id,
            branchId: branch.id,
            appointmentTypeId: type.id,
            department: "Vision Therapy",
            carePlanId: opdPlan.id,
            now: futureNow,
          },
          [
            { appointmentDate: "2027-02-15", timeSlot: "10:00" },
            { appointmentDate: "2027-02-22", timeSlot: "10:00" },
          ],
          actor
        ),
      (err: unknown) =>
        err instanceof SchedulingRuleError && err.code === "CARE_PLAN_ALREADY_SCHEDULED"
    );

    // 5. Standalone DRAFT care plan can be created, edited and invoiced
    const standalone = await CarePlanDomainService.createCarePlan(
      orgId,
      {
        patientId: patient.id,
        doctorId: doctor.id,
        branchId: branch.id,
        department: "Vision Therapy",
        planName: "Custom Orthoptic Plan",
        totalSessions: 4,
        packagePrice: 2000,
      },
      actor
    );
    assert.equal(standalone.status, "DRAFT");
    assert.equal(standalone.totalSessions, 4);

    const edited = await CarePlanDomainService.updateCarePlan(
      orgId,
      standalone.id,
      { totalSessions: 6, notes: "Extended after review" },
      actor
    );
    assert.ok(edited);
    assert.equal(edited.totalSessions, 6);

    const standaloneInvoice = await CarePlanDomainService.createPackageInvoice(
      orgId,
      standalone.id,
      {},
      actor
    );
    assert.ok(standaloneInvoice);
    assert.equal(standaloneInvoice.invoice.status, "ISSUED");
    assert.equal(standaloneInvoice.invoice.grandTotal, "2000.00");
  });
});
