import "dotenv/config";
import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import crypto from "node:crypto";
import { eq, and } from "drizzle-orm";
import { NextRequest } from "next/server";
import { db } from "../lib/drizzle";
import {
  organizations,
  clinicProfiles,
  doctors,
  patients,
  appointments,
  webhookOutbox,
  agentAuditLog,
} from "../db/schema";
import { BranchService } from "../services/domain/branch-service";
import { DoctorService } from "../services/domain/doctor-service";
import { ScheduleService } from "../services/domain/schedule-service";
import * as meRoute from "../app/api/agent/me/route";
import * as apptsRoute from "../app/api/agent/appointments/route";
import * as apptIdRoute from "../app/api/agent/appointments/[id]/route";
import * as slotsRoute from "../app/api/agent/slots/route";
import * as blocksRoute from "../app/api/agent/blocks/route";
import * as patientsRoute from "../app/api/agent/patients/route";

function getFutureWeekdayDate(targetDow: number, minDaysAhead = 4): string {
  const dt = new Date();
  dt.setUTCDate(dt.getUTCDate() + minDaysAhead);
  while (dt.getUTCDay() !== targetDow) {
    dt.setUTCDate(dt.getUTCDate() + 1);
  }
  return dt.toISOString().split("T")[0];
}

function agentReq(url: string, token: string | null, method = "GET", body?: unknown): NextRequest {
  const headers: Record<string, string> = {
    "X-Agent-Client": "hermes-doctor-mcp",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  return new NextRequest(url, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe("Doctor-Facing WhatsApp Agent API (/api/agent/*)", () => {
  let orgId: string;
  let branchId: string;
  let docAId: string;
  let docBId: string;
  let tokenA: string;
  let tokenB: string;
  let targetFriday: string;
  let holidaySaturday: string;
  let docBApptId: string;

  before(async () => {
    const ts = Date.now();
    const [org] = await db
      .insert(organizations)
      .values({ name: "Agent API Clinic", slug: `agent-clinic-${ts}`, isActive: true })
      .returning();
    orgId = org.id;

    await db.insert(clinicProfiles).values({
      organizationId: orgId,
      timezone: "Asia/Kolkata",
      defaultSlotMinutes: 30,
    });

    const branch = await BranchService.createBranch(orgId, {
      name: "Agent Branch HQ",
      branchCode: "AGHQ",
      branchType: "PRIMARY",
      isPrimary: true,
      addressLine1: "100 Medical Enclave",
      city: "New Delhi",
      pincode: "110024",
      phone: "+911122334455",
    });
    branchId = branch.id;

    const docA = await DoctorService.createDoctor(orgId, {
      fullName: "Dr. Sumon Agent",
      specialty: "Binocular Vision",
      primaryBranchId: branchId,
      consultationFee: "900.00",
    });
    docAId = docA.id;

    const docB = await DoctorService.createDoctor(orgId, {
      fullName: "Dr. Manish Agent",
      specialty: "Specialty CL",
      primaryBranchId: branchId,
      consultationFee: "1000.00",
    });
    docBId = docB.id;

    // Assign both doctors active recurring Friday & Saturday 09:00-13:00 (30 min slots) schedules
    for (const dId of [docAId, docBId]) {
      for (const dow of [5, 6]) {
        await ScheduleService.createSchedule(orgId, {
          doctorId: dId,
          branchId,
          dayOfWeek: dow,
          startTime: "09:00",
          endTime: "13:00",
          slotDurationMins: 30,
          isActive: true,
        });
      }
    }

    targetFriday = getFutureWeekdayDate(5, 5);
    const [y, m, d] = targetFriday.split("-").map(Number);
    const satDt = new Date(Date.UTC(y, m - 1, d + 1));
    holidaySaturday = satDt.toISOString().split("T")[0];

    await ScheduleService.createHoliday(orgId, {
      branchId: null,
      holidayDate: holidaySaturday,
      name: "Clinic National Holiday",
      holidayType: "NATIONAL_PUBLIC",
      dryRun: false,
    });

    await DoctorService.updateDoctorAgentSettings(orgId, docAId, {
      whatsappPhone: "918699381887",
      agentEnabled: true,
    });
    const rotA = await DoctorService.rotateDoctorAgentToken(orgId, docAId);
    assert.ok(rotA?.agentToken);
    tokenA = rotA!.agentToken;

    await DoctorService.updateDoctorAgentSettings(orgId, docBId, {
      whatsappPhone: "918178962366",
      agentEnabled: true,
    });
    const rotB = await DoctorService.rotateDoctorAgentToken(orgId, docBId);
    assert.ok(rotB?.agentToken);
    tokenB = rotB!.agentToken;
  });

  after(async () => {
    if (orgId) {
      await db.delete(organizations).where(eq(organizations.id, orgId));
    }
    if (globalThis.__hmsPostgresClient) {
      await globalThis.__hmsPostgresClient.end({ timeout: 2 });
    }
  });

  it("never exposes agentToken in DoctorService list/get endpoints and rejects invalid/missing/disabled tokens with 401 JSON", async () => {
    const listed = await DoctorService.listDoctors(orgId);
    assert.strictEqual(listed.length, 2);
    for (const doc of listed) {
      assert.strictEqual("agentToken" in doc, false);
      assert.strictEqual(doc.hasAgentToken, true);
    }

    const noAuth = await meRoute.GET(
      agentReq("http://localhost:3000/api/agent/me", null)
    );
    assert.strictEqual(noAuth.status, 401);
    assert.deepStrictEqual(await noAuth.json(), { ok: false, error: "invalid_token" });

    const badAuth = await meRoute.GET(
      agentReq("http://localhost:3000/api/agent/me", "nonsense-token")
    );
    assert.strictEqual(badAuth.status, 401);
    assert.deepStrictEqual(await badAuth.json(), { ok: false, error: "invalid_token" });

    // Disable Doctor A temporarily -> 401 invalid_token
    await DoctorService.updateDoctorAgentSettings(orgId, docAId, { agentEnabled: false });
    const disabledRes = await meRoute.GET(
      agentReq("http://localhost:3000/api/agent/me", tokenA)
    );
    assert.strictEqual(disabledRes.status, 401);
    assert.deepStrictEqual(await disabledRes.json(), { ok: false, error: "invalid_token" });

    // Re-enable Doctor A
    await DoctorService.updateDoctorAgentSettings(orgId, docAId, { agentEnabled: true });
  });

  it("GET /api/agent/me returns compact profile and rejects cross-doctor scope attempts with 403 out_of_scope", async () => {
    const meRes = await meRoute.GET(agentReq("http://localhost:3000/api/agent/me", tokenA));
    assert.strictEqual(meRes.status, 200);
    const meJson = await meRes.json();
    assert.strictEqual(meJson.doctorId, docAId);
    assert.strictEqual(meJson.fullName, "Dr. Sumon Agent");
    assert.strictEqual(meJson.branchName, "Agent Branch HQ");
    assert.strictEqual(meJson.branchCode, "AGHQ");
    assert.strictEqual(meJson.clinicName, "Agent API Clinic");
    assert.strictEqual(meJson.timezone, "Asia/Kolkata");

    // Passing doctorId belonging to Doctor B -> 403 out_of_scope
    const crossScope = await apptsRoute.GET(
      agentReq(
        `http://localhost:3000/api/agent/appointments?doctorId=${docBId}`,
        tokenA
      )
    );
    assert.strictEqual(crossScope.status, 403);
    assert.deepStrictEqual(await crossScope.json(), { ok: false, error: "out_of_scope" });
  });

  it("books appointments for new & returning whatsapp_agent patients, detects conflicts (409 slot_taken) & invalid slots (422)", async () => {
    // 1. Book Doctor A at 10:30 on targetFriday
    const bookRes = await apptsRoute.POST(
      agentReq("http://localhost:3000/api/agent/appointments", tokenA, "POST", {
        patientName: "Ramesh Kumar",
        patientPhone: "+919876543210",
        date: targetFriday,
        time: "10:30",
        notes: "Headache & blurred vision",
      })
    );
    assert.strictEqual(bookRes.status, 201);
    const bookJson = await bookRes.json();
    assert.strictEqual(bookJson.ok, true);
    assert.strictEqual(bookJson.date, targetFriday);
    assert.strictEqual(bookJson.time, "10:30");
    assert.ok(bookJson.appointmentId);

    // Patient created with source = 'whatsapp_agent'
    const [createdPatient] = await db
      .select()
      .from(patients)
      .where(and(eq(patients.organizationId, orgId), eq(patients.phoneE164, "+919876543210")));
    assert.ok(createdPatient);
    assert.strictEqual(createdPatient.source, "whatsapp_agent");

    // Verify appointment.confirmed outbox event queued
    const outboxRows = await db
      .select()
      .from(webhookOutbox)
      .where(and(eq(webhookOutbox.organizationId, orgId), eq(webhookOutbox.eventType, "appointment.confirmed")));
    assert.ok(
      outboxRows.some(
        (r) => (r.payloadJson as Record<string, unknown>).appointmentId === bookJson.appointmentId
      )
    );

    // 2. Duplicate booking for same slot -> 409 slot_taken
    const dupRes = await apptsRoute.POST(
      agentReq("http://localhost:3000/api/agent/appointments", tokenA, "POST", {
        patientName: "Suresh Nair",
        patientPhone: "+919876543299",
        date: targetFriday,
        time: "10:30",
      })
    );
    assert.strictEqual(dupRes.status, 409);
    const dupJson = await dupRes.json();
    assert.strictEqual(dupJson.ok, false);
    assert.strictEqual(dupJson.error, "slot_taken");

    // 3. Outside schedule (17:00) -> 422 invalid_slot
    const outsideRes = await apptsRoute.POST(
      agentReq("http://localhost:3000/api/agent/appointments", tokenA, "POST", {
        patientName: "Suresh Nair",
        patientPhone: "+919876543299",
        date: targetFriday,
        time: "17:00",
      })
    );
    assert.strictEqual(outsideRes.status, 422);
    const outsideJson = await outsideRes.json();
    assert.strictEqual(outsideJson.ok, false);
    assert.strictEqual(outsideJson.error, "invalid_slot");

    // 4. Book Doctor B at 10:30 on same Friday (isolated by doctor)
    const bookB = await apptsRoute.POST(
      agentReq("http://localhost:3000/api/agent/appointments", tokenB, "POST", {
        patientName: "Kiran Verma",
        patientPhone: "+919811112222",
        date: targetFriday,
        time: "10:30",
      })
    );
    assert.strictEqual(bookB.status, 201);
    const bookBJson = await bookB.json();
    docBApptId = bookBJson.appointmentId;
  });

  it("blocks ranges safely (409 on overlap, 201 on open), reflects slots annotations & holiday closures", async () => {
    // 1. Attempt to block 10:00-11:00 (overlaps 10:30 booked appointment) -> 409 with conflicts list
    const overlapBlock = await blocksRoute.POST(
      agentReq("http://localhost:3000/api/agent/blocks", tokenA, "POST", {
        date: targetFriday,
        startTime: "10:00",
        endTime: "11:00",
        reason: "Overlap check",
      })
    );
    assert.strictEqual(overlapBlock.status, 409);
    const overlapJson = await overlapBlock.json();
    assert.strictEqual(overlapJson.ok, false);
    assert.strictEqual(overlapJson.error, "slot_taken");
    assert.ok(Array.isArray(overlapJson.conflicts) && overlapJson.conflicts.length === 1);

    // 2. Open block 11:30-12:30 -> 201 ok
    const openBlock = await blocksRoute.POST(
      agentReq("http://localhost:3000/api/agent/blocks", tokenA, "POST", {
        date: targetFriday,
        startTime: "11:30",
        endTime: "12:30",
        reason: "Surgery",
      })
    );
    assert.strictEqual(openBlock.status, 201);
    const openBlockJson = await openBlock.json();
    assert.strictEqual(openBlockJson.ok, true);
    assert.ok(openBlockJson.blockId);

    // 3. Slots query reflects booked + blocked on targetFriday, and closed on holidaySaturday
    const slotsFri = await slotsRoute.GET(
      agentReq(`http://localhost:3000/api/agent/slots?date=${targetFriday}`, tokenA)
    );
    assert.strictEqual(slotsFri.status, 200);
    const friJson = await slotsFri.json();
    const slot0900 = friJson.slots.find((s: { time: string }) => s.time === "09:00");
    const slot1030 = friJson.slots.find((s: { time: string }) => s.time === "10:30");
    const slot1130 = friJson.slots.find((s: { time: string }) => s.time === "11:30");
    assert.deepStrictEqual(slot0900, { time: "09:00", available: true });
    assert.deepStrictEqual(slot1030, { time: "10:30", available: false, reason: "booked" });
    assert.deepStrictEqual(slot1130, { time: "11:30", available: false, reason: "blocked" });

    // Attempting to book blocked slot 11:30 -> 422 invalid_slot
    const blockedBook = await apptsRoute.POST(
      agentReq("http://localhost:3000/api/agent/appointments", tokenA, "POST", {
        patientName: "Ramesh Kumar",
        patientPhone: "+919876543210",
        date: targetFriday,
        time: "11:30",
      })
    );
    assert.strictEqual(blockedBook.status, 422);
    assert.strictEqual((await blockedBook.json()).error, "invalid_slot");

    const slotsHoliday = await slotsRoute.GET(
      agentReq(`http://localhost:3000/api/agent/slots?date=${holidaySaturday}`, tokenA)
    );
    assert.strictEqual(slotsHoliday.status, 200);
    const holidayJson = await slotsHoliday.json();
    assert.ok(
      holidayJson.slots.length > 0 &&
        holidayJson.slots.every(
          (s: { available: boolean; reason?: string }) => !s.available && s.reason === "closed"
        )
    );
  });

  it("lists scoped appointments, performs safe patient lookup, enforces 403/404 on DELETE, and invalidates rotated tokens", async () => {
    // 1. GET /api/agent/appointments shows Doctor A's 10:30 (Ramesh Kumar), not Doctor B's (Kiran Verma)
    const listRes = await apptsRoute.GET(
      agentReq(
        `http://localhost:3000/api/agent/appointments?from=${targetFriday}&to=${targetFriday}`,
        tokenA
      )
    );
    assert.strictEqual(listRes.status, 200);
    const listJson = await listRes.json();
    assert.strictEqual(listJson.count, 1);
    assert.strictEqual(listJson.appointments[0].patientName, "Ramesh Kumar");
    assert.strictEqual(listJson.appointments[0].patientPhone, "+919****3210");
    const docAApptId = listJson.appointments[0].id as string;

    // 2. GET /api/agent/patients?q=ramesh (identification only, no clinical notes)
    const patRes = await patientsRoute.GET(
      agentReq("http://localhost:3000/api/agent/patients?q=ramesh", tokenA)
    );
    assert.strictEqual(patRes.status, 200);
    const patJson = await patRes.json();
    assert.strictEqual(patJson.count, 1);
    assert.strictEqual(patJson.patients[0].fullName, "Ramesh Kumar");
    assert.strictEqual(patJson.patients[0].phone, "+919****3210");
    assert.strictEqual(patJson.patients[0].lastVisit, targetFriday);
    assert.strictEqual("diagnosis" in patJson.patients[0], false);
    assert.strictEqual("allergies" in patJson.patients[0], false);

    // 3. DELETE Doctor B's appointment with Doctor A's token -> 403 out_of_scope
    const forbiddenDel = await apptIdRoute.DELETE(
      agentReq(`http://localhost:3000/api/agent/appointments/${docBApptId}`, tokenA, "DELETE", {
        reason: "cross-doctor test",
      }),
      { params: Promise.resolve({ id: docBApptId }) }
    );
    assert.strictEqual(forbiddenDel.status, 403);
    assert.deepStrictEqual(await forbiddenDel.json(), { ok: false, error: "out_of_scope" });

    // 4. DELETE nonexistent UUID -> 404 not_found
    const notFoundDel = await apptIdRoute.DELETE(
      agentReq(
        `http://localhost:3000/api/agent/appointments/${crypto.randomUUID()}`,
        tokenA,
        "DELETE",
        { reason: "missing" }
      ),
      { params: Promise.resolve({ id: crypto.randomUUID() }) }
    );
    assert.strictEqual(notFoundDel.status, 404);
    assert.deepStrictEqual(await notFoundDel.json(), { ok: false, error: "not_found" });

    // 5. DELETE own appointment -> 200 ok + emits appointment.cancelled
    const ownDel = await apptIdRoute.DELETE(
      agentReq(`http://localhost:3000/api/agent/appointments/${docAApptId}`, tokenA, "DELETE", {
        reason: "patient called to cancel",
      }),
      { params: Promise.resolve({ id: docAApptId }) }
    );
    assert.strictEqual(ownDel.status, 200);
    assert.deepStrictEqual(await ownDel.json(), { ok: true, cancelled: docAApptId });

    // 6. Verify agent_audit_log recorded write actions
    const auditRows = await db
      .select()
      .from(agentAuditLog)
      .where(eq(agentAuditLog.doctorId, docAId));
    const actions = auditRows.map((a) => a.action);
    assert.ok(actions.includes("CREATE_APPOINTMENT"));
    assert.ok(actions.includes("CREATE_BLOCK"));
    assert.ok(actions.includes("CANCEL_APPOINTMENT"));

    // 7. Rotate Doctor A token -> old tokenA immediately gets 401, new token gets 200
    const rotated = await DoctorService.rotateDoctorAgentToken(orgId, docAId);
    assert.ok(rotated?.agentToken && rotated.agentToken !== tokenA);
    const oldTokenRes = await meRoute.GET(
      agentReq("http://localhost:3000/api/agent/me", tokenA)
    );
    assert.strictEqual(oldTokenRes.status, 401);
    const newTokenRes = await meRoute.GET(
      agentReq("http://localhost:3000/api/agent/me", rotated!.agentToken)
    );
    assert.strictEqual(newTokenRes.status, 200);
  });

  it("enforces 60 req/min sliding-window rate limit per doctor (429 rate_limited)", async () => {
    const rot = await DoctorService.rotateDoctorAgentToken(orgId, docBId);
    const freshToken = rot!.agentToken;

    // Insert 60 recent audit rows directly to verify threshold deterministically
    await db.insert(agentAuditLog).values(
      Array.from({ length: 60 }, (_, idx) => ({
        organizationId: orgId,
        doctorId: docBId,
        action: `BURST_CHECK_${idx}`,
      }))
    );

    const rateRes = await meRoute.GET(
      agentReq("http://localhost:3000/api/agent/me", freshToken)
    );
    assert.strictEqual(rateRes.status, 429);
    const rateJson = await rateRes.json();
    assert.strictEqual(rateJson.ok, false);
    assert.strictEqual(rateJson.error, "rate_limited");
  });
});
