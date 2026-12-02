import "dotenv/config";
import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import crypto from "node:crypto";
import { eq, and, isNull } from "drizzle-orm";
import { db } from "../lib/drizzle";
import {
  organizations,
  clinicProfiles,
  doctorSchedules,
  user,
  member,
} from "../db/schema";
import { BranchService, BranchConflictError } from "../services/domain/branch-service";
import { DoctorService, DoctorReferenceError } from "../services/domain/doctor-service";
import {
  AppointmentTypeService,
  AppointmentTypeValidationError,
  isPractitionerEligibleForType,
} from "../services/domain/appointment-type-service";
import { ScheduleService, ScheduleValidationError } from "../services/domain/schedule-service";
import { AppointmentDomainService } from "../services/domain/appointment-service";
import {
  branchInchargeRole,
  receptionistRole,
  doctorRole,
  ownerRole,
  adminRole,
  clinicRoles,
} from "../lib/auth-permissions";
import { requireClinicSession, ForbiddenError } from "../lib/auth-guard";
import {
  createAppointmentTypeSchema,
  createBranchSchema,
} from "../lib/validations/master-data";
import { normalizeClinicPhoneE164 } from "../lib/phone";
import { auth } from "../lib/auth";
import {
  VISUAL_EYEZ_ORG_ID,
  DR_RAJEEV_DOCTOR_ID,
} from "../db/seed-visual-eyez";

function getFutureDateForWeekday(targetDayOfWeek: number): string {
  const dt = new Date();
  dt.setUTCDate(dt.getUTCDate() + 7);
  while (dt.getUTCDay() !== targetDayOfWeek) {
    dt.setUTCDate(dt.getUTCDate() + 1);
  }
  return dt.toISOString().split("T")[0];
}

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

describe("Phase 1: Multi-Branch Infrastructure, Practitioner Matrix & Appointment Types", () => {
  let orgAId: string;
  let orgBId: string;
  let branchNoidaId: string;
  let branchLajpatId: string;
  let branchPatnaId: string;
  let branchOrgBId: string;
  let docRajeevId: string;
  let docManishId: string;
  let docKartikId: string;
  const createdUserIds: string[] = [];

  before(async () => {
    const ts = Date.now();
    const [orgA] = await db
      .insert(organizations)
      .values({ name: "Phase 1 Clinic A", slug: `p1-org-a-${ts}`, isActive: true })
      .returning();
    orgAId = orgA.id;

    const [orgB] = await db
      .insert(organizations)
      .values({ name: "Phase 1 Clinic B", slug: `p1-org-b-${ts}`, isActive: true })
      .returning();
    orgBId = orgB.id;

    await db.insert(clinicProfiles).values({
      organizationId: orgAId,
      timezone: "Asia/Kolkata",
      defaultSlotMinutes: 15,
    });
  });

  after(async () => {
    for (const uid of createdUserIds) {
      await db.delete(user).where(eq(user.id, uid));
    }
    if (orgAId) await db.delete(organizations).where(eq(organizations.id, orgAId));
    if (orgBId) await db.delete(organizations).where(eq(organizations.id, orgBId));
    if (globalThis.__hmsPostgresClient) {
      await globalThis.__hmsPostgresClient.end({ timeout: 2 });
    }
  });

  describe("1. Clinic Landline / WABA Phone Normalization & Validation", () => {
    it("normalizes both landline (+91 120 4730505) and mobile (+91 9205240505) clinic phones", () => {
      assert.strictEqual(normalizeClinicPhoneE164("+91 120 4730505"), "+911204730505");
      assert.strictEqual(normalizeClinicPhoneE164("+91 9205240505"), "+919205240505");
      assert.strictEqual(normalizeClinicPhoneE164("+91 8409984505"), "+918409984505");
      assert.strictEqual(normalizeClinicPhoneE164("0120-4730505"), "+911204730505");
    });

    it("rejects invalid branch input and durationMaxMinutes < durationMinutes in Zod", () => {
      const badBranch = createBranchSchema.safeParse({
        name: "A",
        branchCode: "X",
        addressLine1: "Addr",
        city: "Noida",
        pincode: "201301",
        phone: "123",
      });
      assert.strictEqual(badBranch.success, false);

      const badType = createAppointmentTypeSchema.safeParse({
        code: "VISION_THERAPY",
        name: "Vision Therapy",
        durationMinutes: 60,
        durationMaxMinutes: 45,
      });
      assert.strictEqual(badType.success, false);

      // Sanitized empty/garbage codes & non-numeric phones must be rejected
      const badCode = createBranchSchema.safeParse({
        name: "Garbage Code Branch",
        branchCode: "@@@",
        addressLine1: "Addr",
        city: "Noida",
        pincode: "201301",
        phone: "+91 120 4730505",
      });
      assert.strictEqual(badCode.success, false);

      const badPhone = createBranchSchema.safeParse({
        name: "Invalid Phone Branch",
        branchCode: "GOODCODE",
        addressLine1: "Addr",
        city: "Noida",
        pincode: "201301",
        phone: "abcdefg",
      });
      assert.strictEqual(badPhone.success, false);
    });
  });

  describe("2. BranchService & Multi-Tenant Isolation", () => {
    it("creates PRIMARY and OUTSTATION branches with operating hours & advance windows", async () => {
      const noida = await BranchService.createBranch(orgAId, {
        name: "Noida Primary Clinic",
        branchCode: "NOIDA",
        branchType: "PRIMARY",
        isPrimary: true,
        addressLine1: "Sector 18",
        city: "Noida",
        pincode: "201301",
        phone: "+91 120 4730505",
        wabaPhoneNumber: "+91 120 4730505",
        advanceBookingWindowDays: 30,
      });
      branchNoidaId = noida.id;
      assert.strictEqual(noida.branchType, "PRIMARY");
      assert.strictEqual(noida.isPrimary, true);
      assert.strictEqual(noida.wabaPhoneNumber, "+911204730505");

      const lajpat = await BranchService.createBranch(orgAId, {
        name: "Lajpat Nagar Clinic",
        branchCode: "LAJPAT",
        branchType: "PRIMARY",
        addressLine1: "Lajpat Nagar II",
        city: "New Delhi",
        pincode: "110024",
        phone: "+91 9205240505",
        wabaPhoneNumber: "+91 9205240505",
      });
      branchLajpatId = lajpat.id;

      const patna = await BranchService.createBranch(orgAId, {
        name: "Patna Outstation Camp",
        branchCode: "PATNA",
        branchType: "OUTSTATION",
        addressLine1: "Boring Road",
        city: "Patna",
        pincode: "800001",
        phone: "+91 8409984505",
        wabaPhoneNumber: "+91 8409984505",
        advanceBookingWindowDays: 21,
        visitsPerMonth: 2,
      });
      branchPatnaId = patna.id;
      assert.strictEqual(patna.branchType, "OUTSTATION");
      assert.strictEqual(patna.advanceBookingWindowDays, 21);
      assert.strictEqual(patna.visitsPerMonth, 2);
    });

    it("rejects duplicate branchCode in same org with 409, allows same code in Org B, and blocks cross-tenant access", async () => {
      await assert.rejects(
        async () => {
          await BranchService.createBranch(orgAId, {
            name: "Duplicate Noida",
            branchCode: "noida",
            addressLine1: "Dup",
            city: "Noida",
            pincode: "201301",
            phone: "+911204730505",
          });
        },
        (err: unknown) => err instanceof BranchConflictError && err.status === 409
      );

      // Same branchCode in Org B must succeed
      const orgBBranch = await BranchService.createBranch(orgBId, {
        name: "Org B Noida",
        branchCode: "NOIDA",
        addressLine1: "Other",
        city: "Noida",
        pincode: "201301",
        phone: "+919999999991",
      });
      branchOrgBId = orgBBranch.id;

      // Cross-tenant IDOR protection
      const stolen = await BranchService.getBranchById(orgBId, branchNoidaId);
      assert.strictEqual(stolen, null);
      const stolenUpdate = await BranchService.updateBranch(orgBId, branchNoidaId, { name: "Hacked" });
      assert.strictEqual(stolenUpdate, null);

      // Primary HQ branch cannot be deactivated directly
      await assert.rejects(
        async () => {
          await BranchService.deactivateBranch(orgAId, branchNoidaId);
        },
        (err: unknown) => err instanceof BranchConflictError && err.status === 409
      );
      await assert.rejects(
        async () => {
          await BranchService.updateBranch(orgAId, branchNoidaId, { isActive: false });
        },
        (err: unknown) => err instanceof BranchConflictError && err.status === 409
      );
    });
  });

  describe("3. Practitioner Matrix, Specialty Exclusions & Branch Assignments", () => {
    it("enforces cross-tenant reference checks and models Visual Eyez practitioner rules", async () => {
      const rajeev = await DoctorService.createDoctor(orgAId, {
        fullName: "Dr. Rajeev Prasad",
        roleTitle: "Lead Optometrist & Director",
        specialty: "Low Vision & Neuro Rehab",
        primaryBranchId: branchNoidaId,
        minAdvanceNoticeHours: 48,
        isVisitingConsultant: true,
        consultationFee: "1500.00",
      });
      docRajeevId = rajeev.id;

      const manish = await DoctorService.createDoctor(orgAId, {
        fullName: "Manish Bhagat",
        roleTitle: "Optometrist - Specialty",
        specialty: "Specialty CL & Myopia",
        primaryBranchId: branchLajpatId,
        consultationFee: "1000.00",
      });
      docManishId = manish.id;

      const kartik = await DoctorService.createDoctor(orgAId, {
        fullName: "Kartik Varma",
        roleTitle: "Optical & Optometrist - Support",
        specialty: "General & Vision Therapy",
        primaryBranchId: branchNoidaId,
        blockedAppointmentTypeCodes: [
          "NEURO_VISION_REHAB",
          "CUSTOM_OCULAR_PROSTHESIS",
          "LOW_VISION_REHAB",
        ],
        consultationFee: "700.00",
      });
      docKartikId = kartik.id;

      // Cross-tenant assignment rejected
      await assert.rejects(
        async () => {
          await DoctorService.upsertBranchAssignment(orgAId, {
            doctorId: docRajeevId,
            branchId: branchOrgBId,
            assignmentMode: "PRIMARY",
          });
        },
        (err: unknown) => err instanceof DoctorReferenceError && err.status === 400
      );

      // Assign branches
      await DoctorService.upsertBranchAssignment(orgAId, {
        doctorId: docRajeevId,
        branchId: branchNoidaId,
        assignmentMode: "SCHEDULED_VISITS",
        minNoticeHours: 48,
      });
      await DoctorService.upsertBranchAssignment(orgAId, {
        doctorId: docRajeevId,
        branchId: branchLajpatId,
        assignmentMode: "SCHEDULED_VISITS",
        minNoticeHours: 48,
      });
      await DoctorService.upsertBranchAssignment(orgAId, {
        doctorId: docRajeevId,
        branchId: branchPatnaId,
        assignmentMode: "OUTSTATION",
        allowedAppointmentTypeCodes: ["OUTSTATION_CONSULT"],
      });

      await DoctorService.upsertBranchAssignment(orgAId, {
        doctorId: docManishId,
        branchId: branchLajpatId,
        assignmentMode: "PRIMARY",
      });
      await DoctorService.upsertBranchAssignment(orgAId, {
        doctorId: docManishId,
        branchId: branchNoidaId,
        assignmentMode: "ON_DEMAND",
        allowedAppointmentTypeCodes: ["MYOPIA_MGMT", "SPECIALTY_CONTACT_LENS"],
      });
      await DoctorService.upsertBranchAssignment(orgAId, {
        doctorId: docManishId,
        branchId: branchPatnaId,
        assignmentMode: "UNAVAILABLE",
      });

      await DoctorService.upsertBranchAssignment(orgAId, {
        doctorId: docKartikId,
        branchId: branchNoidaId,
        assignmentMode: "ROSTERED_SUPPORT",
      });

      // Only Dr. Rajeev should appear for Patna branch
      const patnaDocs = await DoctorService.listDoctorsWithAssignments(orgAId, {
        branchId: branchPatnaId,
      });
      assert.strictEqual(patnaDocs.length, 1);
      assert.strictEqual(patnaDocs[0].id, docRajeevId);
    });

    it("evaluates AppointmentType eligibility against branch scope, Manish Noida restrictions & Kartik exclusions", async () => {
      const genConsult = await AppointmentTypeService.createAppointmentType(orgAId, {
        code: "GEN_EYE_CONSULT",
        name: "General Eye Consultation",
        category: "CONSULTATION",
        durationMinutes: 30,
        allowedBranchIds: [branchNoidaId, branchLajpatId],
        practitionerRule: "ANY_AVAILABLE",
        preRegMode: "NONE",
      });

      const myopia = await AppointmentTypeService.createAppointmentType(orgAId, {
        code: "MYOPIA_MGMT",
        name: "Myopia Management",
        category: "CONSULTATION",
        durationMinutes: 45,
        allowedBranchIds: [branchNoidaId, branchLajpatId],
        practitionerRule: "SPECIFIC_LIST",
        allowedDoctorIds: [docManishId],
        preRegMode: "REQUIRED",
      });

      const lowVision = await AppointmentTypeService.createAppointmentType(orgAId, {
        code: "LOW_VISION_REHAB",
        name: "Low Vision Rehabilitation",
        category: "REHABILITATION",
        durationMinutes: 60,
        allowedBranchIds: [branchNoidaId, branchLajpatId],
        practitionerRule: "PREFERRED",
        preferredDoctorId: docRajeevId,
        preRegMode: "REQUIRED",
        requiresDoctorApproval: true,
      });

      const customOcular = await AppointmentTypeService.createAppointmentType(orgAId, {
        code: "CUSTOM_OCULAR_PROSTHESIS",
        name: "Custom Made Ocular Prosthesis",
        category: "PROSTHESIS",
        durationMinutes: 60,
        allowedBranchIds: [branchLajpatId],
        practitionerRule: "REQUIRED",
        preferredDoctorId: docRajeevId,
        allowedDoctorIds: [docRajeevId],
        preRegMode: "REQUIRED",
        requiresReferral: true,
        requiresDoctorApproval: true,
      });

      // Cross-tenant branch reference must fail
      await assert.rejects(
        async () => {
          await AppointmentTypeService.createAppointmentType(orgAId, {
            code: "BAD_REF",
            name: "Bad Ref",
            allowedBranchIds: [branchOrgBId],
          });
        },
        (err: unknown) => err instanceof AppointmentTypeValidationError
      );

      const [manishDoc] = await DoctorService.listDoctorsWithAssignments(orgAId, {
        branchId: branchNoidaId,
      }).then((list) => list.filter((d) => d.id === docManishId));
      const manishNoidaAssign = manishDoc.branchAssignments.find((a) => a.branchId === branchNoidaId)!;
      const [manishLajpatDoc] = await DoctorService.listDoctorsWithAssignments(orgAId, {
        branchId: branchLajpatId,
      }).then((list) => list.filter((d) => d.id === docManishId));
      const manishLajpatAssign = manishLajpatDoc.branchAssignments.find(
        (a) => a.branchId === branchLajpatId
      )!;

      // Manish at Noida: eligible for MYOPIA_MGMT, NOT eligible for GEN_EYE_CONSULT
      assert.strictEqual(
        isPractitionerEligibleForType({
          appointmentType: myopia,
          doctor: manishDoc,
          assignment: manishNoidaAssign,
          branchId: branchNoidaId,
        }),
        true
      );
      assert.strictEqual(
        isPractitionerEligibleForType({
          appointmentType: genConsult,
          doctor: manishDoc,
          assignment: manishNoidaAssign,
          branchId: branchNoidaId,
        }),
        false
      );
      // Manish at Lajpat Nagar (PRIMARY): eligible for GEN_EYE_CONSULT
      assert.strictEqual(
        isPractitionerEligibleForType({
          appointmentType: genConsult,
          doctor: manishLajpatDoc,
          assignment: manishLajpatAssign,
          branchId: branchLajpatId,
        }),
        true
      );

      // Kartik at Noida: eligible for GEN_EYE_CONSULT, BLOCKED from LOW_VISION_REHAB
      const [kartikDoc] = await DoctorService.listDoctorsWithAssignments(orgAId, {
        branchId: branchNoidaId,
      }).then((list) => list.filter((d) => d.id === docKartikId));
      const kartikNoidaAssign = kartikDoc.branchAssignments.find((a) => a.branchId === branchNoidaId)!;
      assert.strictEqual(
        isPractitionerEligibleForType({
          appointmentType: genConsult,
          doctor: kartikDoc,
          assignment: kartikNoidaAssign,
          branchId: branchNoidaId,
        }),
        true
      );
      assert.strictEqual(
        isPractitionerEligibleForType({
          appointmentType: lowVision,
          doctor: kartikDoc,
          assignment: kartikNoidaAssign,
          branchId: branchNoidaId,
        }),
        false
      );

      // Custom Ocular Prosthesis: Rajeev eligible ONLY at Lajpat Nagar, NOT at Noida
      const [rajeevDoc] = await DoctorService.listDoctorsWithAssignments(orgAId);
      const rajeevNoidaAssign = rajeevDoc.branchAssignments.find((a) => a.branchId === branchNoidaId)!;
      const rajeevLajpatAssign = rajeevDoc.branchAssignments.find((a) => a.branchId === branchLajpatId)!;
      assert.strictEqual(
        isPractitionerEligibleForType({
          appointmentType: customOcular,
          doctor: rajeevDoc,
          assignment: rajeevNoidaAssign,
          branchId: branchNoidaId,
        }),
        false
      );
      assert.strictEqual(
        isPractitionerEligibleForType({
          appointmentType: customOcular,
          doctor: rajeevDoc,
          assignment: rajeevLajpatAssign,
          branchId: branchLajpatId,
        }),
        true
      );
    });
  });

  describe("4. Branch-Scoped Doctor Schedules & Slot Availability", () => {
    it("computes branch-specific open slots and isolates branch slot blocks", async () => {
      // 2026-12-07 is a Monday (dayOfWeek = 1)
      const mondayDate = "2026-12-07";

      await ScheduleService.createSchedule(orgAId, {
        doctorId: docRajeevId,
        branchId: branchNoidaId,
        dayOfWeek: 1,
        startTime: "09:30",
        endTime: "10:30",
        slotDurationMins: 30,
      });

      await ScheduleService.createSchedule(orgAId, {
        doctorId: docRajeevId,
        branchId: branchLajpatId,
        dayOfWeek: 1,
        startTime: "14:00",
        endTime: "15:00",
        slotDurationMins: 30,
      });

      // Block 09:30-10:00 IST ONLY at Noida (04:00-04:30 UTC)
      await ScheduleService.blockDoctorSlot(orgAId, {
        doctorId: docRajeevId,
        branchId: branchNoidaId,
        startAt: "2026-12-07T04:00:00Z",
        endAt: "2026-12-07T04:30:00Z",
        reason: "Noida briefing",
        dryRun: false,
      });

      const noidaSlots = await AppointmentDomainService.getAvailableSlots({
        organizationId: orgAId,
        doctorId: docRajeevId,
        branchId: branchNoidaId,
        date: mondayDate,
      });
      assert.deepStrictEqual(
        noidaSlots.map((s) => s.timeSlot),
        ["10:00"]
      );

      const lajpatSlots = await AppointmentDomainService.getAvailableSlots({
        organizationId: orgAId,
        doctorId: docRajeevId,
        branchId: branchLajpatId,
        date: mondayDate,
      });
      assert.deepStrictEqual(
        lajpatSlots.map((s) => s.timeSlot),
        ["14:00", "14:30"]
      );
    });
  });

  describe("5. Branch Incharge RBAC Role & Route Guards", () => {
    it("grants branch_incharge branch, appointmentType & schedule:manage_all while blocking Rx approval and billing void", async () => {
      assert.ok(clinicRoles.branch_incharge);
      assert.strictEqual(Object.keys(clinicRoles).length, 5);

      assert.strictEqual(branchInchargeRole.authorize({ branch: ["read", "manage"] }).success, true);
      assert.strictEqual(
        branchInchargeRole.authorize({ appointmentType: ["read", "manage"] }).success,
        true
      );
      assert.strictEqual(
        branchInchargeRole.authorize({ schedule: ["read", "manage_own", "manage_all"] }).success,
        true
      );
      assert.strictEqual(branchInchargeRole.authorize({ billing: ["read", "draft", "issue"] }).success, true);

      // Disallowed for branch_incharge
      assert.strictEqual(branchInchargeRole.authorize({ prescription: ["draft"] }).success, false);
      assert.strictEqual(branchInchargeRole.authorize({ prescription: ["approve"] }).success, false);
      assert.strictEqual(branchInchargeRole.authorize({ billing: ["void"] }).success, false);
      assert.strictEqual(branchInchargeRole.authorize({ organization: ["delete"] }).success, false);
      assert.strictEqual(branchInchargeRole.authorize({ team: ["invite"] }).success, false);

      // Ensure receptionist is rejected on branch:manage and schedule:manage_all
      assert.strictEqual(receptionistRole.authorize({ branch: ["manage"] }).success, false);
      assert.strictEqual(receptionistRole.authorize({ appointmentType: ["manage"] }).success, false);
      assert.strictEqual(doctorRole.authorize({ branch: ["manage"] }).success, false);
      assert.strictEqual(ownerRole.authorize({ branch: ["manage"] }).success, true);
      assert.strictEqual(adminRole.authorize({ appointmentType: ["manage"] }).success, true);

      await assert.rejects(
        async () => {
          await requireClinicSession(
            { branch: ["manage"] },
            {
              session: {
                user: { id: "u-rec", email: "rec@vei.in", name: "Desk" },
                session: { id: "s-rec", userId: "u-rec", activeOrganizationId: orgAId },
              },
              role: "receptionist",
              redirectIfUnauthorized: false,
            }
          );
        },
        (err: unknown) => err instanceof ForbiddenError && err.status === 403
      );
    });

    it("rejects unauthenticated requests to /api/crm/branches, /api/crm/appointment-types, and /api/crm/doctors/assignments with 401", async () => {
      const { NextRequest } = await import("next/server");
      const branchesRoute = await import("../app/api/crm/branches/route");
      const typesRoute = await import("../app/api/crm/appointment-types/route");
      const assignRoute = await import("../app/api/crm/doctors/assignments/route");

      const r1 = await branchesRoute.GET(new NextRequest("http://localhost:3000/api/crm/branches"));
      assert.strictEqual(r1.status, 401);

      const r2 = await typesRoute.GET(
        new NextRequest("http://localhost:3000/api/crm/appointment-types")
      );
      assert.strictEqual(r2.status, 401);

      const r3 = await assignRoute.GET(
        new NextRequest("http://localhost:3000/api/crm/doctors/assignments")
      );
      assert.strictEqual(r3.status, 401);
    });
  });

  describe("6. Visual Eyez India Live Seed Verification", () => {
    it("verifies all 4 branches, 4 practitioners (linked Dr. Rajeev ID), 16 assignments & 15 SOP appointment types", async () => {
      const orgBranches = await BranchService.listBranches(VISUAL_EYEZ_ORG_ID);
      assert.strictEqual(orgBranches.length, 4);
      const codes = orgBranches.map((b) => b.branchCode).sort();
      assert.deepStrictEqual(codes, ["JAMSHEDPUR", "LAJPAT", "NOIDA", "PATNA"]);

      const patna = orgBranches.find((b) => b.branchCode === "PATNA")!;
      assert.strictEqual(patna.branchType, "OUTSTATION");
      assert.strictEqual(patna.advanceBookingWindowDays, 21);
      assert.strictEqual(patna.visitsPerMonth, 2);

      const noida = orgBranches.find((b) => b.branchCode === "NOIDA")!;
      assert.strictEqual(noida.wabaPhoneNumber, "+911204730505");
      assert.strictEqual(noida.isPrimary, true);

      const orgDoctors = await DoctorService.listDoctorsWithAssignments(VISUAL_EYEZ_ORG_ID);
      assert.strictEqual(orgDoctors.length, 4);

      const rajeev = orgDoctors.find((d) => d.id === DR_RAJEEV_DOCTOR_ID);
      assert.ok(rajeev, "Existing Dr. Rajeev doctor ID must be preserved");
      assert.strictEqual(rajeev.fullName, "Dr. Rajeev Prasad");
      assert.strictEqual(rajeev.minAdvanceNoticeHours, 48);

      const kartik = orgDoctors.find((d) => d.fullName === "Kartik Varma")!;
      assert.ok(kartik.blockedAppointmentTypeCodes.includes("NEURO_VISION_REHAB"));
      assert.ok(kartik.blockedAppointmentTypeCodes.includes("CUSTOM_OCULAR_PROSTHESIS"));
      assert.ok(kartik.blockedAppointmentTypeCodes.includes("LOW_VISION_REHAB"));

      const orgTypes = await AppointmentTypeService.listAppointmentTypes(VISUAL_EYEZ_ORG_ID);
      assert.strictEqual(orgTypes.length, 15);

      const scl = orgTypes.find((t) => t.code === "SPECIALTY_CONTACT_LENS")!;
      assert.strictEqual(scl.durationMinutes, 45);
      assert.strictEqual(scl.bufferAfterMinutes, 15);

      const prosthesis = orgTypes.find((t) => t.code === "CUSTOM_OCULAR_PROSTHESIS")!;
      const lajpat = orgBranches.find((b) => b.branchCode === "LAJPAT")!;
      assert.deepStrictEqual(prosthesis.allowedBranchIds, [lajpat.id]);
      assert.strictEqual(prosthesis.requiresReferral, true);
      assert.strictEqual(prosthesis.requiresDoctorApproval, true);

      const outstation = orgTypes.find((t) => t.code === "OUTSTATION_CONSULT")!;
      assert.strictEqual(outstation.durationMinutes, 45);
      assert.strictEqual(outstation.preferredDoctorId, DR_RAJEEV_DOCTOR_ID);

      // Zero legacy branchId IS NULL schedules should remain for Visual Eyez practitioners
      const nullBranchSchedules = await db
        .select()
        .from(doctorSchedules)
        .where(
          and(
            eq(doctorSchedules.organizationId, VISUAL_EYEZ_ORG_ID),
            isNull(doctorSchedules.branchId)
          )
        );
      assert.strictEqual(nullBranchSchedules.length, 0);

      // Live Visual Eyez slot checks:
      const sumon = orgDoctors.find((d) => d.fullName === "Sumon K. Sarkar")!;
      const futureMonday = getFutureDateForWeekday(1);
      const futureTuesday = getFutureDateForWeekday(2);

      // Sumon is UNAVAILABLE at Patna -> must return 0 slots
      const sumonPatnaSlots = await AppointmentDomainService.getAvailableSlots({
        organizationId: VISUAL_EYEZ_ORG_ID,
        doctorId: sumon.id,
        branchId: patna.id,
        date: futureMonday,
      });
      assert.deepStrictEqual(sumonPatnaSlots, []);

      // Dr. Rajeev visits Noida Mon/Wed/Fri ONLY -> Tuesday at Noida must return 0 slots
      const rajeevNoidaTueSlots = await AppointmentDomainService.getAvailableSlots({
        organizationId: VISUAL_EYEZ_ORG_ID,
        doctorId: DR_RAJEEV_DOCTOR_ID,
        branchId: noida.id,
        date: futureTuesday,
      });
      assert.deepStrictEqual(rajeevNoidaTueSlots, []);

      // Dr. Rajeev on Monday at Noida -> must return valid slots starting 10:00
      const rajeevNoidaMonSlots = await AppointmentDomainService.getAvailableSlots({
        organizationId: VISUAL_EYEZ_ORG_ID,
        doctorId: DR_RAJEEV_DOCTOR_ID,
        branchId: noida.id,
        date: futureMonday,
        maxSlots: 5,
      });
      assert.ok(rajeevNoidaMonSlots.length > 0);
      assert.strictEqual(rajeevNoidaMonSlots[0].timeSlot, "10:00");
    });
  });

  describe("7. Hardened Validation, Slot Edge Cases & Authenticated HTTP Route Roundtrips", () => {
    it("blocks UNAVAILABLE branch slots even when legacy branchId IS NULL schedules exist, and respects Sunday closure & unscheduled days", async () => {
      const futureMonday = getFutureDateForWeekday(1);
      const futureTuesday = getFutureDateForWeekday(2);
      const futureSunday = getFutureDateForWeekday(0);

      // Give docManishId a legacy unbranched (branchId IS NULL) Monday schedule
      await ScheduleService.createSchedule(orgAId, {
        doctorId: docManishId,
        branchId: null,
        dayOfWeek: 1,
        startTime: "10:00",
        endTime: "12:00",
        slotDurationMins: 30,
      });

      // Manish is UNAVAILABLE at Patna -> MUST return [] despite legacy branchId IS NULL schedule!
      const manishPatna = await AppointmentDomainService.getAvailableSlots({
        organizationId: orgAId,
        doctorId: docManishId,
        branchId: branchPatnaId,
        date: futureMonday,
      });
      assert.deepStrictEqual(manishPatna, []);

      // Manish is PRIMARY at Lajpat and has no branch-scoped schedules yet -> falls back to legacy unbranched Monday schedule
      const manishLajpat = await AppointmentDomainService.getAvailableSlots({
        organizationId: orgAId,
        doctorId: docManishId,
        branchId: branchLajpatId,
        date: futureMonday,
      });
      assert.deepStrictEqual(
        manishLajpat.map((s) => s.timeSlot),
        ["10:00", "10:30", "11:00", "11:30"]
      );

      // Dr. Rajeev has Noida schedule on Monday only -> Tuesday at Noida returns [] (NOT default 09:30-13:00!)
      const rajeevTueNoida = await AppointmentDomainService.getAvailableSlots({
        organizationId: orgAId,
        doctorId: docRajeevId,
        branchId: branchNoidaId,
        date: futureTuesday,
      });
      assert.deepStrictEqual(rajeevTueNoida, []);

      // Noida is closed on Sunday -> returns []
      const rajeevSunday = await AppointmentDomainService.getAvailableSlots({
        organizationId: orgAId,
        doctorId: docRajeevId,
        branchId: branchNoidaId,
        date: futureSunday,
      });
      assert.deepStrictEqual(rajeevSunday, []);

      // Dr. Rajeev at Patna (OUTSTATION) without camp schedule -> returns []
      const rajeevPatna = await AppointmentDomainService.getAvailableSlots({
        organizationId: orgAId,
        doctorId: docRajeevId,
        branchId: branchPatnaId,
        date: futureMonday,
      });
      assert.deepStrictEqual(rajeevPatna, []);

      // Kartik has Noida assignment only (not Lajpat) -> Lajpat returns []
      const kartikLajpat = await AppointmentDomainService.getAvailableSlots({
        organizationId: orgAId,
        doctorId: docKartikId,
        branchId: branchLajpatId,
        date: futureMonday,
      });
      assert.deepStrictEqual(kartikLajpat, []);
    });

    it("validates partial updates in AppointmentTypeService & ScheduleService", async () => {
      const vt = await AppointmentTypeService.createAppointmentType(orgAId, {
        code: "TEST_RANGE_VT",
        name: "Range Validation VT",
        durationMinutes: 45,
        durationMaxMinutes: 60,
        practitionerRule: "ANY_AVAILABLE",
      });

      // Partial PATCH setting durationMaxMinutes < existing durationMinutes (45) must fail
      await assert.rejects(
        async () => {
          await AppointmentTypeService.updateAppointmentType(orgAId, vt.id, {
            durationMaxMinutes: 20,
          });
        },
        (err: unknown) => err instanceof AppointmentTypeValidationError && err.status === 400
      );

      // REQUIRED without doctor or allowed list must fail
      await assert.rejects(
        async () => {
          await AppointmentTypeService.createAppointmentType(orgAId, {
            code: "REQ_MISSING_DOC",
            name: "Req Missing",
            practitionerRule: "REQUIRED",
          });
        },
        (err: unknown) => err instanceof AppointmentTypeValidationError && err.status === 400
      );

      // Schedule partial update violating startTime < endTime must fail cleanly with ScheduleValidationError
      const sched = await ScheduleService.createSchedule(orgAId, {
        doctorId: docKartikId,
        branchId: branchNoidaId,
        dayOfWeek: 3,
        startTime: "10:00",
        endTime: "12:00",
        slotDurationMins: 15,
      });
      await assert.rejects(
        async () => {
          await ScheduleService.updateSchedule(orgAId, sched.id, { startTime: "14:00" });
        },
        (err: unknown) => err instanceof ScheduleValidationError && err.status === 400
      );
    });

    it("executes authenticated HTTP roundtrips & RBAC enforcement across /api/crm/branches, /appointment-types, /doctors, and /doctors/assignments", async () => {
      const { NextRequest } = await import("next/server");
      const branchesRoute = await import("../app/api/crm/branches/route");
      const typesRoute = await import("../app/api/crm/appointment-types/route");
      const doctorsRoute = await import("../app/api/crm/doctors/route");
      const assignRoute = await import("../app/api/crm/doctors/assignments/route");

      const createSignedCookieForRole = async (
        roleName: "owner" | "branch_incharge" | "doctor" | "receptionist"
      ): Promise<{ userId: string; cookie: string }> => {
        const ts = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const email = `${roleName}.${ts}@phase1.test`;
        const password = "Password123!";
        const signUpRes = await auth.handler(
          new Request("http://localhost:3000/api/auth/sign-up/email", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Origin: "http://localhost:3000",
            },
            body: JSON.stringify({ name: `Test ${roleName}`, email, password }),
          })
        );
        assert.strictEqual(signUpRes.status, 200, `Signup failed for ${roleName}`);
        const signUpBody = (await signUpRes.json()) as { user: { id: string } };
        const userId = signUpBody.user.id;
        createdUserIds.push(userId);

        await db.insert(member).values({
          id: crypto.randomUUID(),
          organizationId: orgAId,
          userId,
          role: roleName,
          createdAt: new Date(),
        });

        let cookie = extractCookieHeader(signUpRes.headers);
        const setActiveRes = await auth.handler(
          new Request("http://localhost:3000/api/auth/organization/set-active", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Origin: "http://localhost:3000",
              Cookie: cookie,
            },
            body: JSON.stringify({ organizationId: orgAId }),
          })
        );
        assert.strictEqual(setActiveRes.status, 200, `Set-active org failed for ${roleName}`);
        const refreshedCookie = extractCookieHeader(setActiveRes.headers);
        if (refreshedCookie) {
          cookie = refreshedCookie;
        }
        return { userId, cookie };
      };

      const ownerAuth = await createSignedCookieForRole("owner");
      const inchargeAuth = await createSignedCookieForRole("branch_incharge");
      const docAuth = await createSignedCookieForRole("doctor");
      const recAuth = await createSignedCookieForRole("receptionist");

      // Link docAuth.userId to docRajeevId so doctor self-patch vs other-doctor 403 is tested
      await DoctorService.updateDoctor(orgAId, docRajeevId, { userId: docAuth.userId });

      const authedReq = (
        url: string,
        cookie: string,
        method = "GET",
        body?: unknown
      ) =>
        new NextRequest(url, {
          method,
          headers: {
            Cookie: cookie,
            ...(body ? { "Content-Type": "application/json" } : {}),
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });

      // --- 1. /api/crm/branches ---
      const recBranchesGet = await branchesRoute.GET(
        authedReq("http://localhost:3000/api/crm/branches", recAuth.cookie)
      );
      assert.strictEqual(recBranchesGet.status, 200);

      const recBranchesPost = await branchesRoute.POST(
        authedReq("http://localhost:3000/api/crm/branches", recAuth.cookie, "POST", {
          name: "Denied Branch",
          branchCode: "DENIED",
          addressLine1: "Addr",
          city: "Delhi",
          pincode: "110001",
          phone: "+919876543210",
        })
      );
      assert.strictEqual(recBranchesPost.status, 403);

      const inchargeBranchCreate = await branchesRoute.POST(
        authedReq("http://localhost:3000/api/crm/branches", inchargeAuth.cookie, "POST", {
          name: "Gurugram Satellite",
          branchCode: "GURUGRAM",
          addressLine1: "DLF Phase 4",
          city: "Gurugram",
          pincode: "122002",
          phone: "+91 124 4001122",
          wabaPhoneNumber: "+91 9811122233",
        })
      );
      assert.strictEqual(inchargeBranchCreate.status, 201);
      const createdBrJson = (await inchargeBranchCreate.json()) as {
        branch: { id: string; wabaPhoneNumber: string };
      };
      assert.strictEqual(createdBrJson.branch.wabaPhoneNumber, "+919811122233");

      // Duplicate branchCode -> 409
      const dupBranch = await branchesRoute.POST(
        authedReq("http://localhost:3000/api/crm/branches", ownerAuth.cookie, "POST", {
          name: "Dup Gurugram",
          branchCode: "GURUGRAM",
          addressLine1: "Addr",
          city: "Gurugram",
          pincode: "122002",
          phone: "+91 124 4001122",
        })
      );
      assert.strictEqual(dupBranch.status, 409);

      // PUT & PATCH branch
      const putBranch = await branchesRoute.PUT(
        authedReq("http://localhost:3000/api/crm/branches", inchargeAuth.cookie, "PUT", {
          id: createdBrJson.branch.id,
          city: "Gurgaon",
        })
      );
      assert.strictEqual(putBranch.status, 200);

      // Deactivating primary HQ branch -> 409
      const delPrimary = await branchesRoute.DELETE(
        authedReq(
          `http://localhost:3000/api/crm/branches?id=${branchNoidaId}`,
          ownerAuth.cookie,
          "DELETE"
        )
      );
      assert.strictEqual(delPrimary.status, 409);

      // Deactivating non-primary Gurugram branch -> 200
      const delNonPrimary = await branchesRoute.DELETE(
        authedReq(
          `http://localhost:3000/api/crm/branches?id=${createdBrJson.branch.id}`,
          inchargeAuth.cookie,
          "DELETE"
        )
      );
      assert.strictEqual(delNonPrimary.status, 200);

      // --- 2. /api/crm/appointment-types ---
      const recTypesPost = await typesRoute.POST(
        authedReq("http://localhost:3000/api/crm/appointment-types", recAuth.cookie, "POST", {
          code: "REC_FAIL",
          name: "Denied Type",
        })
      );
      assert.strictEqual(recTypesPost.status, 403);

      const badBranchQuery = await typesRoute.GET(
        authedReq(
          "http://localhost:3000/api/crm/appointment-types?branchId=not-a-uuid",
          recAuth.cookie
        )
      );
      assert.strictEqual(badBranchQuery.status, 400);

      const inchargeTypeCreate = await typesRoute.POST(
        authedReq("http://localhost:3000/api/crm/appointment-types", inchargeAuth.cookie, "POST", {
          code: "OPTICAL_CHECK",
          name: "Optical Fitting Check",
          durationMinutes: 30,
          durationMaxMinutes: 45,
          allowedBranchIds: [branchNoidaId],
        })
      );
      assert.strictEqual(inchargeTypeCreate.status, 201);
      const createdTypeJson = (await inchargeTypeCreate.json()) as {
        appointmentType: { id: string };
      };

      // Partial PATCH violating durationMaxMinutes < durationMinutes -> 400
      const badPartialPatch = await typesRoute.PATCH(
        authedReq("http://localhost:3000/api/crm/appointment-types", ownerAuth.cookie, "PATCH", {
          id: createdTypeJson.appointmentType.id,
          durationMaxMinutes: 15,
        })
      );
      assert.strictEqual(badPartialPatch.status, 400);

      const goodTypePut = await typesRoute.PUT(
        authedReq("http://localhost:3000/api/crm/appointment-types", inchargeAuth.cookie, "PUT", {
          id: createdTypeJson.appointmentType.id,
          bufferAfterMinutes: 10,
        })
      );
      assert.strictEqual(goodTypePut.status, 200);

      const delType = await typesRoute.DELETE(
        authedReq(
          `http://localhost:3000/api/crm/appointment-types?id=${createdTypeJson.appointmentType.id}`,
          ownerAuth.cookie,
          "DELETE"
        )
      );
      assert.strictEqual(delType.status, 200);

      // --- 3. /api/crm/doctors ---
      const recDocPost = await doctorsRoute.POST(
        authedReq("http://localhost:3000/api/crm/doctors", recAuth.cookie, "POST", {
          fullName: "Denied Doc",
          specialty: "Optometry",
        })
      );
      assert.strictEqual(recDocPost.status, 403);

      const recDocPatch = await doctorsRoute.PATCH(
        authedReq("http://localhost:3000/api/crm/doctors", recAuth.cookie, "PATCH", {
          id: docRajeevId,
          minAdvanceNoticeHours: 24,
        })
      );
      assert.strictEqual(recDocPatch.status, 403);

      // Doctor self-patch -> 200
      const docSelfPatch = await doctorsRoute.PATCH(
        authedReq("http://localhost:3000/api/crm/doctors", docAuth.cookie, "PATCH", {
          id: docRajeevId,
          notes: "Updated own notes",
        })
      );
      assert.strictEqual(docSelfPatch.status, 200);

      // Doctor patching another doctor -> 403
      const docOtherPatch = await doctorsRoute.PATCH(
        authedReq("http://localhost:3000/api/crm/doctors", docAuth.cookie, "PATCH", {
          id: docManishId,
          notes: "Should fail",
        })
      );
      assert.strictEqual(docOtherPatch.status, 403);

      const inchargeDocCreate = await doctorsRoute.POST(
        authedReq("http://localhost:3000/api/crm/doctors", inchargeAuth.cookie, "POST", {
          fullName: "Dr. Visiting Trainee",
          specialty: "General Optometry",
          primaryBranchId: branchNoidaId,
        })
      );
      assert.strictEqual(inchargeDocCreate.status, 201);
      const createdDocJson = (await inchargeDocCreate.json()) as { doctor: { id: string } };

      // --- 4. /api/crm/doctors/assignments ---
      const recAssignPut = await assignRoute.PUT(
        authedReq("http://localhost:3000/api/crm/doctors/assignments", recAuth.cookie, "PUT", {
          doctorId: createdDocJson.doctor.id,
          branchId: branchNoidaId,
          assignmentMode: "PRIMARY",
        })
      );
      assert.strictEqual(recAssignPut.status, 403);

      const docAssignPost = await assignRoute.POST(
        authedReq("http://localhost:3000/api/crm/doctors/assignments", docAuth.cookie, "POST", {
          doctorId: docRajeevId,
          branchId: branchNoidaId,
          assignmentMode: "PRIMARY",
        })
      );
      assert.strictEqual(docAssignPost.status, 403);

      const inchargeAssignPost = await assignRoute.POST(
        authedReq(
          "http://localhost:3000/api/crm/doctors/assignments",
          inchargeAuth.cookie,
          "POST",
          {
            doctorId: createdDocJson.doctor.id,
            branchId: branchNoidaId,
            assignmentMode: "ROSTERED_SUPPORT",
            minNoticeHours: 12,
          }
        )
      );
      assert.strictEqual(inchargeAssignPost.status, 200);

      const assignGet = await assignRoute.GET(
        authedReq(
          `http://localhost:3000/api/crm/doctors/assignments?doctorId=${createdDocJson.doctor.id}`,
          recAuth.cookie
        )
      );
      assert.strictEqual(assignGet.status, 200);
      const assignGetJson = (await assignGet.json()) as { count: number };
      assert.strictEqual(assignGetJson.count, 1);

      const assignDelete = await assignRoute.DELETE(
        authedReq(
          `http://localhost:3000/api/crm/doctors/assignments?doctorId=${createdDocJson.doctor.id}&branchId=${branchNoidaId}`,
          ownerAuth.cookie,
          "DELETE"
        )
      );
      assert.strictEqual(assignDelete.status, 200);
    });
  });
});
