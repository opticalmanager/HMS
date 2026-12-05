import test from "node:test";
import assert from "node:assert/strict";
import {
  formatSlot12h,
  getLocalDateStr,
  mapDbAppointmentToUi,
  mergeAppointments,
  parseSlotMinutes,
  slotMatches30MinBucket,
  slotMatchesHourBucket,
} from "@/utils/appointment-time";

test("appointment time & DB mapping helpers", async (t) => {
  await t.test("parses both 24h and 12h slot formats", () => {
    assert.equal(parseSlotMinutes("09:30"), 9 * 60 + 30);
    assert.equal(parseSlotMinutes("14:15"), 14 * 60 + 15);
    assert.equal(parseSlotMinutes("04:30 PM"), 16 * 60 + 30);
    assert.equal(parseSlotMinutes("12:00 PM"), 12 * 60);
    assert.equal(parseSlotMinutes("12:00 AM"), 0);
    assert.equal(parseSlotMinutes("invalid"), null);
  });

  await t.test("formats 24h time slots into readable 12h AM/PM display", () => {
    assert.equal(formatSlot12h("09:30"), "09:30 AM");
    assert.equal(formatSlot12h("14:15"), "02:15 PM");
    assert.equal(formatSlot12h("00:05"), "12:05 AM");
    assert.equal(formatSlot12h("12:00"), "12:00 PM");
  });

  await t.test("buckets 15m/24h slots accurately into Day and Week views", () => {
    assert.equal(slotMatches30MinBucket("09:15", "09:00 AM"), true);
    assert.equal(slotMatches30MinBucket("14:15", "02:00 PM"), true);
    assert.equal(slotMatches30MinBucket("14:45", "02:30 PM"), true);
    assert.equal(slotMatches30MinBucket("14:45", "02:00 PM"), false);

    assert.equal(slotMatchesHourBucket("14:15", "02:00 PM"), true);
    assert.equal(slotMatchesHourBucket("14:45", "02:00 PM"), true);
    assert.equal(slotMatchesHourBucket("15:00", "02:00 PM"), false);
  });

  await t.test("formats local YYYY-MM-DD cleanly", () => {
    const sample = new Date(2026, 11, 5, 0, 15, 0);
    assert.equal(getLocalDateStr(sample), "2026-12-05");
  });

  await t.test("maps DB appointment row and merges cleanly over local fallback", () => {
    const mapped = mapDbAppointmentToUi({
      id: "apt-1",
      organizationId: "org-1",
      patientId: "pat-1",
      patientName: "Asha Verma",
      doctorId: "doc-1",
      doctorName: "Dr. Rajeev Prasad",
      department: "Optometry",
      tokenNumber: 1,
      appointmentDate: "2026-12-05",
      timeSlot: "14:15",
      status: "arrived",
      priority: "urgent",
      source: "WEB",
      bookingChannel: "WALK_IN",
      consultationFee: "600.00",
    });

    assert.equal(mapped.status, "arrived");
    assert.equal(mapped.source, "walk_in");
    assert.equal(mapped.consultationFee, 600);

    const localCopy = { ...mapped, status: "scheduled" as const };
    const extraLocal = { ...mapped, id: "apt-2", tokenNumber: 2 };
    const merged = mergeAppointments([mapped], [localCopy, extraLocal]);

    assert.equal(merged.length, 2);
    assert.equal(merged[0].id, "apt-1");
    assert.equal(merged[0].status, "arrived");
    assert.equal(merged[1].id, "apt-2");
  });
});
