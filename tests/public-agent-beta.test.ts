import "dotenv/config";
import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";

const TEST_CRON_SECRET =
  process.env.INTERNAL_CRON_SECRET && process.env.INTERNAL_CRON_SECRET.length > 0
    ? process.env.INTERNAL_CRON_SECRET
    : "test-internal-cron-secret-32chars";
process.env.INTERNAL_CRON_SECRET = TEST_CRON_SECRET;

let db: typeof import("../lib/drizzle").db;
let organizations: typeof import("../db/schema").organizations;
let clinicProfiles: typeof import("../db/schema").clinicProfiles;
let doctorSchedules: typeof import("../db/schema").doctorSchedules;
let agentAuditLog: typeof import("../db/schema").agentAuditLog;
let BranchService: typeof import("../services/domain/branch-service").BranchService;
let DoctorService: typeof import("../services/domain/doctor-service").DoctorService;
let PublicAgentService: typeof import("../services/domain/public-agent-service").PublicAgentService;
let normalizeBetaPhoneEntries: typeof import("../services/domain/public-agent-service").normalizeBetaPhoneEntries;
let evaluatePatientAgentAccess: typeof import("../services/domain/public-agent-service").evaluatePatientAgentAccess;
let resolveBranchMatch: typeof import("../services/domain/public-agent-service").resolveBranchMatch;
let configRoute: typeof import("../app/api/internal/patient-agent-config/route");
let catalogRoute: typeof import("../app/api/agent/public/catalog/route");
let slotsRoute: typeof import("../app/api/agent/public/slots/route");
let appointmentsRoute: typeof import("../app/api/agent/public/appointments/route");

function getNextWeekdayDateString(targetDayOfWeek: number): string {
  const now = new Date();
  for (let i = 1; i <= 14; i++) {
    const candidate = new Date(now.getTime() + i * 86_400_000);
    if (candidate.getUTCDay() === targetDayOfWeek) {
      return candidate.toISOString().slice(0, 10);
    }
  }
  return new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10);
}

describe("Public Patient Beta Booking & Allowlist APIs", () => {
  let orgId = "";
  let orgSlug = "";
  let branchId = "";
  let doctorId = "";
  const testDate = getNextWeekdayDateString(2); // Next Tuesday
  const betaPhone = "919876500111";
  const nonBetaPhone = "919876500999";

  before(async () => {
    ({ db } = await import("../lib/drizzle"));
    ({ organizations, clinicProfiles, doctorSchedules, agentAuditLog } = await import("../db/schema"));
    ({ BranchService } = await import("../services/domain/branch-service"));
    ({ DoctorService } = await import("../services/domain/doctor-service"));
    ({
      PublicAgentService,
      normalizeBetaPhoneEntries,
      evaluatePatientAgentAccess,
      resolveBranchMatch,
    } = await import("../services/domain/public-agent-service"));
    configRoute = await import("../app/api/internal/patient-agent-config/route");
    catalogRoute = await import("../app/api/agent/public/catalog/route");
    slotsRoute = await import("../app/api/agent/public/slots/route");
    appointmentsRoute = await import("../app/api/agent/public/appointments/route");

    const ts = Date.now();
    orgSlug = `patient-beta-${ts}`;
    const [org] = await db
      .insert(organizations)
      .values({ name: "Patient Beta Eye Clinic", slug: orgSlug, isActive: true })
      .returning();
    orgId = org.id;

    await db.insert(clinicProfiles).values({
      organizationId: orgId,
      timezone: "Asia/Kolkata",
      defaultSlotMinutes: 30,
      patientAgentMode: "BETA_ALLOWLIST",
      patientBetaPhones: [{ phone: betaPhone, label: "Beta Tester 1", addedAt: new Date().toISOString() }],
    });

    const branch = await BranchService.createBranch(orgId, {
      name: "Visual Eyez — Beta Noida",
      branchCode: "BNOIDA",
      branchType: "PRIMARY",
      isPrimary: true,
      addressLine1: "Sector 20, Noida",
      city: "Noida",
      pincode: "201301",
      phone: "+919205240505",
      wabaPhoneNumber: "+919205266772",
    });
    branchId = branch.id;

    const doc = await DoctorService.createDoctor(orgId, {
      fullName: "Dr. Beta Consultant",
      specialty: "Optometry",
      primaryBranchId: branchId,
      consultationFee: "600",
    });
    doctorId = doc.id;

    await db.insert(doctorSchedules).values({
      organizationId: orgId,
      doctorId,
      branchId,
      dayOfWeek: 2, // Tuesday
      startTime: "10:00",
      endTime: "12:00",
      slotDurationMins: 30,
      isActive: true,
    });
  });

  after(async () => {
    if (orgId) {
      await db.delete(agentAuditLog).where(eq(agentAuditLog.organizationId, orgId));
      await db.delete(organizations).where(eq(organizations.id, orgId));
    }
  });

  it("normalizes beta phone entries and deduplicates by digits", () => {
    const res = normalizeBetaPhoneEntries([
      { phone: "9876543210", label: "First" },
      { phone: "+91 98765-43210", label: "Duplicate" },
      { phone: "09811122233", label: "With leading zero" },
    ]);
    assert.strictEqual(res.length, 2);
    assert.strictEqual(res[0].phone, "919876543210");
    assert.strictEqual(res[1].phone, "919811122233");
  });

  it("enforces DISABLED, BETA_ALLOWLIST, and OPEN patient access rules", () => {
    const disabled = evaluatePatientAgentAccess({
      mode: "DISABLED",
      betaPhones: [{ phone: betaPhone, addedAt: "" }],
      senderPhone: betaPhone,
    });
    assert.strictEqual(disabled.allowed, false);

    const blocked = evaluatePatientAgentAccess({
      mode: "BETA_ALLOWLIST",
      betaPhones: [{ phone: betaPhone, addedAt: "" }],
      senderPhone: nonBetaPhone,
    });
    assert.strictEqual(blocked.allowed, false);

    const allowed = evaluatePatientAgentAccess({
      mode: "BETA_ALLOWLIST",
      betaPhones: [{ phone: betaPhone, addedAt: "" }],
      senderPhone: "9876500111",
    });
    assert.strictEqual(allowed.allowed, true);

    const open = evaluatePatientAgentAccess({
      mode: "OPEN",
      betaPhones: [],
      senderPhone: nonBetaPhone,
    });
    assert.strictEqual(open.allowed, true);
  });

  it("rejects unauthorized requests with 401 invalid_token", async () => {
    const req = new NextRequest(
      `http://localhost:3000/api/internal/patient-agent-config?org=${orgSlug}`,
      { method: "GET" }
    );
    const res = await configRoute.GET(req);
    assert.strictEqual(res.status, 401);
  });

  it("syncs beta allowlist via /api/internal/patient-agent-config", async () => {
    const ip = `198.51.100.${Math.floor(Math.random() * 200) + 10}`;
    const req = new NextRequest(
      `http://localhost:3000/api/internal/patient-agent-config?org=${orgSlug}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${TEST_CRON_SECRET}`,
          "x-forwarded-for": ip,
        },
      }
    );
    const res = await configRoute.GET(req);
    assert.strictEqual(res.status, 200);
    const json = await res.json();
    assert.strictEqual(json.mode, "BETA_ALLOWLIST");
    assert.deepStrictEqual(json.allowedPhones, [betaPhone]);
  });

  it("blocks non-beta callers with 403 not_in_beta and allows beta callers to inspect catalog, check slots, and book", async () => {
    // 1. Non-beta blocked on slots
    const deniedReq = new NextRequest(
      `http://localhost:3000/api/agent/public/slots?org=${orgSlug}&centre=Noida&date=${testDate}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${TEST_CRON_SECRET}`,
          "x-sender-phone": nonBetaPhone,
        },
      }
    );
    const deniedRes = await slotsRoute.GET(deniedReq);
    assert.strictEqual(deniedRes.status, 403);
    const deniedJson = await deniedRes.json();
    assert.strictEqual(deniedJson.error, "not_in_beta");

    // 2. Beta caller reads catalog
    const catReq = new NextRequest(
      `http://localhost:3000/api/agent/public/catalog?org=${orgSlug}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${TEST_CRON_SECRET}`,
          "x-sender-phone": betaPhone,
        },
      }
    );
    const catRes = await catalogRoute.GET(catReq);
    assert.strictEqual(catRes.status, 200);
    const catJson = await catRes.json();
    assert.strictEqual(catJson.centres.length, 1);
    assert.strictEqual(catJson.doctors.length, 1);
    assert.strictEqual(resolveBranchMatch([], "Noida"), null);

    // 3. Beta caller checks slots
    const slotsReq = new NextRequest(
      `http://localhost:3000/api/agent/public/slots?org=${orgSlug}&centre=Noida&date=${testDate}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${TEST_CRON_SECRET}`,
          "x-sender-phone": betaPhone,
        },
      }
    );
    const slotsRes = await slotsRoute.GET(slotsReq);
    assert.strictEqual(slotsRes.status, 200);
    const slotsJson = await slotsRes.json();
    assert.strictEqual(slotsJson.doctors.length, 1);
    assert.ok(slotsJson.doctors[0].availableSlots.some((s: { time: string }) => s.time === "10:30"));

    // 4. Beta caller books an appointment
    const bookReq = new NextRequest(
      `http://localhost:3000/api/agent/public/appointments`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${TEST_CRON_SECRET}`,
          "Content-Type": "application/json",
          "x-sender-phone": betaPhone,
        },
        body: JSON.stringify({
          organizationSlug: orgSlug,
          patientName: "Beta Patient One",
          patientPhone: "9876500111",
          centre: "Noida",
          doctorId,
          date: testDate,
          time: "10:30",
        }),
      }
    );
    const bookRes = await appointmentsRoute.POST(bookReq);
    assert.strictEqual(bookRes.status, 201);
    const bookJson = await bookRes.json();
    assert.strictEqual(bookJson.ok, true);
    assert.strictEqual(bookJson.time, "10:30");
    assert.ok(bookJson.tokenNumber >= 1);

    // 5. Beta caller lists own appointments
    const listReq = new NextRequest(
      `http://localhost:3000/api/agent/public/appointments?org=${orgSlug}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${TEST_CRON_SECRET}`,
          "x-sender-phone": betaPhone,
        },
      }
    );
    const listRes = await appointmentsRoute.GET(listReq);
    assert.strictEqual(listRes.status, 200);
    const listJson = await listRes.json();
    assert.strictEqual(listJson.count, 1);
    assert.strictEqual(listJson.appointments[0].tokenNumber, bookJson.tokenNumber);

    // 6. Verify PublicAgentService updatePatientBetaConfig toggles mode cleanly
    const updated = await PublicAgentService.updatePatientBetaConfig(orgId, {
      mode: "DISABLED",
      betaPhones: [],
    });
    assert.strictEqual(updated.mode, "DISABLED");
  });
});
