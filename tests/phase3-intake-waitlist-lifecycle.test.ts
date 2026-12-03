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
  appointments,
  webhookOutbox,
  auditLogs,
  enquiryTickets,
  waitlistEntries,
  user,
  member,
} from "../db/schema";
import { BranchService } from "../services/domain/branch-service";
import { DoctorService } from "../services/domain/doctor-service";
import { AppointmentTypeService } from "../services/domain/appointment-type-service";
import { ScheduleService } from "../services/domain/schedule-service";
import {
  AppointmentDomainService,
  AppointmentReferenceError,
  SchedulingRuleError,
  SlotConflictError,
} from "../services/domain/appointment-service";
import {
  PatientDomainService,
  PatientDomainError,
  classifyAgeGroup,
} from "../services/domain/patient-service";
import { EnquiryService } from "../services/domain/enquiry-service";
import { WaitlistService, WaitlistDomainError } from "../services/domain/waitlist-service";
import { LifecycleService } from "../services/domain/lifecycle-service";
import {
  validateOutboundSenderNumber,
  ChannelPolicyError,
} from "../services/domain/notification-service";
import { auth } from "../lib/auth";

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

describe("Phase 3: Patient Intake, Referral Governance, Waitlist Auto-Cascade & 14-Step Lifecycle", () => {
  let orgId: string;
  let orgBId: string;
  let noidaId: string;
  let lajpatId: string;
  let sumonId: string;
  let rajeevId: string;
  let manishId: string;

  let generalTypeId: string;
  let vtTypeId: string;
  let followUpVtTypeId: string;

  let sumonUserId: string;
  let recUserId: string;
  let inchargeUserId: string;
  const createdUserIds: string[] = [];

  const fixedNow = new Date("2026-12-07T04:30:00.000Z"); // 10:00 AM IST Monday

  before(async () => {
    const ts = Date.now();
    const [uOwner] = await db
      .insert(user)
      .values({ name: "P3 Owner", email: `p3-owner-${ts}@phase3.test`, emailVerified: true })
      .returning();
    const [uSumon] = await db
      .insert(user)
      .values({ name: "Dr. Sumon", email: `p3-sumon-${ts}@phase3.test`, emailVerified: true })
      .returning();
    const [uRec] = await db
      .insert(user)
      .values({ name: "P3 Rec", email: `p3-rec-${ts}@phase3.test`, emailVerified: true })
      .returning();
    const [uInc] = await db
      .insert(user)
      .values({ name: "P3 Incharge", email: `p3-inc-${ts}@phase3.test`, emailVerified: true })
      .returning();

    sumonUserId = uSumon.id;
    recUserId = uRec.id;
    inchargeUserId = uInc.id;
    createdUserIds.push(uOwner.id, uSumon.id, uRec.id, uInc.id);

    const [org] = await db
      .insert(organizations)
      .values({ name: "Phase 3 Test Clinic", slug: `p3-clinic-${ts}`, isActive: true })
      .returning();
    orgId = org.id;

    const [orgB] = await db
      .insert(organizations)
      .values({ name: "Phase 3 Other Org", slug: `p3-other-${ts}`, isActive: true })
      .returning();
    orgBId = orgB.id;

    await db.insert(clinicProfiles).values({
      organizationId: orgId,
      timezone: "Asia/Kolkata",
      defaultSlotMinutes: 15,
    });

    const noida = await BranchService.createBranch(orgId, {
      name: "Noida Sector 18",
      branchCode: "NOIDA",
      branchType: "PRIMARY",
      isPrimary: true,
      addressLine1: "Sec 18",
      city: "Noida",
      pincode: "201301",
      phone: "+911204730505",
      wabaPhoneNumber: "+911204730505",
      advanceBookingWindowDays: 30,
    });
    noidaId = noida.id;

    const lajpat = await BranchService.createBranch(orgId, {
      name: "Lajpat Nagar",
      branchCode: "LAJPAT",
      branchType: "PRIMARY",
      isPrimary: false,
      addressLine1: "Lajpat Nagar II",
      city: "New Delhi",
      pincode: "110024",
      phone: "+919205240505",
      wabaPhoneNumber: "+919205240505",
      advanceBookingWindowDays: 30,
    });
    lajpatId = lajpat.id;

    const sumon = await DoctorService.createDoctor(orgId, {
      userId: sumonUserId,
      primaryBranchId: noidaId,
      fullName: "Sumon K. Sarkar",
      specialty: "Binocular Vision",
      phone: "+919811111101",
      consultationFee: "800.00",
    });
    sumonId = sumon.id;

    const rajeev = await DoctorService.createDoctor(orgId, {
      primaryBranchId: lajpatId,
      fullName: "Dr. Rajeev Prasad",
      specialty: "Low Vision & Neuro Rehab",
      phone: "+919811111102",
      consultationFee: "1500.00",
    });
    rajeevId = rajeev.id;

    const manish = await DoctorService.createDoctor(orgId, {
      primaryBranchId: lajpatId,
      fullName: "Manish Bhagat",
      specialty: "Specialty Contact Lens",
      phone: "+919811111103",
      consultationFee: "1200.00",
    });
    manishId = manish.id;

    await DoctorService.upsertBranchAssignment(orgId, {
      doctorId: sumonId,
      branchId: noidaId,
      assignmentMode: "PRIMARY",
      isActive: true,
    });
    await DoctorService.upsertBranchAssignment(orgId, {
      doctorId: manishId,
      branchId: lajpatId,
      assignmentMode: "PRIMARY",
      isActive: true,
    });
    await DoctorService.upsertBranchAssignment(orgId, {
      doctorId: rajeevId,
      branchId: lajpatId,
      assignmentMode: "PRIMARY",
      isActive: true,
    });

    // Weekly shifts Mon-Sat 09:30-19:00
    for (const dow of [1, 2, 3, 4, 5, 6]) {
      await ScheduleService.createSchedule(orgId, {
        doctorId: sumonId,
        branchId: noidaId,
        dayOfWeek: dow,
        startTime: "09:30",
        endTime: "19:00",
        slotDurationMins: 15,
      });
      await ScheduleService.createSchedule(orgId, {
        doctorId: rajeevId,
        branchId: lajpatId,
        dayOfWeek: dow,
        startTime: "09:30",
        endTime: "19:00",
        slotDurationMins: 15,
      });
      await ScheduleService.createSchedule(orgId, {
        doctorId: manishId,
        branchId: lajpatId,
        dayOfWeek: dow,
        startTime: "09:30",
        endTime: "19:00",
        slotDurationMins: 15,
      });
    }

    const genAt = await AppointmentTypeService.createAppointmentType(orgId, {
      code: "GENERAL_CONSULT",
      name: "General Eye Consultation",
      category: "CONSULTATION",
      durationMinutes: 30,
      bufferAfterMinutes: 0,
      allowedBranchIds: [noidaId, lajpatId],
      practitionerRule: "ANY_AVAILABLE",
      preRegMode: "NONE",
    });
    generalTypeId = genAt.id;

    const vtAt = await AppointmentTypeService.createAppointmentType(orgId, {
      code: "VISION_THERAPY",
      name: "Vision Therapy (Binocular Vision)",
      category: "THERAPY",
      durationMinutes: 45,
      durationMaxMinutes: 60,
      bufferAfterMinutes: 0,
      allowedBranchIds: [noidaId, lajpatId],
      practitionerRule: "ANY_AVAILABLE",
      preRegMode: "REQUIRED",
    });
    vtTypeId = vtAt.id;

    await AppointmentTypeService.createAppointmentType(orgId, {
      code: "SPECIALTY_CL",
      name: "Specialty Contact Lens",
      category: "CONSULTATION",
      durationMinutes: 45,
      bufferAfterMinutes: 15,
      allowedBranchIds: [noidaId, lajpatId],
      practitionerRule: "SPECIFIC_LIST",
      allowedDoctorIds: [manishId],
      preRegMode: "REQUIRED",
    });

    await AppointmentTypeService.createAppointmentType(orgId, {
      code: "CUSTOM_OCULAR_PROSTHESIS",
      name: "Custom Made Ocular Prosthesis",
      category: "PROSTHESIS",
      durationMinutes: 60,
      bufferAfterMinutes: 0,
      allowedBranchIds: [lajpatId],
      practitionerRule: "REQUIRED",
      preferredDoctorId: rajeevId,
      preRegMode: "REQUIRED",
      requiresReferral: true,
      requiresDoctorApproval: true,
    });

    const fuVt = await AppointmentTypeService.createAppointmentType(orgId, {
      code: "FOLLOW_UP_VT",
      name: "Follow-up Consultation (VT)",
      category: "FOLLOW_UP",
      durationMinutes: 15,
      bufferAfterMinutes: 0,
      allowedBranchIds: [noidaId, lajpatId],
      practitionerRule: "ANY_AVAILABLE",
      preRegMode: "AUTO",
    });
    followUpVtTypeId = fuVt.id;
  });

  after(async () => {
    if (orgId) {
      await db.delete(organizations).where(eq(organizations.id, orgId));
    }
    if (orgBId) {
      await db.delete(organizations).where(eq(organizations.id, orgBId));
    }
    for (const uid of createdUserIds) {
      await db.delete(user).where(eq(user.id, uid));
    }
  });

  describe("1. Patient Intake, Age Classification, Referral Governance & Duplicate Merge", () => {
    it("auto-classifies Paediatric (<18), Adult (18-59) & Senior (60+) from DOB and Age", () => {
      assert.strictEqual(
        classifyAgeGroup({ dateOfBirth: "2015-05-10", now: fixedNow }).ageGroup,
        "PAEDIATRIC"
      );
      assert.strictEqual(
        classifyAgeGroup({ dateOfBirth: "1995-03-01", now: fixedNow }).ageGroup,
        "ADULT"
      );
      assert.strictEqual(
        classifyAgeGroup({ dateOfBirth: "1960-01-01", now: fixedNow }).ageGroup,
        "SENIOR"
      );
      assert.strictEqual(classifyAgeGroup({ age: 12 }).ageGroup, "PAEDIATRIC");
      assert.strictEqual(classifyAgeGroup({ age: 65 }).ageGroup, "SENIOR");
    });

    it("enforces mandatory Referring Doctor Name for DOCTOR_REFERRAL and mandatory Communication Consent", async () => {
      await assert.rejects(
        () =>
          PatientDomainService.intakePatient(orgId, {
            fullName: "Referral Missing Doc",
            gender: "female",
            phone: "9810000011",
            referralSource: "DOCTOR_REFERRAL",
            communicationConsent: true,
            requireConsent: true,
          }),
        (err: unknown) => err instanceof PatientDomainError && err.code === "REFERRING_DOCTOR_REQUIRED"
      );

      await assert.rejects(
        () =>
          PatientDomainService.intakePatient(orgId, {
            fullName: "Consent Declined",
            gender: "male",
            phone: "9810000012",
            referralSource: "WALK_IN",
            communicationConsent: false,
            requireConsent: true,
          }),
        (err: unknown) =>
          err instanceof PatientDomainError && err.code === "COMMUNICATION_CONSENT_REQUIRED"
      );

      const res = await PatientDomainService.intakePatient(
        orgId,
        {
          fullName: "Kabir Malhotra",
          gender: "male",
          phone: "9810000013",
          dateOfBirth: "2014-08-20",
          referralSource: "DOCTOR_REFERRAL",
          referringDoctorName: "Dr. A. K. Verma",
          specialRequirements: "Paediatric support",
          communicationConsent: true,
          requireConsent: true,
          now: fixedNow,
        },
        { userId: recUserId, role: "receptionist" }
      );
      assert.strictEqual(res.isReturning, false);
      assert.strictEqual(res.ageGroup, "PAEDIATRIC");
      assert.strictEqual(res.patient.referringDoctorName, "Dr. A. K. Verma");
    });

    it("detects duplicate mobile numbers, builds returning previousVisitSummary, and enforces RBAC on patient merge", async () => {
      // Duplicate alert when REJECT_WITH_MERGE_ALERT is passed
      await assert.rejects(
        () =>
          PatientDomainService.intakePatient(orgId, {
            fullName: "Kabir M.",
            gender: "male",
            phone: "+91 98100 00013",
            onDuplicate: "REJECT_WITH_MERGE_ALERT",
          }),
        (err: unknown) =>
          err instanceof PatientDomainError &&
          err.code === "DUPLICATE_PATIENT_ALERT" &&
          err.mergeAlert === true
      );

      // Create two distinct patient records and merge them
      const pPrimary = await PatientDomainService.intakePatient(orgId, {
        fullName: "Rohan Primary",
        gender: "male",
        phone: "9810000021",
        allergies: ["Sulfa"],
        communicationConsent: true,
      });
      const pDup = await PatientDomainService.intakePatient(orgId, {
        fullName: "Rohan Duplicate",
        gender: "male",
        phone: "9810000022",
        allergies: ["Penicillin"],
        communicationConsent: true,
      });

      const targetWed = getNextWeekday("2026-12-07", 3, 2);
      await AppointmentDomainService.createAppointment(orgId, {
        patientId: pDup.patient.id,
        doctorId: sumonId,
        branchId: noidaId,
        appointmentTypeId: generalTypeId,
        department: "General Eye Consultation",
        appointmentDate: targetWed,
        timeSlot: "10:00",
        now: fixedNow,
      });

      // Receptionist cannot merge -> 403
      await assert.rejects(
        () =>
          PatientDomainService.mergePatients(orgId, {
            primaryPatientId: pPrimary.patient.id,
            duplicatePatientId: pDup.patient.id,
            actor: { userId: recUserId, role: "receptionist" },
          }),
        (err: unknown) => err instanceof PatientDomainError && err.status === 403
      );

      // Branch Incharge merges cleanly -> reassigns appointment & allergies
      // First give duplicate a DOB so primary inherits & recomputes ageGroup
      await db
        .update(patients)
        .set({ dateOfBirth: "2016-01-15" })
        .where(eq(patients.id, pDup.patient.id));

      const merged = await PatientDomainService.mergePatients(orgId, {
        primaryPatientId: pPrimary.patient.id,
        duplicatePatientId: pDup.patient.id,
        notes: "Verified duplicate phone",
        actor: { userId: inchargeUserId, role: "branch_incharge" },
      });

      assert.ok(merged.primaryPatient.allergies?.includes("Penicillin"));
      assert.ok(merged.primaryPatient.allergies?.includes("Sulfa"));
      assert.strictEqual(merged.primaryPatient.dateOfBirth, "2016-01-15");
      assert.strictEqual(merged.primaryPatient.ageGroup, "PAEDIATRIC");

      // Enquiry ticket lookup for duplicate's old phone must NOT link to merged tombstone patient
      const enqAfterMerge = await EnquiryService.createEnquiryTicket(orgId, {
        branchId: noidaId,
        channel: "PHONE_IVR",
        patientName: "Rohan Primary",
        phone: "9810000022",
        now: fixedNow,
      });
      assert.notStrictEqual(enqAfterMerge.patientId, pDup.patient.id);

      const lookup = await PatientDomainService.lookupOrIdentifyPatient(orgId, {
        phone: "9810000021",
        now: fixedNow,
      });
      assert.strictEqual(lookup.isReturning, true);
      assert.strictEqual(lookup.previousVisitSummary?.totalVisits, 1);
      assert.strictEqual(lookup.previousVisitSummary?.lastBranchCode, "NOIDA");
    });

    it("allows explicit communicationConsent opt-in at booking even if patient previously declined", async () => {
      const pDeclined = await PatientDomainService.intakePatient(orgId, {
        fullName: "Consent OptIn Patient",
        gender: "female",
        phone: "9810000029",
        communicationConsent: false,
        requireConsent: false,
      });
      assert.strictEqual(pDeclined.patient.communicationConsent, false);

      const targetThu = getNextWeekday("2026-12-07", 4, 2);
      await assert.rejects(
        () =>
          AppointmentDomainService.createAppointment(orgId, {
            patientId: pDeclined.patient.id,
            doctorId: sumonId,
            branchId: noidaId,
            appointmentTypeId: generalTypeId,
            department: "General Eye Consultation",
            appointmentDate: targetThu,
            timeSlot: "09:30",
            now: fixedNow,
          }),
        (err: unknown) =>
          err instanceof SchedulingRuleError && err.code === "COMMUNICATION_CONSENT_REQUIRED"
      );

      const { appointment } = await AppointmentDomainService.createAppointment(orgId, {
        patientId: pDeclined.patient.id,
        doctorId: sumonId,
        branchId: noidaId,
        appointmentTypeId: generalTypeId,
        department: "General Eye Consultation",
        appointmentDate: targetThu,
        timeSlot: "09:30",
        communicationConsent: true,
        now: fixedNow,
      });
      assert.strictEqual(appointment.communicationConsent, true);
      assert.ok(
        appointment.enquiryTicketId,
        "SOP Step 1: booking without enquiryTicketId must auto-create & link a CRM enquiry ticket"
      );

      const [autoEnq] = await db
        .select()
        .from(enquiryTickets)
        .where(
          and(
            eq(enquiryTickets.organizationId, orgId),
            eq(enquiryTickets.id, appointment.enquiryTicketId)
          )
        )
        .limit(1);
      assert.ok(autoEnq);
      assert.strictEqual(autoEnq.status, "CONVERTED");
      assert.strictEqual(autoEnq.appointmentId, appointment.id);
      assert.strictEqual(autoEnq.patientId, pDeclined.patient.id);
      assert.strictEqual(autoEnq.channel, "WALK_IN");

      const [updatedPat] = await db
        .select()
        .from(patients)
        .where(eq(patients.id, pDeclined.patient.id))
        .limit(1);
      assert.strictEqual(updatedPat.communicationConsent, true);
    });
  });

  describe("2. Enquiry Tickets, No-Personal-Numbers Channel Policy & Appointment Type Suggestion", () => {
    it("creates missed-call 30m callback SLA tickets, after-hours 10:30 AM tickets, and blocks personal numbers", async () => {
      // Missed IVR call during clinic hours (11:00 AM IST -> 05:30 UTC)
      const inHours = new Date("2026-12-07T05:30:00.000Z");
      const missedTicket = await EnquiryService.createEnquiryTicket(
        orgId,
        {
          branchId: noidaId,
          channel: "PHONE_IVR",
          patientName: "Neha Gupta",
          phone: "9810000031",
          isMissedCall: true,
          chiefComplaint: "Blurry distance vision",
          now: inHours,
        },
        { userId: recUserId, role: "receptionist" }
      );
      assert.strictEqual(missedTicket.status, "CALLBACK_DUE");
      assert.strictEqual(missedTicket.isAfterHours, false);
      assert.strictEqual(
        missedTicket.slaCallbackDueAt?.getTime(),
        inHours.getTime() + 30 * 60_000
      );

      // After-hours WhatsApp enquiry (9:00 PM IST = 15:30 UTC on Monday Dec 7)
      const afterHours = new Date("2026-12-07T15:30:00.000Z");
      const ahTicket = await EnquiryService.createEnquiryTicket(orgId, {
        branchId: noidaId,
        channel: "WHATSAPP",
        patientName: "Suresh Iyer",
        phone: "9810000032",
        chiefComplaint: "Need scleral lens fitting for keratoconus",
        now: afterHours,
      });
      assert.strictEqual(ahTicket.isAfterHours, true);
      assert.strictEqual(ahTicket.status, "CALLBACK_DUE");
      // Next morning 10:30 AM IST on Dec 8 = 05:00 UTC
      assert.strictEqual(ahTicket.slaCallbackDueAt?.toISOString(), "2026-12-08T05:00:00.000Z");

      // Outbox auto-reply uses registered branch WABA number
      const [outboxRow] = await db
        .select()
        .from(webhookOutbox)
        .where(
          and(
            eq(webhookOutbox.organizationId, orgId),
            eq(webhookOutbox.eventType, "enquiry.after_hours_auto_reply")
          )
        )
        .orderBy(desc(webhookOutbox.createdAt))
        .limit(1);
      assert.ok(outboxRow);
      assert.strictEqual(outboxRow.payloadJson.senderWabaPhone, "+911204730505");

      // Attempting to send from practitioner's personal mobile number is blocked & audited
      await assert.rejects(
        () =>
          validateOutboundSenderNumber(orgId, {
            requestedSenderPhone: "+919811111101", // Sumon's personal phone
            branchId: noidaId,
            actorUserId: recUserId,
            actorRole: "receptionist",
          }),
        (err: unknown) =>
          err instanceof ChannelPolicyError && err.code === "PERSONAL_NUMBER_PROHIBITED"
      );

      const [violationLog] = await db
        .select()
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.organizationId, orgId),
            eq(auditLogs.action, "PERSONAL_NUMBER_COMMUNICATION_BLOCKED")
          )
        )
        .limit(1);
      assert.ok(violationLog);
    });

    it("suggests correct SOP appointment types from chief complaints and converts enquiry on booking", async () => {
      const sclMatches = await EnquiryService.suggestAppointmentType(orgId, {
        chiefComplaint: "Keratoconus scleral contact lens trial",
        branchId: lajpatId,
      });
      assert.strictEqual(sclMatches[0]?.appointmentType.code, "SPECIALTY_CL");

      const prosMatches = await EnquiryService.suggestAppointmentType(orgId, {
        chiefComplaint: "Custom artificial eye ocular prosthesis consultation",
        branchId: lajpatId,
      });
      assert.strictEqual(prosMatches[0]?.appointmentType.code, "CUSTOM_OCULAR_PROSTHESIS");

      const enq = await EnquiryService.createEnquiryTicket(orgId, {
        branchId: noidaId,
        channel: "WALK_IN",
        patientName: "Walkin Ticket Pat",
        phone: "9810000033",
        now: fixedNow,
      });

      const patRes = await PatientDomainService.intakePatient(orgId, {
        fullName: "Walkin Ticket Pat",
        gender: "female",
        phone: "9810000033",
        communicationConsent: true,
      });

      const targetThu = getNextWeekday("2026-12-07", 4, 2);
      const { appointment } = await AppointmentDomainService.createAppointment(orgId, {
        patientId: patRes.patient.id,
        doctorId: sumonId,
        branchId: noidaId,
        appointmentTypeId: generalTypeId,
        department: "General Eye Consultation",
        appointmentDate: targetThu,
        timeSlot: "11:00",
        bookingChannel: "WALK_IN",
        enquiryTicketId: enq.id,
        now: fixedNow,
      });

      assert.strictEqual(appointment.enquiryTicketId, enq.id);
      const [updatedEnq] = await db
        .select()
        .from(enquiryTickets)
        .where(eq(enquiryTickets.id, enq.id))
        .limit(1);
      assert.strictEqual(updatedEnq.status, "CONVERTED");
      assert.strictEqual(updatedEnq.appointmentId, appointment.id);

      // Cross-tenant / non-existent enquiryTicketId must be rejected with AppointmentReferenceError
      const otherOrgEnq = await EnquiryService.createEnquiryTicket(orgBId, {
        channel: "WALK_IN",
        patientName: "Other Org Caller",
        phone: "9810000039",
        now: fixedNow,
      });
      await assert.rejects(
        () =>
          AppointmentDomainService.createAppointment(orgId, {
            patientId: patRes.patient.id,
            doctorId: sumonId,
            branchId: noidaId,
            appointmentTypeId: generalTypeId,
            department: "General Eye Consultation",
            appointmentDate: targetThu,
            timeSlot: "12:00",
            enquiryTicketId: otherOrgEnq.id,
            now: fixedNow,
          }),
        (err: unknown) => err instanceof AppointmentReferenceError
      );
      await assert.rejects(
        () =>
          AppointmentDomainService.createAppointment(orgId, {
            patientId: patRes.patient.id,
            doctorId: sumonId,
            branchId: noidaId,
            appointmentTypeId: generalTypeId,
            department: "General Eye Consultation",
            appointmentDate: targetThu,
            timeSlot: "12:00",
            enquiryTicketId: crypto.randomUUID(),
            now: fixedNow,
          }),
        (err: unknown) => err instanceof AppointmentReferenceError
      );

      // Verify seeded Visual Eyez India org codes (SPECIALTY_CONTACT_LENS, GEN_EYE_CONSULT)
      const liveSeedMatches = await EnquiryService.suggestAppointmentType(
        "163cdcc5-667f-4845-94f5-e47c5b504eec",
        { chiefComplaint: "Scleral lens trial for keratoconus" }
      );
      if (liveSeedMatches.length > 0) {
        assert.strictEqual(liveSeedMatches[0].appointmentType.code, "SPECIALTY_CONTACT_LENS");
      }
    });
  });

  describe("3. Waitlist Auto-Cascade & 2-Hour Expiry Escalation", () => {
    it("auto-offers cancelled slot to priority waitlist patient, expires after 2h, cascades to next patient, and confirms on YES", async () => {
      const targetFri = getNextWeekday("2026-12-07", 5, 3);

      const pHolder = await PatientDomainService.intakePatient(orgId, {
        fullName: "Slot Holder",
        gender: "male",
        phone: "9810000041",
        communicationConsent: true,
      });
      const pWait1 = await PatientDomainService.intakePatient(orgId, {
        fullName: "Waitlist Urgent One",
        gender: "female",
        phone: "9810000042",
        communicationConsent: true,
      });
      const pWait2 = await PatientDomainService.intakePatient(orgId, {
        fullName: "Waitlist Normal Two",
        gender: "male",
        phone: "9810000043",
        communicationConsent: true,
      });

      // Book 10:30 slot at Noida for Sumon
      const { appointment: booked } = await AppointmentDomainService.createAppointment(orgId, {
        patientId: pHolder.patient.id,
        doctorId: sumonId,
        branchId: noidaId,
        appointmentTypeId: generalTypeId,
        department: "General Eye Consultation",
        appointmentDate: targetFri,
        timeSlot: "10:30",
        now: fixedNow,
      });

      // Add pWait2 (normal) first, then pWait1 (urgent) -> urgent should get offered first!
      const wlNormal = await WaitlistService.addToWaitlist(orgId, {
        branchId: noidaId,
        patientId: pWait2.patient.id,
        appointmentTypeId: generalTypeId,
        preferredDoctorId: sumonId,
        preferredDateStart: targetFri,
        preferredDateEnd: targetFri,
        preferredTimeWindow: "MORNING",
        priority: "normal",
        channel: "WHATSAPP",
      });
      const wlUrgent = await WaitlistService.addToWaitlist(orgId, {
        branchId: noidaId,
        patientId: pWait1.patient.id,
        appointmentTypeId: generalTypeId,
        preferredDoctorId: sumonId,
        preferredDateStart: targetFri,
        preferredDateEnd: targetFri,
        preferredTimeWindow: "MORNING",
        priority: "urgent",
        channel: "WHATSAPP",
      });

      // Cancel booked appointment -> immediately offers slot to wlUrgent
      await AppointmentDomainService.cancelAppointment(
        orgId,
        booked.id,
        "Patient travelling",
        fixedNow
      );

      const [afterCancelUrgent] = await db
        .select()
        .from(waitlistEntries)
        .where(eq(waitlistEntries.id, wlUrgent.id))
        .limit(1);
      assert.strictEqual(afterCancelUrgent.status, "OFFERED");
      assert.strictEqual(afterCancelUrgent.offeredTimeSlot, "10:30");
      assert.strictEqual(afterCancelUrgent.offeredAppointmentDate, targetFri);

      // Simulate 2 hours + 1 minute elapsed with no YES reply -> processExpiredWaitlistOffers cascades to wlNormal
      const after2h = new Date(fixedNow.getTime() + 2 * 3_600_000 + 60_000);
      const cascadeRes = await WaitlistService.processExpiredWaitlistOffers(orgId, after2h);
      assert.strictEqual(cascadeRes.expiredCount, 1);
      assert.strictEqual(cascadeRes.cascadedCount, 1);

      const [expiredUrgent] = await db
        .select()
        .from(waitlistEntries)
        .where(eq(waitlistEntries.id, wlUrgent.id))
        .limit(1);
      assert.strictEqual(expiredUrgent.status, "EXPIRED");

      const [offeredNormal] = await db
        .select()
        .from(waitlistEntries)
        .where(eq(waitlistEntries.id, wlNormal.id))
        .limit(1);
      assert.strictEqual(offeredNormal.status, "OFFERED");

      // Second patient replies YES -> atomically books the 10:30 slot
      const confirmed = await WaitlistService.confirmWaitlistOffer(orgId, wlNormal.id, {
        replyCode: "YES",
        now: after2h,
      });
      assert.ok(confirmed);
      assert.strictEqual(confirmed.waitlistEntry.status, "CONFIRMED");
      assert.strictEqual(confirmed.appointment?.patientId, pWait2.patient.id);
      assert.strictEqual(confirmed.appointment?.timeSlot, "10:30");
      assert.strictEqual(confirmed.appointment?.status, "scheduled");
      assert.ok(
        confirmed.appointment?.enquiryTicketId,
        "Waitlist confirmation without prior enquiryTicketId must auto-link a CONVERTED enquiry ticket"
      );
      assert.strictEqual(
        confirmed.waitlistEntry.enquiryTicketId,
        confirmed.appointment?.enquiryTicketId
      );
    });

    it("rejects ineligible doctor+type waitlist entries, skips non-consented patients, and restores WAITING on concurrent slot conflict", async () => {
      const targetSat = getNextWeekday("2026-12-07", 6, 4);
      const pNoConsent = await PatientDomainService.intakePatient(orgId, {
        fullName: "No Consent Waitlist",
        gender: "male",
        phone: "9810000044",
        communicationConsent: false,
      });
      const pEligible = await PatientDomainService.intakePatient(orgId, {
        fullName: "Eligible Waitlist",
        gender: "female",
        phone: "9810000045",
        communicationConsent: true,
      });

      // Adding patient with communicationConsent=false rejected
      await assert.rejects(
        () =>
          WaitlistService.addToWaitlist(orgId, {
            branchId: noidaId,
            patientId: pNoConsent.patient.id,
            appointmentTypeId: generalTypeId,
            preferredDoctorId: sumonId,
            preferredDateStart: targetSat,
            preferredDateEnd: targetSat,
          }),
        (err: unknown) =>
          err instanceof WaitlistDomainError && err.code === "COMMUNICATION_CONSENT_REQUIRED"
      );

      // Adding Sumon at Noida for Custom Ocular Prosthesis (Lajpat Nagar + Dr. Rajeev only) rejected
      await assert.rejects(
        () =>
          WaitlistService.addToWaitlist(orgId, {
            branchId: lajpatId,
            patientId: pEligible.patient.id,
            appointmentTypeId: generalTypeId,
            preferredDoctorId: sumonId, // Sumon is only assigned to Noida in test org
            preferredDateStart: targetSat,
            preferredDateEnd: targetSat,
          }),
        (err: unknown) =>
          err instanceof WaitlistDomainError && err.code === "DOCTOR_NOT_ASSIGNED_TO_BRANCH"
      );

      // Book 11:30, cancel -> offers to wlEligible, then snipe slot -> confirmWaitlistOffer restores WAITING
      const { appointment: slotToFree } = await AppointmentDomainService.createAppointment(orgId, {
        patientId: pEligible.patient.id,
        doctorId: sumonId,
        branchId: noidaId,
        appointmentTypeId: generalTypeId,
        department: "General Eye Consultation",
        appointmentDate: targetSat,
        timeSlot: "11:30",
        now: fixedNow,
      });

      const wlEligible = await WaitlistService.addToWaitlist(orgId, {
        branchId: noidaId,
        patientId: pEligible.patient.id,
        appointmentTypeId: generalTypeId,
        preferredDoctorId: sumonId,
        preferredDateStart: targetSat,
        preferredDateEnd: targetSat,
      });

      await AppointmentDomainService.cancelAppointment(orgId, slotToFree.id, "Freed", fixedNow);

      // Snipe the 11:30 slot via direct booking before waitlist patient replies YES
      await AppointmentDomainService.createAppointment(orgId, {
        patientId: pEligible.patient.id,
        doctorId: sumonId,
        branchId: noidaId,
        appointmentTypeId: generalTypeId,
        department: "General Eye Consultation",
        appointmentDate: targetSat,
        timeSlot: "11:30",
        now: fixedNow,
      });

      await assert.rejects(
        () => WaitlistService.confirmWaitlistOffer(orgId, wlEligible.id, { replyCode: "YES", now: fixedNow }),
        (err: unknown) => err instanceof SlotConflictError
      );

      const [restoredWl] = await db
        .select()
        .from(waitlistEntries)
        .where(eq(waitlistEntries.id, wlEligible.id))
        .limit(1);
      assert.strictEqual(restoredWl.status, "WAITING");
      assert.strictEqual(restoredWl.offeredTimeSlot, null);
    });
  });

  describe("4. Therapy Reschedule Continuity, 2h Cutoff, 90d Frequent Reschedule & 14-Step Lifecycle", () => {
    it("enforces treating practitioner approval for Therapy rescheduling and tags 3+ reschedules in 90d", async () => {
      const targetSat = getNextWeekday("2026-12-07", 6, 4);
      const targetMon = addDays(targetSat, 2);

      const pat = await PatientDomainService.intakePatient(orgId, {
        fullName: "Therapy Continuity Patient",
        gender: "female",
        phone: "9810000051",
        communicationConsent: true,
      });

      const { appointment: vtApt } = await AppointmentDomainService.createAppointment(orgId, {
        patientId: pat.patient.id,
        doctorId: sumonId,
        branchId: noidaId,
        appointmentTypeId: vtTypeId,
        department: "Vision Therapy",
        appointmentDate: targetSat,
        timeSlot: "10:00",
        now: fixedNow,
      });

      // Pre-visit form should be PENDING for Vision Therapy
      assert.strictEqual(vtApt.preVisitFormStatus, "PENDING");
      assert.ok(vtApt.confirmedAt);
      assert.deepStrictEqual(vtApt.confirmationChannelsJson, ["WHATSAPP", "SMS", "EMAIL"]);

      // Receptionist cannot directly reschedule a THERAPY appointment without practitioner approval
      await assert.rejects(
        () =>
          AppointmentDomainService.rescheduleAppointment(
            orgId,
            vtApt.id,
            { appointmentDate: targetMon, timeSlot: "11:00" },
            { userId: recUserId, role: "receptionist" }
          ),
        (err: unknown) =>
          err instanceof SchedulingRuleError &&
          err.code === "PRACTITIONER_RESCHEDULE_APPROVAL_REQUIRED"
      );

      // Receptionist requesting approval queues PENDING state without moving slot
      const pendingResched = await AppointmentDomainService.rescheduleAppointment(
        orgId,
        vtApt.id,
        {
          appointmentDate: targetMon,
          timeSlot: "11:00",
          requestApprovalIfNeeded: true,
          reason: "School exam",
        },
        { userId: recUserId, role: "receptionist" }
      );
      assert.strictEqual(pendingResched?.rescheduleApprovalStatus, "PENDING");
      assert.strictEqual(pendingResched?.timeSlot, "10:00");

      // Treating doctor approves reschedule -> slot moves to Monday 11:00
      const approvedResched = await AppointmentDomainService.reviewRescheduleApproval(
        orgId,
        vtApt.id,
        {
          action: "APPROVE",
          actor: { userId: sumonUserId, role: "doctor" },
          now: fixedNow,
        }
      );
      assert.strictEqual(approvedResched?.rescheduleApprovalStatus, "APPROVED");
      assert.strictEqual(approvedResched?.appointmentDate, targetMon);
      assert.strictEqual(approvedResched?.timeSlot, "11:00");

      // Two more reschedules by treating doctor -> 3 total in 90 days -> Frequent Reschedule flag
      await AppointmentDomainService.rescheduleAppointment(
        orgId,
        vtApt.id,
        { appointmentDate: targetMon, timeSlot: "12:00", now: fixedNow },
        { userId: sumonUserId, role: "doctor" }
      );
      await AppointmentDomainService.rescheduleAppointment(
        orgId,
        vtApt.id,
        { appointmentDate: targetMon, timeSlot: "14:00", now: fixedNow },
        { userId: sumonUserId, role: "doctor" }
      );

      const [patUpdated] = await db
        .select()
        .from(patients)
        .where(eq(patients.id, pat.patient.id))
        .limit(1);
      assert.strictEqual(patUpdated.isFrequentRescheduler, true);
      assert.ok(patUpdated.rescheduleCount90d >= 3);
    });

    it("treats patient reschedule within 2 hours as late cancellation & releases slot to waitlist immediately", async () => {
      const targetTue = getNextWeekday("2026-12-07", 2, 7);
      const pLate = await PatientDomainService.intakePatient(orgId, {
        fullName: "Late Reschedule Pat",
        gender: "male",
        phone: "9810000052",
        communicationConsent: true,
      });
      const pWait = await PatientDomainService.intakePatient(orgId, {
        fullName: "Waitlist Catcher",
        gender: "female",
        phone: "9810000053",
        communicationConsent: true,
      });

      const { appointment: apt } = await AppointmentDomainService.createAppointment(orgId, {
        patientId: pLate.patient.id,
        doctorId: sumonId,
        branchId: noidaId,
        appointmentTypeId: generalTypeId,
        department: "General Eye Consultation",
        appointmentDate: targetTue,
        timeSlot: "15:00", // 09:30 UTC
        now: fixedNow,
      });

      const wl = await WaitlistService.addToWaitlist(orgId, {
        branchId: noidaId,
        patientId: pWait.patient.id,
        appointmentTypeId: generalTypeId,
        preferredDoctorId: sumonId,
        preferredDateStart: targetTue,
        preferredDateEnd: targetTue,
        preferredTimeWindow: "AFTERNOON",
      });

      // Attempt patient-initiated reschedule 1 hour before slotStart
      const oneHourBefore = new Date(apt.slotStart!.getTime() - 60 * 60_000);
      const res = await AppointmentDomainService.rescheduleAppointment(
        orgId,
        apt.id,
        {
          appointmentDate: addDays(targetTue, 1),
          timeSlot: "15:00",
          isPatientInitiated: true,
          now: oneHourBefore,
        },
        { userId: recUserId, role: "receptionist" }
      );

      assert.strictEqual(res?.status, "cancelled");
      assert.strictEqual(res?.isLateCancellation, true);

      const [wlAfter] = await db
        .select()
        .from(waitlistEntries)
        .where(eq(waitlistEntries.id, wl.id))
        .limit(1);
      assert.strictEqual(wlAfter.status, "OFFERED");
      assert.strictEqual(wlAfter.offeredTimeSlot, "15:00");
    });

    it("executes 14-step lifecycle sweep (24h pre-visit, 48h WA+SMS, 2h WA-only, 15m no-show + waitlist) and enforces mandatory notes on complete", async () => {
      const targetWed = getNextWeekday("2026-12-07", 3, 9);
      const patLifecycle = await PatientDomainService.intakePatient(orgId, {
        fullName: "Lifecycle Patient",
        gender: "female",
        phone: "9810000061",
        communicationConsent: true,
      });

      const { appointment: vtApt } = await AppointmentDomainService.createAppointment(orgId, {
        patientId: patLifecycle.patient.id,
        doctorId: sumonId,
        branchId: noidaId,
        appointmentTypeId: vtTypeId,
        department: "Vision Therapy",
        appointmentDate: targetWed,
        timeSlot: "16:00",
        now: fixedNow,
      });

      // T - 47h: 48h reminder fires (WhatsApp + SMS fallback)
      const tMinus47h = new Date(vtApt.slotStart!.getTime() - 47 * 3_600_000);
      const sweep48 = await LifecycleService.runLifecycleSweep({ clinicId: orgId, now: tMinus47h });
      assert.ok(sweep48.reminders48hSent >= 1);

      const [r48Outbox] = await db
        .select()
        .from(webhookOutbox)
        .where(
          and(
            eq(webhookOutbox.organizationId, orgId),
            eq(webhookOutbox.eventType, "appointment.reminder_48h")
          )
        )
        .orderBy(desc(webhookOutbox.createdAt))
        .limit(1);
      assert.deepStrictEqual(r48Outbox.payloadJson.channels, ["WHATSAPP", "SMS"]);
      assert.ok(r48Outbox.payloadJson.branchMapLink);
      assert.ok(Array.isArray(r48Outbox.payloadJson.preVisitChecklist));

      // T - 23h: 24h pre-visit form fires
      const tMinus23h = new Date(vtApt.slotStart!.getTime() - 23 * 3_600_000);
      const sweep24 = await LifecycleService.runLifecycleSweep({ clinicId: orgId, now: tMinus23h });
      assert.ok(sweep24.preVisitFormsSent >= 1);

      // T - 1h30m: 2h reminder fires (WHATSAPP ONLY, no SMS)
      const tMinus90m = new Date(vtApt.slotStart!.getTime() - 90 * 60_000);
      const sweep2h = await LifecycleService.runLifecycleSweep({ clinicId: orgId, now: tMinus90m });
      assert.ok(sweep2h.reminders2hSent >= 1);

      const [r2Outbox] = await db
        .select()
        .from(webhookOutbox)
        .where(
          and(
            eq(webhookOutbox.organizationId, orgId),
            eq(webhookOutbox.eventType, "appointment.reminder_2h")
          )
        )
        .orderBy(desc(webhookOutbox.createdAt))
        .limit(1);
      assert.deepStrictEqual(r2Outbox.payloadJson.channels, ["WHATSAPP"]);
      assert.strictEqual(r2Outbox.payloadJson.noSms, true);

      // Check-in & Complete consultation (mandatory notes check + auto follow-up)
      const checkIn = await AppointmentDomainService.checkInAppointment(
        orgId,
        vtApt.id,
        { arrivalRecordedAt: new Date(vtApt.slotStart!.getTime() - 2 * 60_000), now: vtApt.slotStart! },
        { userId: recUserId, role: "receptionist" }
      );
      assert.strictEqual(checkIn?.checkInWaitMinutes, 2);
      assert.strictEqual(checkIn?.slaBreached, false);

      // Blank consultation close is rejected
      await assert.rejects(
        () =>
          AppointmentDomainService.completeConsultation(
            orgId,
            vtApt.id,
            { consultationNotes: "   " },
            { userId: sumonUserId, role: "doctor" }
          ),
        (err: unknown) =>
          err instanceof SchedulingRuleError && err.code === "CONSULTATION_NOTES_REQUIRED"
      );

      const followUpDate = addDays(targetWed, 7);
      const completed = await AppointmentDomainService.completeConsultation(
        orgId,
        vtApt.id,
        {
          consultationNotes: "Improved fusional vergence amplitudes; continue Brock string.",
          diagnosisSummary: "Convergence Insufficiency",
          treatmentPlan: "Home VT exercises x 7 days",
          recommendedFollowUpDate: followUpDate,
          recommendedFollowUpTypeCode: "FOLLOW_UP_VT",
          autoScheduleFollowUp: true,
          now: vtApt.slotEnd!,
        },
        { userId: sumonUserId, role: "doctor" }
      );
      assert.strictEqual(completed?.appointment.status, "completed");
      assert.ok(completed?.followUpAppointment);
      assert.strictEqual(completed?.followUpAppointment?.appointmentTypeId, followUpVtTypeId);
      assert.ok(
        completed?.followUpAppointment?.enquiryTicketId,
        "SOP Step 1: auto-scheduled follow-up booking must also link a CRM enquiry ticket"
      );

      // 15-min No-Show auto-flag test on another scheduled appointment
      const { appointment: noShowCandidate } = await AppointmentDomainService.createAppointment(
        orgId,
        {
          patientId: patLifecycle.patient.id,
          doctorId: sumonId,
          branchId: noidaId,
          appointmentTypeId: generalTypeId,
          department: "General Eye Consultation",
          appointmentDate: targetWed,
          timeSlot: "17:00",
          now: fixedNow,
        }
      );
      const plus20m = new Date(noShowCandidate.slotStart!.getTime() + 20 * 60_000);
      const noShowSweep = await LifecycleService.runLifecycleSweep({
        clinicId: orgId,
        now: plus20m,
      });
      assert.ok(noShowSweep.noShowsFlagged >= 1);
      const [flaggedRow] = await db
        .select()
        .from(appointments)
        .where(eq(appointments.id, noShowCandidate.id))
        .limit(1);
      assert.strictEqual(flaggedRow.status, "no_show");

      // Verify no-show outbox includes recipientPhone & patientName for Broadcast Manager
      const [noShowOutbox] = await db
        .select()
        .from(webhookOutbox)
        .where(
          and(
            eq(webhookOutbox.organizationId, orgId),
            eq(webhookOutbox.eventType, "appointment.no_show_reschedule_offer")
          )
        )
        .orderBy(desc(webhookOutbox.createdAt))
        .limit(1);
      assert.ok(noShowOutbox);
      assert.strictEqual(noShowOutbox.payloadJson.patientName, "Lifecycle Patient");
      assert.strictEqual(noShowOutbox.payloadJson.recipientPhone, "+919810000061");
    });
  });

  describe("5. Authenticated HTTP Route Guards & Cross-Tenant Isolation", () => {
    it("enforces auth, RBAC & tenant isolation on Phase 3 enquiry, waitlist & patient merge API routes", async () => {
      const ts = Date.now();
      const recEmail = `p3-http-rec-${ts}@phase3.test`;
      const password = "Phase3StrongPassword!123";

      const signUpRes = await auth.api.signUpEmail({
        body: { name: "P3 HTTP Rec", email: recEmail, password },
        asResponse: true,
      });
      assert.strictEqual(signUpRes.status, 200);
      const signUpData = (await signUpRes.json()) as { user: { id: string } };
      createdUserIds.push(signUpData.user.id);

      await db.insert(member).values({
        organizationId: orgId,
        userId: signUpData.user.id,
        role: "receptionist",
      });

      const signInRes = await auth.api.signInEmail({
        body: { email: recEmail, password },
        asResponse: true,
      });
      const cookie = extractCookieHeader(signInRes.headers);
      await auth.api.setActiveOrganization({
        headers: new Headers({ cookie }),
        body: { organizationId: orgId },
      });

      const { NextRequest } = await import("next/server");
      const enquiriesRoute = await import("../app/api/crm/enquiries/route");
      const mergeRoute = await import("../app/api/crm/patients/merge/route");
      const waitlistRoute = await import("../app/api/crm/waitlist/route");

      // Unauthenticated -> 401
      const unauthReq = new NextRequest("http://localhost:3000/api/crm/enquiries");
      const unauthRes = await enquiriesRoute.GET(unauthReq);
      assert.strictEqual(unauthRes.status, 401);

      // Authenticated receptionist can create & list enquiries
      const createEnqReq = new NextRequest("http://localhost:3000/api/crm/enquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          branchId: noidaId,
          channel: "GOOGLE",
          patientName: "HTTP Google Lead",
          phone: "9810000099",
          chiefComplaint: "Dry eye burning",
        }),
      });
      const createEnqRes = await enquiriesRoute.POST(createEnqReq);
      assert.strictEqual(createEnqRes.status, 201);

      // Receptionist cannot merge duplicate patients -> 403
      const mergeReq = new NextRequest("http://localhost:3000/api/crm/patients/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          primaryPatientId: crypto.randomUUID(),
          duplicatePatientId: crypto.randomUUID(),
        }),
      });
      const mergeRes = await mergeRoute.POST(mergeReq);
      assert.strictEqual(mergeRes.status, 403);

      // Authenticated waitlist GET returns 200 scoped to orgId
      const wlGetReq = new NextRequest("http://localhost:3000/api/crm/waitlist", {
        headers: { cookie },
      });
      const wlGetRes = await waitlistRoute.GET(wlGetReq);
      assert.strictEqual(wlGetRes.status, 200);
    });
  });
});
