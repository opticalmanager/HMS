/**
 * Visual Eyez India — Phase 1 Multi-Branch, Practitioner Matrix & Appointment Types Seed Script
 *
 * Idempotently provisions:
 *  1. Organization & Clinic Profile updates (Asia/Kolkata, Mon-Sat 09:30-19:00)
 *  2. 4 Branches (Noida, Lajpat Nagar, Patna, Jamshedpur)
 *  3. 4 Practitioners + Branch Assignment Matrix (preserving Dr. Rajeev's existing ID & User link)
 *  4. Optometry & Specialty Eye-Care Service Tariffs + Formulary Items
 *  5. All 15 SOP Appointment Types with exact durations, buffers, branches & practitioner rules
 *  6. Branch-scoped Weekly Doctor Schedules (15-min base grid aligning with 15/20/30/45/60m types)
 *
 * Usage:
 *   npx tsx --env-file=.env db/seed-visual-eyez.ts [--org <organizationId>]
 */

import "dotenv/config";
import { pathToFileURL } from "node:url";
import { eq, and, isNull, inArray } from "drizzle-orm";
import { db } from "../lib/drizzle";
import {
  organizations,
  clinicProfiles,
  branches,
  doctors,
  doctorBranchAssignments,
  appointmentTypes,
  doctorSchedules,
  monthlyVisitCalendars,
  clinicHolidays,
  serviceTariffs,
  medicineMaster,
  inventoryItems,
  inventoryBatches,
  type MedicineMasterEntity,
  type ServiceTariffEntity,
  type MonthlyVisitDateEntry,
} from "./schema";

export const VISUAL_EYEZ_ORG_ID = "163cdcc5-667f-4845-94f5-e47c5b504eec";
export const DR_RAJEEV_USER_ID = "4dee6d6a-7a68-4fea-a40d-d7cf7be317fa";
export const DR_RAJEEV_DOCTOR_ID = "3b1bf50f-719b-4093-8173-e3ed9b56a2d2";

const PRIMARY_HOURS = {
  monday: { start: "09:30", end: "19:00", enabled: true },
  tuesday: { start: "09:30", end: "19:00", enabled: true },
  wednesday: { start: "09:30", end: "19:00", enabled: true },
  thursday: { start: "09:30", end: "19:00", enabled: true },
  friday: { start: "09:30", end: "19:00", enabled: true },
  saturday: { start: "09:30", end: "19:00", enabled: true },
  sunday: { start: "09:30", end: "19:00", enabled: false },
};

const OUTSTATION_HOURS = {
  monday: { start: "09:30", end: "19:00", enabled: true },
  tuesday: { start: "09:30", end: "19:00", enabled: true },
  wednesday: { start: "09:30", end: "19:00", enabled: true },
  thursday: { start: "09:30", end: "19:00", enabled: true },
  friday: { start: "09:30", end: "19:00", enabled: true },
  saturday: { start: "09:30", end: "19:00", enabled: true },
  sunday: { start: "09:30", end: "19:00", enabled: false },
};

const EYE_CARE_TARIFFS: Array<{
  name: string;
  category: ServiceTariffEntity["category"];
  price: string;
  taxRate: string;
  hsnSacCode: string;
}> = [
  { name: "General Eye Consultation", category: "CONSULTATION", price: "800.00", taxRate: "0.00", hsnSacCode: "999312" },
  { name: "Myopia Management Assessment", category: "CONSULTATION", price: "1500.00", taxRate: "0.00", hsnSacCode: "999312" },
  { name: "Amblyopia (Lazy Eye) Therapy Session", category: "PROCEDURE", price: "1200.00", taxRate: "0.00", hsnSacCode: "999312" },
  { name: "Vision Therapy (Binocular Vision) Session", category: "PROCEDURE", price: "1500.00", taxRate: "0.00", hsnSacCode: "999312" },
  { name: "Low Vision Rehabilitation Assessment", category: "CONSULTATION", price: "2500.00", taxRate: "0.00", hsnSacCode: "999312" },
  { name: "Neuro Vision Rehabilitation Consultation", category: "CONSULTATION", price: "3000.00", taxRate: "0.00", hsnSacCode: "999312" },
  { name: "Diplopia Correction Evaluation", category: "CONSULTATION", price: "2000.00", taxRate: "0.00", hsnSacCode: "999312" },
  { name: "Specialty Contact Lens Fitting & Trial", category: "PROCEDURE", price: "2500.00", taxRate: "0.00", hsnSacCode: "999312" },
  { name: "Custom Made Ocular Prosthesis Consultation", category: "PROCEDURE", price: "3500.00", taxRate: "0.00", hsnSacCode: "999312" },
  { name: "Follow-up Consultation (Vision Therapy)", category: "CONSULTATION", price: "500.00", taxRate: "0.00", hsnSacCode: "999312" },
  { name: "Outstation Specialty Eye Consultation", category: "CONSULTATION", price: "2000.00", taxRate: "0.00", hsnSacCode: "999312" },
  { name: "Follow-up Consultation (CL / Myopia)", category: "CONSULTATION", price: "600.00", taxRate: "0.00", hsnSacCode: "999312" },
  { name: "Ocular Diagnostics (Topography / Biometry / OCT)", category: "DIAGNOSTIC", price: "1800.00", taxRate: "0.00", hsnSacCode: "999312" },
  { name: "Dry Eye Evaluation & Tear Film Workup", category: "DIAGNOSTIC", price: "1200.00", taxRate: "0.00", hsnSacCode: "999312" },
];

const EYE_CARE_MEDICINES: Array<{
  brandName: string;
  genericName: string;
  strength: string;
  form: MedicineMasterEntity["form"];
  defaultDosage: string;
  defaultFrequency: MedicineMasterEntity["defaultFrequency"];
  defaultDurationDays: number;
}> = [
  { brandName: "Refresh Tears", genericName: "Carboxymethylcellulose Sodium 0.5%", strength: "10ml", form: "DROPS", defaultDosage: "1 drop in both eyes", defaultFrequency: "TDS", defaultDurationDays: 30 },
  { brandName: "Systane Ultra UD", genericName: "Polyethylene Glycol 400 + Propylene Glycol", strength: "0.7ml", form: "DROPS", defaultDosage: "1 drop each eye (preservative-free)", defaultFrequency: "TDS", defaultDurationDays: 30 },
  { brandName: "Myopin 0.01%", genericName: "Atropine Sulphate Ophthalmic 0.01%", strength: "5ml", form: "DROPS", defaultDosage: "1 drop in both eyes at bedtime", defaultFrequency: "OD", defaultDurationDays: 90 },
  { brandName: "Genteal Gel", genericName: "Hydroxypropyl Methylcellulose 0.3%", strength: "10g", form: "OINTMENT", defaultDosage: "Apply thin ribbon at bedtime", defaultFrequency: "OD", defaultDurationDays: 30 },
  { brandName: "Olopatadine 0.1%", genericName: "Olopatadine Hydrochloride", strength: "5ml", form: "DROPS", defaultDosage: "1 drop in affected eye", defaultFrequency: "BD", defaultDurationDays: 14 },
  { brandName: "Moxifloxacin 0.5% (Vigamox)", genericName: "Moxifloxacin Ophthalmic", strength: "5ml", form: "DROPS", defaultDosage: "1 drop in affected eye", defaultFrequency: "TDS", defaultDurationDays: 7 },
  { brandName: "I-Dew DS", genericName: "Sodium Hyaluronate 0.18%", strength: "10ml", form: "DROPS", defaultDosage: "1 drop in both eyes", defaultFrequency: "TDS", defaultDurationDays: 30 },
  { brandName: "Boston Simplus", genericName: "Multi-Action RGP / Scleral Lens Solution", strength: "120ml", form: "OTHER", defaultDosage: "Soak & condition specialty lenses overnight", defaultFrequency: "OD", defaultDurationDays: 30 },
  { brandName: "Clear Care Plus", genericName: "Hydrogen Peroxide 3% Lens Disinfectant", strength: "360ml", form: "OTHER", defaultDosage: "Neutralize min 6 hours in lens case", defaultFrequency: "OD", defaultDurationDays: 30 },
  { brandName: "Ocuvite Lutein", genericName: "Lutein + Zeaxanthin + Omega-3 + Zinc", strength: "Capsule", form: "CAPSULE", defaultDosage: "1 capsule after dinner", defaultFrequency: "OD", defaultDurationDays: 60 },
];

export async function seedVisualEyezIndia(targetOrgId = VISUAL_EYEZ_ORG_ID) {
  console.log(`==> Seeding Visual Eyez India (Org: ${targetOrgId})`);

  const [org] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.id, targetOrgId))
    .limit(1);

  if (!org) {
    throw new Error(
      `Organization ${targetOrgId} ('Visual Eyez India') not found in database. Create or pass --org <uuid>.`
    );
  }

  // Update organization details if empty
  await db
    .update(organizations)
    .set({
      code: org.code || "VEI",
      legalName: org.legalName || "Visual Eyez India",
      primaryContactPhone: org.primaryContactPhone || "+911204730505",
      primaryContactEmail: org.primaryContactEmail || "rajeev@visualeyezindia.com",
      updatedAt: new Date(),
    })
    .where(eq(organizations.id, org.id));

  // 1. Upsert Clinic Profile
  const [existingProfile] = await db
    .select()
    .from(clinicProfiles)
    .where(eq(clinicProfiles.organizationId, org.id))
    .limit(1);

  if (!existingProfile) {
    await db.insert(clinicProfiles).values({
      organizationId: org.id,
      timezone: "Asia/Kolkata",
      defaultSlotMinutes: 15,
      workingHoursJson: PRIMARY_HOURS,
      invoicePrefix: "VEI",
    });
  } else {
    await db
      .update(clinicProfiles)
      .set({
        timezone: "Asia/Kolkata",
        workingHoursJson: PRIMARY_HOURS,
        updatedAt: new Date(),
      })
      .where(eq(clinicProfiles.id, existingProfile.id));
  }
  console.log("✔ Clinic profile configured (Asia/Kolkata, Mon–Sat 09:30–19:00, Sun closed)");

  // 2. Upsert 4 Branches
  const branchSpecs = [
    {
      branchCode: "NOIDA",
      name: "Visual Eyez India — Noida",
      branchType: "PRIMARY" as const,
      isPrimary: true,
      stateCode: "09",
      addressLine1: "Visual Eyez India, Noida Sector Clinic",
      city: "Noida",
      pincode: "201301",
      phone: "+91 120 4730505",
      wabaPhoneNumber: "+911204730505",
      operatingHoursJson: PRIMARY_HOURS,
      advanceBookingWindowDays: 30,
      visitsPerMonth: null,
    },
    {
      branchCode: "LAJPAT",
      name: "Visual Eyez India — Lajpat Nagar",
      branchType: "PRIMARY" as const,
      isPrimary: false,
      stateCode: "07",
      addressLine1: "Visual Eyez India, Lajpat Nagar Centre",
      city: "New Delhi",
      pincode: "110024",
      phone: "+91 9205240505",
      wabaPhoneNumber: "+919205240505",
      operatingHoursJson: PRIMARY_HOURS,
      advanceBookingWindowDays: 30,
      visitsPerMonth: null,
    },
    {
      branchCode: "PATNA",
      name: "Visual Eyez India — Patna (Outstation)",
      branchType: "OUTSTATION" as const,
      isPrimary: false,
      stateCode: "10",
      addressLine1: "Visual Eyez India, Patna Outstation Clinic",
      city: "Patna",
      pincode: "800001",
      phone: "+91 8409984505",
      wabaPhoneNumber: "+918409984505",
      operatingHoursJson: OUTSTATION_HOURS,
      advanceBookingWindowDays: 21,
      visitsPerMonth: 2,
    },
    {
      branchCode: "JAMSHEDPUR",
      name: "Visual Eyez India — Jamshedpur (Outstation)",
      branchType: "OUTSTATION" as const,
      isPrimary: false,
      stateCode: "20",
      addressLine1: "Visual Eyez India, Jamshedpur Outstation Clinic",
      city: "Jamshedpur",
      pincode: "831001",
      phone: "+91 8409984505",
      wabaPhoneNumber: "+918409984505",
      operatingHoursJson: OUTSTATION_HOURS,
      advanceBookingWindowDays: 21,
      visitsPerMonth: 2,
    },
  ];

  const branchByCode = new Map<string, typeof branches.$inferSelect>();
  for (const spec of branchSpecs) {
    const [existing] = await db
      .select()
      .from(branches)
      .where(and(eq(branches.organizationId, org.id), eq(branches.branchCode, spec.branchCode)))
      .limit(1);

    if (existing) {
      const [updated] = await db
        .update(branches)
        .set({
          name: spec.name,
          branchType: spec.branchType,
          isPrimary: spec.isPrimary,
          stateCode: spec.stateCode,
          addressLine1: spec.addressLine1,
          city: spec.city,
          pincode: spec.pincode,
          phone: spec.phone,
          wabaPhoneNumber: spec.wabaPhoneNumber,
          operatingHoursJson: spec.operatingHoursJson,
          advanceBookingWindowDays: spec.advanceBookingWindowDays,
          visitsPerMonth: spec.visitsPerMonth,
          timezone: "Asia/Kolkata",
          isActive: true,
          updatedAt: new Date(),
        })
        .where(eq(branches.id, existing.id))
        .returning();
      branchByCode.set(spec.branchCode, updated);
    } else {
      const [created] = await db
        .insert(branches)
        .values({
          organizationId: org.id,
          name: spec.name,
          branchCode: spec.branchCode,
          branchType: spec.branchType,
          isPrimary: spec.isPrimary,
          stateCode: spec.stateCode,
          addressLine1: spec.addressLine1,
          city: spec.city,
          pincode: spec.pincode,
          phone: spec.phone,
          wabaPhoneNumber: spec.wabaPhoneNumber,
          operatingHoursJson: spec.operatingHoursJson,
          advanceBookingWindowDays: spec.advanceBookingWindowDays,
          visitsPerMonth: spec.visitsPerMonth,
          timezone: "Asia/Kolkata",
          isActive: true,
        })
        .returning();
      branchByCode.set(spec.branchCode, created);
    }
  }
  console.log(`✔ Upserted ${branchByCode.size} branches (NOIDA, LAJPAT, PATNA, JAMSHEDPUR)`);

  const noida = branchByCode.get("NOIDA")!;
  const lajpat = branchByCode.get("LAJPAT")!;
  const patna = branchByCode.get("PATNA")!;
  const jamshedpur = branchByCode.get("JAMSHEDPUR")!;

  // 3. Upsert 4 Practitioners (preserving existing Dr. Rajeev ID when seeding target org)
  // First check by specific Dr. Rajeev ID or userId, then by name
  let [rajeevDoc] = await db
    .select()
    .from(doctors)
    .where(and(eq(doctors.organizationId, org.id), eq(doctors.id, DR_RAJEEV_DOCTOR_ID)))
    .limit(1);

  if (!rajeevDoc && targetOrgId === VISUAL_EYEZ_ORG_ID) {
    [rajeevDoc] = await db
      .select()
      .from(doctors)
      .where(and(eq(doctors.organizationId, org.id), eq(doctors.userId, DR_RAJEEV_USER_ID)))
      .limit(1);
  }
  if (!rajeevDoc) {
    [rajeevDoc] = await db
      .select()
      .from(doctors)
      .where(and(eq(doctors.organizationId, org.id), eq(doctors.fullName, "Dr. Rajeev Prasad")))
      .limit(1);
  }

  const rajeevPayload = {
    fullName: "Dr. Rajeev Prasad",
    roleTitle: "Lead Optometrist & Director",
    specialty: "Low Vision, Neuro Rehab, Diplopia, Custom Ocular & Complex Cases",
    primaryBranchId: noida.id,
    consultationFee: "1000.00",
    minAdvanceNoticeHours: 0,
    isVisitingConsultant: true,
    coveredAppointmentTypeCodes: [] as string[],
    blockedAppointmentTypeCodes: [] as string[],
    notes: "Scheduled visits at Noida & Lajpat Nagar + 2x/month outstation Patna & Jamshedpur.",
    isActive: true,
    updatedAt: new Date(),
  };

  if (rajeevDoc) {
    [rajeevDoc] = await db
      .update(doctors)
      .set(rajeevPayload)
      .where(eq(doctors.id, rajeevDoc.id))
      .returning();
  } else {
    [rajeevDoc] = await db
      .insert(doctors)
      .values({
        organizationId: org.id,
        userId: targetOrgId === VISUAL_EYEZ_ORG_ID ? DR_RAJEEV_USER_ID : null,
        ...rajeevPayload,
      })
      .returning();
  }

  const otherPractitionersSpec = [
    {
      fullName: "Sumon K. Sarkar",
      roleTitle: "Optometrist",
      specialty: "General Consultation, Vision Therapy, Amblyopia & Binocular Vision Disorders",
      primaryBranchId: noida.id,
      consultationFee: "500.00",
      minAdvanceNoticeHours: 0,
      isVisitingConsultant: false,
      coveredAppointmentTypeCodes: [] as string[],
      blockedAppointmentTypeCodes: ["NEURO_VISION_REHAB", "CUSTOM_OCULAR_PROSTHESIS", "OUTSTATION_CONSULT"],
      notes: "Noida full-time primary; Lajpat Nagar on-demand; not available in Patna/Jamshedpur.",
    },
    {
      fullName: "Manish Bhagat",
      roleTitle: "Optometrist - Specialty",
      specialty: "Specialty Contact Lens, Myopia Management, General Consultation & Ocular Diagnostics",
      primaryBranchId: lajpat.id,
      consultationFee: "500.00",
      minAdvanceNoticeHours: 0,
      isVisitingConsultant: false,
      coveredAppointmentTypeCodes: [] as string[],
      blockedAppointmentTypeCodes: ["NEURO_VISION_REHAB", "CUSTOM_OCULAR_PROSTHESIS", "OUTSTATION_CONSULT"],
      notes: "Lajpat Nagar full-time primary; Noida on-demand for Specialty CL & Myopia Management; not available in Patna/Jamshedpur.",
    },
  ];

  const docByName = new Map<string, typeof doctors.$inferSelect>();
  docByName.set("Dr. Rajeev Prasad", rajeevDoc);

  for (const spec of otherPractitionersSpec) {
    const [existing] = await db
      .select()
      .from(doctors)
      .where(and(eq(doctors.organizationId, org.id), eq(doctors.fullName, spec.fullName)))
      .limit(1);

    if (existing) {
      const [updated] = await db
        .update(doctors)
        .set({ ...spec, isActive: true, updatedAt: new Date() })
        .where(eq(doctors.id, existing.id))
        .returning();
      docByName.set(spec.fullName, updated);
    } else {
      const [created] = await db
        .insert(doctors)
        .values({ organizationId: org.id, ...spec, isActive: true })
        .returning();
      docByName.set(spec.fullName, created);
    }
  }
  console.log("✔ Upserted 3 practitioners (Dr. Rajeev Prasad, Sumon K. Sarkar, Manish Bhagat)");

  const sumon = docByName.get("Sumon K. Sarkar")!;
  const manish = docByName.get("Manish Bhagat")!;

  // 4. Upsert Doctor-Branch Assignments Matrix
  const assignmentSpecs: Array<{
    doctorId: string;
    branchId: string;
    assignmentMode: "PRIMARY" | "ON_DEMAND" | "SCHEDULED_VISITS" | "ROSTERED_SUPPORT" | "OUTSTATION" | "UNAVAILABLE";
    allowedAppointmentTypeCodes: string[];
    minNoticeHours: number;
    notes: string;
  }> = [
    // Dr. Rajeev Prasad
    { doctorId: rajeevDoc.id, branchId: noida.id, assignmentMode: "SCHEDULED_VISITS", allowedAppointmentTypeCodes: [], minNoticeHours: 0, notes: "Scheduled visits (no minimum notice waiting period)" },
    { doctorId: rajeevDoc.id, branchId: lajpat.id, assignmentMode: "SCHEDULED_VISITS", allowedAppointmentTypeCodes: [], minNoticeHours: 0, notes: "Scheduled visits (incl. Custom Ocular Prosthesis)" },
    { doctorId: rajeevDoc.id, branchId: patna.id, assignmentMode: "OUTSTATION", allowedAppointmentTypeCodes: ["OUTSTATION_CONSULT"], minNoticeHours: 0, notes: "2 visits/month outstation camp" },
    { doctorId: rajeevDoc.id, branchId: jamshedpur.id, assignmentMode: "OUTSTATION", allowedAppointmentTypeCodes: ["OUTSTATION_CONSULT"], minNoticeHours: 0, notes: "2 visits/month outstation camp" },

    // Sumon K. Sarkar
    { doctorId: sumon.id, branchId: noida.id, assignmentMode: "PRIMARY", allowedAppointmentTypeCodes: [], minNoticeHours: 0, notes: "Full-time primary at Noida" },
    { doctorId: sumon.id, branchId: lajpat.id, assignmentMode: "ON_DEMAND", allowedAppointmentTypeCodes: [], minNoticeHours: 0, notes: "On-demand coverage at Lajpat Nagar" },
    { doctorId: sumon.id, branchId: patna.id, assignmentMode: "UNAVAILABLE", allowedAppointmentTypeCodes: [], minNoticeHours: 0, notes: "Not available at Patna" },
    { doctorId: sumon.id, branchId: jamshedpur.id, assignmentMode: "UNAVAILABLE", allowedAppointmentTypeCodes: [], minNoticeHours: 0, notes: "Not available at Jamshedpur" },

    // Manish Bhagat
    { doctorId: manish.id, branchId: lajpat.id, assignmentMode: "PRIMARY", allowedAppointmentTypeCodes: [], minNoticeHours: 0, notes: "Full-time primary at Lajpat Nagar" },
    { doctorId: manish.id, branchId: noida.id, assignmentMode: "ON_DEMAND", allowedAppointmentTypeCodes: ["MYOPIA_MGMT", "SPECIALTY_CONTACT_LENS"], minNoticeHours: 0, notes: "Noida on-demand strictly for Specialty CL & Myopia Management" },
    { doctorId: manish.id, branchId: patna.id, assignmentMode: "UNAVAILABLE", allowedAppointmentTypeCodes: [], minNoticeHours: 0, notes: "Not available at Patna" },
    { doctorId: manish.id, branchId: jamshedpur.id, assignmentMode: "UNAVAILABLE", allowedAppointmentTypeCodes: [], minNoticeHours: 0, notes: "Not available at Jamshedpur" },
  ];

  for (const a of assignmentSpecs) {
    await db
      .insert(doctorBranchAssignments)
      .values({
        organizationId: org.id,
        doctorId: a.doctorId,
        branchId: a.branchId,
        assignmentMode: a.assignmentMode,
        allowedAppointmentTypeCodes: a.allowedAppointmentTypeCodes,
        minNoticeHours: a.minNoticeHours,
        isActive: a.assignmentMode !== "UNAVAILABLE",
        notes: a.notes,
      })
      .onConflictDoUpdate({
        target: [
          doctorBranchAssignments.organizationId,
          doctorBranchAssignments.doctorId,
          doctorBranchAssignments.branchId,
        ],
        set: {
          assignmentMode: a.assignmentMode,
          allowedAppointmentTypeCodes: a.allowedAppointmentTypeCodes,
          minNoticeHours: a.minNoticeHours,
          isActive: a.assignmentMode !== "UNAVAILABLE",
          notes: a.notes,
          updatedAt: new Date(),
        },
      });
  }
  console.log("✔ Upserted 16 practitioner × branch matrix assignments");

  // 5. Upsert Eye-Care Service Tariffs & Medicines
  const tariffByName = new Map<string, ServiceTariffEntity>();
  for (const t of EYE_CARE_TARIFFS) {
    const [existing] = await db
      .select()
      .from(serviceTariffs)
      .where(and(eq(serviceTariffs.organizationId, org.id), eq(serviceTariffs.name, t.name)))
      .limit(1);

    if (existing) {
      tariffByName.set(t.name, existing);
    } else {
      const [created] = await db
        .insert(serviceTariffs)
        .values({
          organizationId: org.id,
          name: t.name,
          category: t.category,
          price: t.price,
          taxRate: t.taxRate,
          hsnSacCode: t.hsnSacCode,
          isActive: true,
        })
        .returning();
      tariffByName.set(t.name, created);
    }
  }

  let newMedCount = 0;
  for (const med of EYE_CARE_MEDICINES) {
    const [existing] = await db
      .select()
      .from(medicineMaster)
      .where(
        and(
          eq(medicineMaster.organizationId, org.id),
          eq(medicineMaster.brandName, med.brandName),
          eq(medicineMaster.form, med.form)
        )
      )
      .limit(1);

    if (!existing) {
      await db.insert(medicineMaster).values({
        organizationId: org.id,
        ...med,
        isActive: true,
      });
      newMedCount++;
    }
  }
  console.log(`✔ Seeded ${tariffByName.size} eye-care tariffs & ${newMedCount} new eye-care formulary items`);

  // 6. Upsert All 15 SOP Appointment Types
  const primaryBranchIds = [noida.id, lajpat.id];
  const outstationBranchIds = [patna.id, jamshedpur.id];

  const appointmentTypeSpecs = [
    {
      displayOrder: 1,
      code: "GEN_EYE_CONSULT",
      name: "General Eye Consultation",
      category: "CONSULTATION" as const,
      durationMinutes: 30,
      durationMaxMinutes: null,
      bufferAfterMinutes: 0,
      allowedBranchIds: primaryBranchIds,
      practitionerRule: "ANY_AVAILABLE" as const,
      allowedDoctorIds: [] as string[],
      preferredDoctorId: null,
      preRegMode: "NONE" as const,
      requiresReferral: false,
      requiresExistingPatient: false,
      allowExistingOrReferral: false,
      requiresDoctorApproval: false,
      defaultTariffId: tariffByName.get("General Eye Consultation")?.id ?? null,
      notes: "Standard comprehensive eye examination. Any available practitioner at Noida or Lajpat Nagar.",
    },
    {
      displayOrder: 2,
      code: "MYOPIA_MGMT",
      name: "Myopia Management",
      category: "CONSULTATION" as const,
      durationMinutes: 45,
      durationMaxMinutes: null,
      bufferAfterMinutes: 0,
      allowedBranchIds: primaryBranchIds,
      practitionerRule: "SPECIFIC_LIST" as const,
      allowedDoctorIds: [manish.id],
      preferredDoctorId: manish.id,
      preRegMode: "REQUIRED" as const,
      requiresReferral: false,
      requiresExistingPatient: false,
      allowExistingOrReferral: false,
      requiresDoctorApproval: false,
      defaultTariffId: tariffByName.get("Myopia Management Assessment")?.id ?? null,
      notes: "Assigned to Manish Bhagat (Lajpat Nagar full-time primary; Noida on-demand).",
    },
    {
      displayOrder: 3,
      code: "AMBLYOPIA_THERAPY",
      name: "Amblyopia (Lazy Eye) Therapy",
      category: "THERAPY" as const,
      durationMinutes: 45,
      durationMaxMinutes: null,
      bufferAfterMinutes: 0,
      allowedBranchIds: primaryBranchIds,
      practitionerRule: "ANY_AVAILABLE" as const,
      allowedDoctorIds: [] as string[],
      preferredDoctorId: sumon.id,
      preRegMode: "REQUIRED" as const,
      requiresReferral: false,
      requiresExistingPatient: false,
      allowExistingOrReferral: false,
      requiresDoctorApproval: false,
      defaultTariffId: tariffByName.get("Amblyopia (Lazy Eye) Therapy Session")?.id ?? null,
      notes: "Pre-registration required. Any available practitioner at Noida or Lajpat Nagar.",
    },
    {
      displayOrder: 4,
      code: "VISION_THERAPY",
      name: "Vision Therapy (Binocular Vision)",
      category: "THERAPY" as const,
      durationMinutes: 45,
      durationMaxMinutes: 60,
      bufferAfterMinutes: 0,
      allowedBranchIds: primaryBranchIds,
      practitionerRule: "ANY_AVAILABLE" as const,
      allowedDoctorIds: [] as string[],
      preferredDoctorId: sumon.id,
      preRegMode: "REQUIRED" as const,
      requiresReferral: false,
      requiresExistingPatient: false,
      allowExistingOrReferral: false,
      requiresDoctorApproval: false,
      defaultTariffId: tariffByName.get("Vision Therapy (Binocular Vision) Session")?.id ?? null,
      notes: "45–60 min session duration (duration override requires Branch Incharge if extended to 60 min).",
    },
    {
      displayOrder: 5,
      code: "LOW_VISION_REHAB",
      name: "Low Vision Rehabilitation",
      category: "REHABILITATION" as const,
      durationMinutes: 60,
      durationMaxMinutes: null,
      bufferAfterMinutes: 0,
      allowedBranchIds: primaryBranchIds,
      practitionerRule: "PREFERRED" as const,
      allowedDoctorIds: [rajeevDoc.id, sumon.id, manish.id],
      preferredDoctorId: rajeevDoc.id,
      preRegMode: "REQUIRED" as const,
      requiresReferral: false,
      requiresExistingPatient: false,
      allowExistingOrReferral: false,
      requiresDoctorApproval: true,
      defaultTariffId: tariffByName.get("Low Vision Rehabilitation Assessment")?.id ?? null,
      notes: "Dr. Rajeev Prasad preferred; confirm Dr. Rajeev availability before booking.",
    },
    {
      displayOrder: 6,
      code: "NEURO_VISION_REHAB",
      name: "Neuro Vision Rehabilitation",
      category: "REHABILITATION" as const,
      durationMinutes: 60,
      durationMaxMinutes: null,
      bufferAfterMinutes: 0,
      allowedBranchIds: primaryBranchIds,
      practitionerRule: "REQUIRED" as const,
      allowedDoctorIds: [rajeevDoc.id],
      preferredDoctorId: rajeevDoc.id,
      preRegMode: "REQUIRED" as const,
      requiresReferral: true,
      requiresExistingPatient: false,
      allowExistingOrReferral: false,
      requiresDoctorApproval: false,
      defaultTariffId: tariffByName.get("Neuro Vision Rehabilitation Consultation")?.id ?? null,
      notes: "Referral-only. Strictly requires Dr. Rajeev Prasad (min 48h advance notice).",
    },
    {
      displayOrder: 7,
      code: "DIPLOPIA_CORRECTION",
      name: "Diplopia Correction",
      category: "REHABILITATION" as const,
      durationMinutes: 45,
      durationMaxMinutes: null,
      bufferAfterMinutes: 0,
      allowedBranchIds: primaryBranchIds,
      practitionerRule: "PREFERRED" as const,
      allowedDoctorIds: [rajeevDoc.id, sumon.id],
      preferredDoctorId: rajeevDoc.id,
      preRegMode: "REQUIRED" as const,
      requiresReferral: false,
      requiresExistingPatient: false,
      allowExistingOrReferral: true,
      requiresDoctorApproval: false,
      defaultTariffId: tariffByName.get("Diplopia Correction Evaluation")?.id ?? null,
      notes: "Referral or existing patient only. Dr. Rajeev Prasad preferred / Sumon K. Sarkar.",
    },
    {
      displayOrder: 8,
      code: "SPECIALTY_CONTACT_LENS",
      name: "Specialty Contact Lens",
      category: "CONSULTATION" as const,
      durationMinutes: 45,
      durationMaxMinutes: null,
      bufferAfterMinutes: 15,
      allowedBranchIds: primaryBranchIds,
      practitionerRule: "SPECIFIC_LIST" as const,
      allowedDoctorIds: [manish.id],
      preferredDoctorId: manish.id,
      preRegMode: "REQUIRED" as const,
      requiresReferral: false,
      requiresExistingPatient: false,
      allowExistingOrReferral: false,
      requiresDoctorApproval: false,
      defaultTariffId: tariffByName.get("Specialty Contact Lens Fitting & Trial")?.id ?? null,
      notes: "45 min consultation + mandatory 15-min post-slot buffer. Manish Bhagat.",
    },
    {
      displayOrder: 9,
      code: "CUSTOM_OCULAR_PROSTHESIS",
      name: "Custom Made Ocular Prosthesis",
      category: "PROSTHESIS" as const,
      durationMinutes: 60,
      durationMaxMinutes: null,
      bufferAfterMinutes: 0,
      allowedBranchIds: [lajpat.id],
      practitionerRule: "REQUIRED" as const,
      allowedDoctorIds: [rajeevDoc.id],
      preferredDoctorId: rajeevDoc.id,
      preRegMode: "REQUIRED" as const,
      requiresReferral: true,
      requiresExistingPatient: false,
      allowExistingOrReferral: false,
      requiresDoctorApproval: true,
      defaultTariffId: tariffByName.get("Custom Made Ocular Prosthesis Consultation")?.id ?? null,
      notes: "Lajpat Nagar branch only. Referral only + Dr. Rajeev Prasad explicit approval before confirmation.",
    },
    {
      displayOrder: 10,
      code: "FOLLOWUP_VT",
      name: "Follow-up Consultation (VT)",
      category: "FOLLOW_UP" as const,
      durationMinutes: 15,
      durationMaxMinutes: null,
      bufferAfterMinutes: 0,
      allowedBranchIds: primaryBranchIds,
      practitionerRule: "SPECIFIC_LIST" as const,
      allowedDoctorIds: [rajeevDoc.id, sumon.id],
      preferredDoctorId: sumon.id,
      preRegMode: "AUTO" as const,
      requiresReferral: false,
      requiresExistingPatient: true,
      allowExistingOrReferral: false,
      requiresDoctorApproval: false,
      defaultTariffId: tariffByName.get("Follow-up Consultation (Vision Therapy)")?.id ?? null,
      notes: "Auto pre-reg for existing Vision Therapy patients. Dr. Rajeev Prasad / Sumon K. Sarkar.",
    },
    {
      displayOrder: 11,
      code: "OUTSTATION_CONSULT",
      name: "Outstation Consultation (Patna / Jamshedpur)",
      category: "OUTSTATION" as const,
      durationMinutes: 45,
      durationMaxMinutes: null,
      bufferAfterMinutes: 0,
      allowedBranchIds: outstationBranchIds,
      practitionerRule: "REQUIRED" as const,
      allowedDoctorIds: [rajeevDoc.id],
      preferredDoctorId: rajeevDoc.id,
      preRegMode: "REQUIRED" as const,
      requiresReferral: false,
      requiresExistingPatient: false,
      allowExistingOrReferral: false,
      requiresDoctorApproval: false,
      defaultTariffId: tariffByName.get("Outstation Specialty Eye Consultation")?.id ?? null,
      notes: "Patna & Jamshedpur only. Dr. Rajeev Prasad only; 2 visits/month; advance booking opens 3 weeks prior.",
    },
    {
      displayOrder: 12,
      code: "FOLLOWUP_CL_MYOPIA",
      name: "Follow-up Consultation (CL/Myopia)",
      category: "FOLLOW_UP" as const,
      durationMinutes: 20,
      durationMaxMinutes: null,
      bufferAfterMinutes: 0,
      allowedBranchIds: primaryBranchIds,
      practitionerRule: "REQUIRED" as const,
      allowedDoctorIds: [manish.id],
      preferredDoctorId: manish.id,
      preRegMode: "AUTO" as const,
      requiresReferral: false,
      requiresExistingPatient: true,
      allowExistingOrReferral: false,
      requiresDoctorApproval: false,
      defaultTariffId: tariffByName.get("Follow-up Consultation (CL / Myopia)")?.id ?? null,
      notes: "Auto pre-reg for existing CL/Myopia patients. Manish Bhagat.",
    },
    {
      displayOrder: 13,
      code: "OCULAR_DIAGNOSTICS",
      name: "Ocular Diagnostics",
      category: "DIAGNOSTIC" as const,
      durationMinutes: 30,
      durationMaxMinutes: null,
      bufferAfterMinutes: 0,
      allowedBranchIds: primaryBranchIds,
      practitionerRule: "REQUIRED" as const,
      allowedDoctorIds: [manish.id],
      preferredDoctorId: manish.id,
      preRegMode: "REQUIRED" as const,
      requiresReferral: false,
      requiresExistingPatient: false,
      allowExistingOrReferral: false,
      requiresDoctorApproval: false,
      defaultTariffId: tariffByName.get("Ocular Diagnostics (Topography / Biometry / OCT)")?.id ?? null,
      notes: "Manish Bhagat at Noida / Lajpat Nagar.",
    },
    {
      displayOrder: 14,
      code: "DRY_EYE",
      name: "Dry Eye",
      category: "CONSULTATION" as const,
      durationMinutes: 30,
      durationMaxMinutes: null,
      bufferAfterMinutes: 0,
      allowedBranchIds: primaryBranchIds,
      practitionerRule: "ANY_AVAILABLE" as const,
      allowedDoctorIds: [] as string[],
      preferredDoctorId: null,
      preRegMode: "REQUIRED" as const,
      requiresReferral: false,
      requiresExistingPatient: false,
      allowExistingOrReferral: false,
      requiresDoctorApproval: false,
      defaultTariffId: tariffByName.get("Dry Eye Evaluation & Tear Film Workup")?.id ?? null,
      notes: "Any available practitioner at Noida or Lajpat Nagar.",
    },
    {
      displayOrder: 15,
      code: "WALK_IN",
      name: "Walk-in (Any Condition)",
      category: "WALK_IN" as const,
      durationMinutes: 30,
      durationMaxMinutes: null,
      bufferAfterMinutes: 0,
      allowedBranchIds: primaryBranchIds,
      practitionerRule: "ANY_AVAILABLE" as const,
      allowedDoctorIds: [] as string[],
      preferredDoctorId: null,
      preRegMode: "NONE" as const,
      requiresReferral: false,
      requiresExistingPatient: false,
      allowExistingOrReferral: false,
      requiresDoctorApproval: false,
      defaultTariffId: tariffByName.get("General Eye Consultation")?.id ?? null,
      notes: "Walk-in triage at Noida or Lajpat Nagar; routed to any available practitioner depending on clinical condition.",
    },
  ];

  for (const spec of appointmentTypeSpecs) {
    await db
      .insert(appointmentTypes)
      .values({
        organizationId: org.id,
        ...spec,
        isActive: true,
      })
      .onConflictDoUpdate({
        target: [appointmentTypes.organizationId, appointmentTypes.code],
        set: {
          name: spec.name,
          category: spec.category,
          durationMinutes: spec.durationMinutes,
          durationMaxMinutes: spec.durationMaxMinutes,
          bufferAfterMinutes: spec.bufferAfterMinutes,
          allowedBranchIds: spec.allowedBranchIds,
          practitionerRule: spec.practitionerRule,
          allowedDoctorIds: spec.allowedDoctorIds,
          preferredDoctorId: spec.preferredDoctorId,
          preRegMode: spec.preRegMode,
          requiresReferral: spec.requiresReferral,
          requiresExistingPatient: spec.requiresExistingPatient,
          allowExistingOrReferral: spec.allowExistingOrReferral,
          requiresDoctorApproval: spec.requiresDoctorApproval,
          defaultTariffId: spec.defaultTariffId,
          notes: spec.notes,
          displayOrder: spec.displayOrder,
          isActive: true,
          updatedAt: new Date(),
        },
      });
  }
  console.log("✔ Upserted all 15 SOP appointment types");

  // 7. Seed Branch-Scoped Weekly Schedules
  // Clean up any legacy unbranched schedules for seeded practitioners so branch-scoped rosters take precedence cleanly
  await db
    .delete(doctorSchedules)
    .where(
      and(
        eq(doctorSchedules.organizationId, org.id),
        inArray(doctorSchedules.doctorId, [rajeevDoc.id, sumon.id, manish.id]),
        isNull(doctorSchedules.branchId)
      )
    );

  const scheduleSpecs: Array<{
    doctorId: string;
    branchId: string;
    days: number[];
    startTime: string;
    endTime: string;
    slotDurationMins: number;
  }> = [
    // Sumon K. Sarkar: Noida full-time Mon-Sat 09:30-19:00
    { doctorId: sumon.id, branchId: noida.id, days: [1, 2, 3, 4, 5, 6], startTime: "09:30", endTime: "19:00", slotDurationMins: 15 },
    // Manish Bhagat: Lajpat Nagar full-time Mon-Sat 09:30-19:00
    { doctorId: manish.id, branchId: lajpat.id, days: [1, 2, 3, 4, 5, 6], startTime: "09:30", endTime: "19:00", slotDurationMins: 15 },
    // Dr. Rajeev Prasad: Scheduled visits Mon/Wed/Fri Noida, Tue/Thu/Sat Lajpat Nagar
    { doctorId: rajeevDoc.id, branchId: noida.id, days: [1, 3, 5], startTime: "10:00", endTime: "18:00", slotDurationMins: 15 },
    { doctorId: rajeevDoc.id, branchId: lajpat.id, days: [2, 4, 6], startTime: "10:00", endTime: "18:00", slotDurationMins: 15 },
  ];

  let scheduleCount = 0;
  for (const s of scheduleSpecs) {
    for (const day of s.days) {
      const [existing] = await db
        .select()
        .from(doctorSchedules)
        .where(
          and(
            eq(doctorSchedules.organizationId, org.id),
            eq(doctorSchedules.doctorId, s.doctorId),
            eq(doctorSchedules.branchId, s.branchId),
            eq(doctorSchedules.dayOfWeek, day)
          )
        )
        .limit(1);

      if (!existing) {
        await db.insert(doctorSchedules).values({
          organizationId: org.id,
          doctorId: s.doctorId,
          branchId: s.branchId,
          dayOfWeek: day,
          startTime: s.startTime,
          endTime: s.endTime,
          slotDurationMins: s.slotDurationMins,
          isActive: true,
        });
        scheduleCount++;
      }
    }
  }
  console.log(`✔ Seeded ${scheduleCount} new branch-scoped weekly schedule entries`);

  // 8. Phase 2: Seed Monthly Visit Calendars (Scheduled Visits & 2x/Month Outstation) + National Public Holidays
  const holidaySpecs = [
    {
      holidayDate: "2026-12-25",
      name: "Christmas Day",
      holidayType: "NATIONAL_PUBLIC" as const,
      reason: "National Public Holiday — All branches closed",
    },
    {
      holidayDate: "2027-01-26",
      name: "Republic Day",
      holidayType: "NATIONAL_PUBLIC" as const,
      reason: "National Public Holiday — All branches closed",
    },
  ];

  const holidayDateSet = new Set(holidaySpecs.map((h) => h.holidayDate));
  for (const h of holidaySpecs) {
    const [existingHoliday] = await db
      .select()
      .from(clinicHolidays)
      .where(
        and(
          eq(clinicHolidays.organizationId, org.id),
          eq(clinicHolidays.holidayDate, h.holidayDate),
          isNull(clinicHolidays.branchId),
          eq(clinicHolidays.isActive, true)
        )
      )
      .limit(1);

    if (!existingHoliday) {
      await db.insert(clinicHolidays).values({
        organizationId: org.id,
        branchId: null,
        holidayDate: h.holidayDate,
        name: h.name,
        holidayType: h.holidayType,
        isEmergency: false,
        reason: h.reason,
        isActive: true,
      });
    }
  }
  console.log(`✔ Upserted ${holidaySpecs.length} national public holidays`);

  const buildWeekdayDatesForMonth = (
    yearMonth: string,
    allowedDays: number[],
    startTime: string,
    endTime: string
  ): MonthlyVisitDateEntry[] => {
    const [y, m] = yearMonth.split("-").map(Number);
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const out: MonthlyVisitDateEntry[] = [];
    for (let day = 1; day <= daysInMonth; day++) {
      const dt = new Date(Date.UTC(y, m - 1, day));
      const dow = dt.getUTCDay();
      const dateStr = dt.toISOString().split("T")[0];
      if (allowedDays.includes(dow) && !holidayDateSet.has(dateStr)) {
        out.push({
          date: dateStr,
          startTime,
          endTime,
          slotDurationMins: 15,
          status: "ACTIVE",
        });
      }
    }
    return out;
  };

  const monthlyCalendarSpecs: Array<{
    doctorId: string;
    branchId: string;
    calendarMonth: string;
    visitType: "SCHEDULED_VISIT" | "OUTSTATION";
    visitDatesJson: MonthlyVisitDateEntry[];
    publishedAt: Date;
    notes: string;
  }> = [
    // Dec 2026
    {
      doctorId: rajeevDoc.id,
      branchId: noida.id,
      calendarMonth: "2026-12",
      visitType: "SCHEDULED_VISIT",
      visitDatesJson: buildWeekdayDatesForMonth("2026-12", [1, 3, 5], "10:00", "18:00"),
      publishedAt: new Date("2026-12-01T03:30:00.000Z"),
      notes: "Dr. Rajeev Prasad Mon/Wed/Fri scheduled visits at Noida",
    },
    {
      doctorId: rajeevDoc.id,
      branchId: lajpat.id,
      calendarMonth: "2026-12",
      visitType: "SCHEDULED_VISIT",
      visitDatesJson: buildWeekdayDatesForMonth("2026-12", [2, 4, 6], "10:00", "18:00"),
      publishedAt: new Date("2026-12-01T03:30:00.000Z"),
      notes: "Dr. Rajeev Prasad Tue/Thu/Sat scheduled visits at Lajpat Nagar",
    },
    {
      doctorId: rajeevDoc.id,
      branchId: patna.id,
      calendarMonth: "2026-12",
      visitType: "OUTSTATION",
      visitDatesJson: [
        { date: "2026-12-12", startTime: "09:30", endTime: "19:00", slotDurationMins: 15, status: "ACTIVE" },
        { date: "2026-12-26", startTime: "09:30", endTime: "19:00", slotDurationMins: 15, status: "ACTIVE" },
      ],
      publishedAt: new Date("2026-12-01T03:30:00.000Z"),
      notes: "Patna 2x/month outstation camp (bookings open 21 days prior)",
    },
    {
      doctorId: rajeevDoc.id,
      branchId: jamshedpur.id,
      calendarMonth: "2026-12",
      visitType: "OUTSTATION",
      visitDatesJson: [
        { date: "2026-12-19", startTime: "09:30", endTime: "19:00", slotDurationMins: 15, status: "ACTIVE" },
        { date: "2026-12-30", startTime: "09:30", endTime: "19:00", slotDurationMins: 15, status: "ACTIVE" },
      ],
      publishedAt: new Date("2026-12-01T03:30:00.000Z"),
      notes: "Jamshedpur 2x/month outstation camp (bookings open 21 days prior)",
    },
    // Jan 2027
    {
      doctorId: rajeevDoc.id,
      branchId: noida.id,
      calendarMonth: "2027-01",
      visitType: "SCHEDULED_VISIT",
      visitDatesJson: buildWeekdayDatesForMonth("2027-01", [1, 3, 5], "10:00", "18:00"),
      publishedAt: new Date("2027-01-01T03:30:00.000Z"),
      notes: "Dr. Rajeev Prasad Mon/Wed/Fri scheduled visits at Noida",
    },
    {
      doctorId: rajeevDoc.id,
      branchId: lajpat.id,
      calendarMonth: "2027-01",
      visitType: "SCHEDULED_VISIT",
      visitDatesJson: buildWeekdayDatesForMonth("2027-01", [2, 4, 6], "10:00", "18:00"),
      publishedAt: new Date("2027-01-01T03:30:00.000Z"),
      notes: "Dr. Rajeev Prasad Tue/Thu/Sat scheduled visits at Lajpat Nagar",
    },
    {
      doctorId: rajeevDoc.id,
      branchId: patna.id,
      calendarMonth: "2027-01",
      visitType: "OUTSTATION",
      visitDatesJson: [
        { date: "2027-01-09", startTime: "09:30", endTime: "19:00", slotDurationMins: 15, status: "ACTIVE" },
        { date: "2027-01-23", startTime: "09:30", endTime: "19:00", slotDurationMins: 15, status: "ACTIVE" },
      ],
      publishedAt: new Date("2027-01-01T03:30:00.000Z"),
      notes: "Patna 2x/month outstation camp",
    },
    {
      doctorId: rajeevDoc.id,
      branchId: jamshedpur.id,
      calendarMonth: "2027-01",
      visitType: "OUTSTATION",
      visitDatesJson: [
        { date: "2027-01-16", startTime: "09:30", endTime: "19:00", slotDurationMins: 15, status: "ACTIVE" },
        { date: "2027-01-30", startTime: "09:30", endTime: "19:00", slotDurationMins: 15, status: "ACTIVE" },
      ],
      publishedAt: new Date("2027-01-01T03:30:00.000Z"),
      notes: "Jamshedpur 2x/month outstation camp",
    },
  ];

  for (const cal of monthlyCalendarSpecs) {
    await db
      .insert(monthlyVisitCalendars)
      .values({
        organizationId: org.id,
        doctorId: cal.doctorId,
        branchId: cal.branchId,
        calendarMonth: cal.calendarMonth,
        visitType: cal.visitType,
        visitDatesJson: cal.visitDatesJson,
        status: "PUBLISHED",
        publishedAt: cal.publishedAt,
        publishedByUserId: targetOrgId === VISUAL_EYEZ_ORG_ID ? DR_RAJEEV_USER_ID : null,
        notes: cal.notes,
      })
      .onConflictDoUpdate({
        target: [
          monthlyVisitCalendars.organizationId,
          monthlyVisitCalendars.doctorId,
          monthlyVisitCalendars.branchId,
          monthlyVisitCalendars.calendarMonth,
        ],
        set: {
          visitType: cal.visitType,
          visitDatesJson: cal.visitDatesJson,
          status: "PUBLISHED",
          publishedAt: cal.publishedAt,
          notes: cal.notes,
          updatedAt: new Date(),
        },
      });
  }
  console.log(`✔ Upserted ${monthlyCalendarSpecs.length} published monthly visit calendars (2026-12 & 2027-01)`);

  const therapySoftwareProducts = [
    {
      sku: "SW-EYEHERO-6M",
      name: "Eye Hero software for 6 months",
      genericName: "Vision Therapy Software Subscription (6 Months, 18% GST Included)",
      manufacturer: "Visual Eyez",
      batchNumber: "SUB-6M-18GST",
      sellingPrice: "50000.00",
    },
    {
      sku: "SW-WEBVISION-3M",
      name: "Web Vision software 3 months",
      genericName: "Vision Therapy Software Subscription (3 Months, 18% GST Included)",
      manufacturer: "Visual Eyez",
      batchNumber: "SUB-3M-18GST",
      sellingPrice: "40000.00",
    },
    {
      sku: "SW-HTS-INET",
      name: "HTS iNet",
      genericName: "Binocular Vision Therapy Software Subscription (18% GST Included)",
      manufacturer: "HTS",
      batchNumber: "SUB-18GST",
      sellingPrice: "40000.00",
    },
    {
      sku: "SW-OPTICS-3M",
      name: "Optics trainer 3 months",
      genericName: "Vision Therapy Software Subscription (3 Months, 18% GST Included)",
      manufacturer: "Optics Trainer",
      batchNumber: "SUB-3M-18GST",
      sellingPrice: "50000.00",
    },
  ] as const;

  const branchTargets = [noida, lajpat, patna, jamshedpur];
  let softwareSeedCount = 0;
  for (const br of branchTargets) {
    for (const prod of therapySoftwareProducts) {
      const [itemRow] = await db
        .insert(inventoryItems)
        .values({
          organizationId: org.id,
          branchId: br.id,
          sku: prod.sku,
          name: prod.name,
          genericName: prod.genericName,
          category: "software",
          manufacturer: prod.manufacturer,
          rackLocation: "SOFTWARE",
          reorderLevel: 5,
          gstRate: "18.00",
          isActive: "true",
        })
        .onConflictDoUpdate({
          target: [inventoryItems.organizationId, inventoryItems.branchId, inventoryItems.sku],
          set: {
            name: prod.name,
            genericName: prod.genericName,
            category: "software",
            manufacturer: prod.manufacturer,
            rackLocation: "SOFTWARE",
            reorderLevel: 5,
            gstRate: "18.00",
            isActive: "true",
            updatedAt: new Date(),
          },
        })
        .returning({ id: inventoryItems.id });

      const existingBatches = await db
        .select({ id: inventoryBatches.id })
        .from(inventoryBatches)
        .where(
          and(
            eq(inventoryBatches.organizationId, org.id),
            eq(inventoryBatches.itemId, itemRow.id),
            eq(inventoryBatches.batchNumber, prod.batchNumber)
          )
        )
        .limit(1);

      if (existingBatches.length > 0) {
        await db
          .update(inventoryBatches)
          .set({
            sellingPrice: prod.sellingPrice,
            expiryDate: "N/A",
          })
          .where(eq(inventoryBatches.id, existingBatches[0].id));
      } else {
        await db.insert(inventoryBatches).values({
          organizationId: org.id,
          itemId: itemRow.id,
          batchNumber: prod.batchNumber,
          expiryDate: "N/A",
          quantityInStock: 100,
          purchasePrice: "0.00",
          sellingPrice: prod.sellingPrice,
        });
      }
      softwareSeedCount += 1;
    }
  }
  console.log(`✔ Upserted ${softwareSeedCount} therapy software stock items across 4 branches (18% GST included)`);

  console.log("==> Visual Eyez India Phase 1 & Phase 2 seed completed successfully!");

  return {
    organizationId: org.id,
    branches: {
      noida: noida.id,
      lajpat: lajpat.id,
      patna: patna.id,
      jamshedpur: jamshedpur.id,
    },
    practitioners: {
      rajeev: rajeevDoc.id,
      sumon: sumon.id,
      manish: manish.id,
    },
  };
}

const isCliEntry =
  typeof process !== "undefined" &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isCliEntry) {
  const args = process.argv.slice(2);
  const orgIdx = args.indexOf("--org");
  const orgId = orgIdx !== -1 && args[orgIdx + 1] ? args[orgIdx + 1] : VISUAL_EYEZ_ORG_ID;

  seedVisualEyezIndia(orgId)
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("Visual Eyez India seed failed:", err);
      process.exit(1);
    });
}
