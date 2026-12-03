import "dotenv/config";
import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import crypto from "node:crypto";
import { eq, and } from "drizzle-orm";
import { NextRequest } from "next/server";

const TEST_CRON_SECRET =
  process.env.INTERNAL_CRON_SECRET && process.env.INTERNAL_CRON_SECRET.length > 0
    ? process.env.INTERNAL_CRON_SECRET
    : "test-internal-cron-secret-32chars";
process.env.INTERNAL_CRON_SECRET = TEST_CRON_SECRET;

let db: typeof import("../lib/drizzle").db;
let organizations: typeof import("../db/schema").organizations;
let clinicProfiles: typeof import("../db/schema").clinicProfiles;
let agentAuditLog: typeof import("../db/schema").agentAuditLog;
let BranchService: typeof import("../services/domain/branch-service").BranchService;
let DoctorService: typeof import("../services/domain/doctor-service").DoctorService;
let meRoute: typeof import("../app/api/agent/me/route");
let tokenRoute: typeof import("../app/api/internal/doctor-agent-tokens/route");

function internalReq(
  secret: string | null,
  ipAddress = `203.0.113.${Math.floor(Math.random() * 200) + 10}`
): NextRequest {
  const headers: Record<string, string> = {
    "x-forwarded-for": `${ipAddress}, 10.0.0.1`,
  };
  if (secret !== null) {
    headers.Authorization = `Bearer ${secret}`;
  }
  return new NextRequest("http://localhost:3000/api/internal/doctor-agent-tokens", {
    method: "GET",
    headers,
  });
}

describe("Internal Doctor Agent Tokens Sync (/api/internal/doctor-agent-tokens)", () => {
  let orgId: string;
  let branchId: string;
  let enabledDocId: string;
  let enabledDocToken: string;
  let disabledDocId: string;
  let noPhoneDocId: string;
  let noTokenDocId: string;
  const testIps: string[] = [];

  before(async () => {
    ({ db } = await import("../lib/drizzle"));
    ({ organizations, clinicProfiles, agentAuditLog } = await import("../db/schema"));
    ({ BranchService } = await import("../services/domain/branch-service"));
    ({ DoctorService } = await import("../services/domain/doctor-service"));
    meRoute = await import("../app/api/agent/me/route");
    tokenRoute = await import("../app/api/internal/doctor-agent-tokens/route");

    const ts = Date.now();
    const [org] = await db
      .insert(organizations)
      .values({ name: "Token Sync Clinic", slug: `token-sync-${ts}`, isActive: true })
      .returning();
    orgId = org.id;

    await db.insert(clinicProfiles).values({
      organizationId: orgId,
      timezone: "Asia/Kolkata",
      defaultSlotMinutes: 30,
    });

    const branch = await BranchService.createBranch(orgId, {
      name: "Test Branch VEZ",
      branchCode: `VEZ${ts.toString().slice(-4)}`,
      branchType: "PRIMARY",
      isPrimary: true,
      addressLine1: "1 Clinic Road",
      city: "Noida",
      pincode: "201301",
      phone: "+911122334455",
    });
    branchId = branch.id;

    // 1. Enabled doctor with phone & token
    const enabledDoc = await DoctorService.createDoctor(orgId, {
      fullName: "Dr. Alpha Sync",
      specialty: "Optometry",
      primaryBranchId: branchId,
    });
    enabledDocId = enabledDoc.id;
    await DoctorService.updateDoctorAgentSettings(orgId, enabledDocId, {
      whatsappPhone: "919999000111",
      agentEnabled: true,
    });
    const rotEnabled = await DoctorService.rotateDoctorAgentToken(orgId, enabledDocId);
    assert.ok(rotEnabled?.agentToken);
    enabledDocToken = rotEnabled!.agentToken;

    // 2. Disabled doctor (agent_enabled = false) even with phone & token -> must be excluded
    const disabledDoc = await DoctorService.createDoctor(orgId, {
      fullName: "Dr. Beta Disabled",
      specialty: "Optometry",
      primaryBranchId: branchId,
    });
    disabledDocId = disabledDoc.id;
    await DoctorService.updateDoctorAgentSettings(orgId, disabledDocId, {
      whatsappPhone: "919999000222",
      agentEnabled: false,
    });
    await DoctorService.rotateDoctorAgentToken(orgId, disabledDocId);

    // 3. Enabled doctor with token but NO whatsapp_phone -> must be excluded
    const noPhoneDoc = await DoctorService.createDoctor(orgId, {
      fullName: "Dr. Gamma NoPhone",
      specialty: "Optometry",
      primaryBranchId: branchId,
    });
    noPhoneDocId = noPhoneDoc.id;
    await DoctorService.updateDoctorAgentSettings(orgId, noPhoneDocId, {
      agentEnabled: true,
    });
    await DoctorService.rotateDoctorAgentToken(orgId, noPhoneDocId);

    // 4. Enabled doctor with phone but NO agent_token -> must be excluded
    const noTokenDoc = await DoctorService.createDoctor(orgId, {
      fullName: "Dr. Delta NoToken",
      specialty: "Optometry",
      primaryBranchId: branchId,
    });
    noTokenDocId = noTokenDoc.id;
    await DoctorService.updateDoctorAgentSettings(orgId, noTokenDocId, {
      whatsappPhone: "919999000444",
      agentEnabled: true,
    });
  });

  after(async () => {
    for (const ip of testIps) {
      await db
        .delete(agentAuditLog)
        .where(and(eq(agentAuditLog.action, "agent_token_sync"), eq(agentAuditLog.ipAddress, ip)));
    }
    if (orgId) {
      await db.delete(organizations).where(eq(organizations.id, orgId));
    }
  });

  it("rejects missing or wrong secret with 401 invalid_token and Cache-Control: no-store", async () => {
    const resMissing = await tokenRoute.GET(internalReq(null));
    assert.strictEqual(resMissing.status, 401);
    assert.strictEqual(resMissing.headers.get("cache-control"), "no-store");
    assert.deepStrictEqual(await resMissing.json(), { ok: false, error: "invalid_token" });

    const resWrong = await tokenRoute.GET(internalReq("wrong-secret-value"));
    assert.strictEqual(resWrong.status, 401);
    assert.strictEqual(resWrong.headers.get("cache-control"), "no-store");
    assert.deepStrictEqual(await resWrong.json(), { ok: false, error: "invalid_token" });
  });

  it("returns only enabled doctors with phone & token, sorted by full_name, writes audit log, and works with /api/agent/me", async () => {
    const sourceIp = `198.51.100.${crypto.randomInt(10, 240)}`;
    testIps.push(sourceIp);

    const res = await tokenRoute.GET(internalReq(TEST_CRON_SECRET, sourceIp));
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers.get("cache-control"), "no-store");

    const body = (await res.json()) as {
      generatedAt: string;
      doctors: Array<{
        doctorId: string;
        fullName: string;
        whatsappPhone: string;
        agentToken: string;
        agentEnabled: boolean;
        branchCode: string | null;
        timezone: string;
      }>;
    };

    assert.ok(body.generatedAt && !Number.isNaN(Date.parse(body.generatedAt)));
    assert.ok(Array.isArray(body.doctors));

    // Sorted by fullName
    const names = body.doctors.map((d) => d.fullName);
    const sorted = [...names].sort((a, b) => a.localeCompare(b));
    assert.deepStrictEqual(names, sorted);

    // Included enabled doctor, excluded disabled / no-phone / no-token doctors
    const match = body.doctors.find((d) => d.doctorId === enabledDocId);
    assert.ok(match, "Enabled doctor must be returned");
    assert.strictEqual(match!.fullName, "Dr. Alpha Sync");
    assert.strictEqual(match!.whatsappPhone, "919999000111");
    assert.match(match!.whatsappPhone, /^\d+$/);
    assert.strictEqual(match!.agentToken, enabledDocToken);
    assert.strictEqual(match!.agentEnabled, true);
    assert.strictEqual(match!.timezone, "Asia/Kolkata");
    assert.ok(match!.branchCode && match!.branchCode.startsWith("VEZ"));

    assert.strictEqual(
      body.doctors.some((d) => d.doctorId === disabledDocId),
      false,
      "Disabled doctor must not be returned"
    );
    assert.strictEqual(
      body.doctors.some((d) => d.doctorId === noPhoneDocId),
      false,
      "Doctor without whatsapp_phone must not be returned"
    );
    assert.strictEqual(
      body.doctors.some((d) => d.doctorId === noTokenDocId),
      false,
      "Doctor without agent_token must not be returned"
    );

    // Audit log row recorded with doctor_id = null and count
    const auditRows = await db
      .select()
      .from(agentAuditLog)
      .where(
        and(eq(agentAuditLog.action, "agent_token_sync"), eq(agentAuditLog.ipAddress, sourceIp))
      );
    assert.strictEqual(auditRows.length, 1);
    assert.strictEqual(auditRows[0].doctorId, null);
    assert.deepStrictEqual(auditRows[0].payloadJson, { count: body.doctors.length });

    // Token actually works against /api/agent/me
    const meReq = new NextRequest("http://localhost:3000/api/agent/me", {
      method: "GET",
      headers: { Authorization: `Bearer ${match!.agentToken}` },
    });
    const meRes = await meRoute.GET(meReq);
    assert.strictEqual(meRes.status, 200);
    const meBody = (await meRes.json()) as { doctorId: string };
    assert.strictEqual(meBody.doctorId, enabledDocId);
  });

  it("reflects token rotation immediately without caching", async () => {
    const sourceIp = `198.51.100.${crypto.randomInt(10, 240)}`;
    testIps.push(sourceIp);

    const rotated = await DoctorService.rotateDoctorAgentToken(orgId, enabledDocId);
    assert.ok(rotated?.agentToken);
    assert.notStrictEqual(rotated!.agentToken, enabledDocToken);

    const res = await tokenRoute.GET(internalReq(TEST_CRON_SECRET, sourceIp));
    assert.strictEqual(res.status, 200);
    const body = (await res.json()) as {
      doctors: Array<{ doctorId: string; agentToken: string }>;
    };
    const match = body.doctors.find((d) => d.doctorId === enabledDocId);
    assert.strictEqual(match?.agentToken, rotated!.agentToken);
  });

  it("enforces 10 req/min rate limit per source IP (429 on 11th call)", async () => {
    const rateIp = `192.0.2.${crypto.randomInt(10, 240)}`;
    testIps.push(rateIp);

    for (let i = 0; i < 10; i++) {
      const res = await tokenRoute.GET(internalReq(TEST_CRON_SECRET, rateIp));
      assert.strictEqual(res.status, 200, `Request ${i + 1} should succeed`);
    }

    const blocked = await tokenRoute.GET(internalReq(TEST_CRON_SECRET, rateIp));
    assert.strictEqual(blocked.status, 429);
    assert.strictEqual(blocked.headers.get("cache-control"), "no-store");
    const blockedJson = (await blocked.json()) as { ok: boolean; error: string };
    assert.strictEqual(blockedJson.ok, false);
    assert.strictEqual(blockedJson.error, "rate_limited");
  });
});
