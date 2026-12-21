import test from "node:test";
import assert from "node:assert/strict";
import {
  computeRangeDurationMinutes,
  nextSlotRange,
  type SlotRangeSlotLike,
} from "@/utils/appointment-slot-range";

function makeSlot(startIso: string, endIso: string, timeSlot: string): SlotRangeSlotLike {
  return {
    slotStart: startIso,
    slotEnd: endIso,
    timeSlot,
    localDisplay: timeSlot,
  };
}

// 15-minute grid slots on 2026-12-05 (UTC timestamps for deterministic math)
const S1000 = makeSlot("2026-12-05T10:00:00.000Z", "2026-12-05T10:35:00.000Z", "10:00");
const S1015 = makeSlot("2026-12-05T10:15:00.000Z", "2026-12-05T10:50:00.000Z", "10:15");
const S1030 = makeSlot("2026-12-05T10:30:00.000Z", "2026-12-05T11:05:00.000Z", "10:30");
const S1045 = makeSlot("2026-12-05T10:45:00.000Z", "2026-12-05T11:20:00.000Z", "10:45");

const ORDERED = [
  { slotStart: S1000.slotStart, status: "AVAILABLE" },
  { slotStart: S1015.slotStart, status: "AVAILABLE" },
  { slotStart: S1030.slotStart, status: "AVAILABLE" },
  { slotStart: S1045.slotStart, status: "AVAILABLE" },
];

test("appointment slot range helpers", async (t) => {
  await t.test("computeRangeDurationMinutes excludes the single trailing buffer", () => {
    // Single 30m slot with 5m buffer: slotEnd = start + 35m → duration 30m
    assert.equal(computeRangeDurationMinutes([S1000], 5), 30);
    // Two adjacent 15m-grid slots with 5m buffer: span 50m → duration 45m
    assert.equal(computeRangeDurationMinutes([S1000, S1015], 5), 45);
    // Three adjacent slots with 5m buffer: span 65m → duration 60m
    assert.equal(computeRangeDurationMinutes([S1000, S1015, S1030], 5), 60);
  });

  await t.test("computeRangeDurationMinutes with zero buffer equals raw span", () => {
    assert.equal(computeRangeDurationMinutes([S1000], 0), 35);
    assert.equal(computeRangeDurationMinutes([S1000, S1015], 0), 50);
  });

  await t.test("computeRangeDurationMinutes clamps to at least 1 minute and handles empty input", () => {
    assert.equal(computeRangeDurationMinutes([], 5), null);
    const tiny = makeSlot("2026-12-05T10:00:00.000Z", "2026-12-05T10:05:00.000Z", "10:00");
    assert.equal(computeRangeDurationMinutes([tiny], 5), 1);
    assert.equal(computeRangeDurationMinutes([tiny], 10), 1);
  });

  await t.test("nextSlotRange returns a single slot when range selection is not allowed", () => {
    const next = nextSlotRange([S1000], S1015, ORDERED, { allowRange: false });
    assert.deepEqual(
      next.map((s) => s.timeSlot),
      ["10:15"]
    );
  });

  await t.test("nextSlotRange starts a range from empty selection", () => {
    const next = nextSlotRange([], S1015, ORDERED, { allowRange: true });
    assert.deepEqual(
      next.map((s) => s.timeSlot),
      ["10:15"]
    );
  });

  await t.test("nextSlotRange appends an adjacent later slot", () => {
    const next = nextSlotRange([S1000], S1015, ORDERED, { allowRange: true });
    assert.deepEqual(
      next.map((s) => s.timeSlot),
      ["10:00", "10:15"]
    );
  });

  await t.test("nextSlotRange prepends an adjacent earlier slot", () => {
    const next = nextSlotRange([S1015], S1000, ORDERED, { allowRange: true });
    assert.deepEqual(
      next.map((s) => s.timeSlot),
      ["10:00", "10:15"]
    );
  });

  await t.test("nextSlotRange shrinks the range when a boundary slot is re-clicked", () => {
    const shrunkEnd = nextSlotRange([S1000, S1015, S1030], S1030, ORDERED, { allowRange: true });
    assert.deepEqual(
      shrunkEnd.map((s) => s.timeSlot),
      ["10:00", "10:15"]
    );

    const shrunkStart = nextSlotRange([S1000, S1015, S1030], S1000, ORDERED, { allowRange: true });
    assert.deepEqual(
      shrunkStart.map((s) => s.timeSlot),
      ["10:15", "10:30"]
    );
  });

  await t.test("nextSlotRange resets on a non-adjacent click", () => {
    const next = nextSlotRange([S1000], S1030, ORDERED, { allowRange: true });
    assert.deepEqual(
      next.map((s) => s.timeSlot),
      ["10:30"]
    );
  });

  await t.test("nextSlotRange resets on a middle click inside the range", () => {
    const next = nextSlotRange([S1000, S1015, S1030], S1015, ORDERED, { allowRange: true });
    assert.deepEqual(
      next.map((s) => s.timeSlot),
      ["10:15"]
    );
  });

  await t.test("nextSlotRange breaks adjacency when a BOOKED slot sits between AVAILABLE slots", () => {
    const withBookedMiddle = [
      { slotStart: S1000.slotStart, status: "AVAILABLE" },
      { slotStart: S1015.slotStart, status: "BOOKED" },
      { slotStart: S1030.slotStart, status: "AVAILABLE" },
    ];
    const next = nextSlotRange([S1000], S1030, withBookedMiddle, { allowRange: true });
    assert.deepEqual(
      next.map((s) => s.timeSlot),
      ["10:30"]
    );
  });
});
