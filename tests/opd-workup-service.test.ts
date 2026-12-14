import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../lib/drizzle";
import {
  organizations,
  patients,
  doctors,
  appointments,
  appointmentTypes,
  opdConsultations,
} from "../db/schema";
import {
  OPD_WORKUP_REASONS,
  createEmptyWorkupData,
  validateWorkupData,
  inferWorkupReasonFromAppointmentType,
} from "../lib/validations/opd-workup";
import {
  OpdDomainService,
  OpdNotFoundError,
} from "../services/domain/opd-service";

describe("OPD Reason-Driven Clinical Workups", () => {
  const createdOrgIds: string[] = [];

  after(async () => {
    for (const orgId of createdOrgIds) {
      await db.delete(organizations).where(eq(organizations.id, orgId));
    }
  });

  test("validates factory empty payloads for all 6 OPD workup reasons", () => {
    for (const reason of OPD_WORKUP_REASONS) {
      const payload = createEmptyWorkupData(reason);
      const parsed = validateWorkupData(reason, payload);
      assert.equal(parsed.success, true, `Expected ${reason} empty payload to validate`);
    }
  });

  test("infers correct OPD workup reason from appointment type code & name", () => {
    assert.equal(inferWorkupReasonFromAppointmentType("VISION_THERAPY"), "ORTHOPTICS_BV");
    assert.equal(inferWorkupReasonFromAppointmentType("AMBLYOPIA_THERAPY"), "ORTHOPTICS_BV");
    assert.equal(inferWorkupReasonFromAppointmentType("MYOPIA_MGMT"), "MYOPIA_CASE_SHEET");
    assert.equal(inferWorkupReasonFromAppointmentType("SPECIALTY_CONTACT_LENS"), "SCLERAL_LENS");
    assert.equal(inferWorkupReasonFromAppointmentType("RGP_FITTING"), "RGP_LENS");
    assert.equal(inferWorkupReasonFromAppointmentType("SOFT_LENS_FIT"), "SOFT_CONTACT_LENS");
    assert.equal(inferWorkupReasonFromAppointmentType("GEN_EYE_CONSULT"), "GENERAL_OPD");
  });

  test("persists, retrieves, finalizes, and tenant-isolates OPD workups in PostgreSQL", async () => {
    const orgA = crypto.randomUUID();
    const orgB = crypto.randomUUID();
    createdOrgIds.push(orgA, orgB);

    await db.insert(organizations).values([
      { id: orgA, name: "Clinic A Test", slug: `clinic-a-${orgA.slice(0, 8)}` },
      { id: orgB, name: "Clinic B Test", slug: `clinic-b-${orgB.slice(0, 8)}` },
    ]);

    const [patient] = await db
      .insert(patients)
      .values({
        organizationId: orgA,
        uhid: `UHID-${Date.now()}`,
        fullName: "Test Myopia Patient",
        phone: "+919999999999",
        gender: "male",
        age: 14,
      })
      .returning();

    const [doctor] = await db
      .insert(doctors)
      .values({
        organizationId: orgA,
        fullName: "Dr. Rajeev Prasad",
        specialty: "Optometry",
      })
      .returning();

    const [atype] = await db
      .insert(appointmentTypes)
      .values({
        organizationId: orgA,
        code: "MYOPIA_MGMT",
        name: "Myopia Management Assessment",
      })
      .returning();

    const [appt] = await db
      .insert(appointments)
      .values({
        organizationId: orgA,
        patientId: patient.id,
        doctorId: doctor.id,
        appointmentTypeId: atype.id,
        department: "Optometry",
        tokenNumber: 101,
        appointmentDate: "2026-12-05",
        timeSlot: "10:00",
        status: "arrived",
      })
      .returning();

    // 1. Initial load infers MYOPIA_CASE_SHEET from appointmentType
    const initial = await OpdDomainService.getConsultationByAppointment(orgA, appt.id);
    assert.equal(initial.inferredReason, "MYOPIA_CASE_SHEET");
    assert.equal(initial.consultation, null);

    // 2. Save Myopia Case Sheet draft
    const myopiaData = createEmptyWorkupData("MYOPIA_CASE_SHEET");
    if ("ageOfApparentOnsetYears" in myopiaData) {
      myopiaData.ageOfApparentOnsetYears = "9";
      myopiaData.antiMyopiaStrategy = "Low-Dose Atropine (0.01% / 0.05%)";
    }

    const saved = await OpdDomainService.upsertConsultationWorkup(orgA, {
      appointmentId: appt.id,
      patientId: patient.id,
      doctorId: doctor.id,
      workupReason: "MYOPIA_CASE_SHEET",
      workupData: myopiaData as unknown as Record<string, unknown>,
    });

    assert.equal(saved.workupReason, "MYOPIA_CASE_SHEET");
    assert.equal(saved.status, "DRAFT");
    assert.equal((saved.workupDataJson as any).ageOfApparentOnsetYears, "9");

    // 2b. Save a second workup page (GENERAL_OPD) for the same appointment without overwriting Myopia
    const generalData = createEmptyWorkupData("GENERAL_OPD");
    if ("chiefComplaint" in generalData) {
      generalData.chiefComplaint = "Blurred distance vision";
    }
    const savedGeneral = await OpdDomainService.upsertConsultationWorkup(orgA, {
      appointmentId: appt.id,
      patientId: patient.id,
      doctorId: doctor.id,
      workupReason: "GENERAL_OPD",
      workupData: generalData as unknown as Record<string, unknown>,
    });

    const multiLoaded = await OpdDomainService.getConsultationByAppointment(orgA, appt.id);
    assert.equal(multiLoaded.consultations.length, 2);
    assert.ok(multiLoaded.consultations.some((c) => c.workupReason === "MYOPIA_CASE_SHEET"));
    assert.ok(multiLoaded.consultations.some((c) => c.workupReason === "GENERAL_OPD"));

    // 3. Tenant B cannot access or finalize Clinic A's records
    await assert.rejects(
      () => OpdDomainService.getConsultationByAppointment(orgB, appt.id),
      OpdNotFoundError
    );
    await assert.rejects(
      () => OpdDomainService.finalizeConsultationWorkup(orgB, saved.id),
      OpdNotFoundError
    );

    // 4. Finalize marks consultation & sibling sheets FINALIZED and appointment completed
    const finalized = await OpdDomainService.finalizeConsultationWorkup(orgA, saved.id);
    assert.equal(finalized.status, "FINALIZED");
    assert.ok(finalized.finalizedAt);

    const afterFinalize = await OpdDomainService.getConsultationByAppointment(orgA, appt.id);
    assert.ok(afterFinalize.consultations.every((c) => c.status === "FINALIZED"));

    const [updatedAppt] = await db
      .select({ status: appointments.status })
      .from(appointments)
      .where(eq(appointments.id, appt.id));
    assert.equal(updatedAppt.status, "completed");

    // 5. History returns saved workup sheets
    const history = await OpdDomainService.listPatientWorkupHistory(orgA, patient.id);
    assert.equal(history.length, 2);
    assert.ok(history.some((h) => h.id === saved.id));
    assert.ok(history.some((h) => h.id === savedGeneral.id));

    // Explicit cleanup check
    await db.delete(opdConsultations).where(eq(opdConsultations.organizationId, orgA));
  });
});
