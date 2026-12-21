/**
 * Pure helpers for multi-slot range selection in the appointment booking modal.
 *
 * Backend slot evaluation returns `slotEnd = slotStart + (durationMinutes + bufferAfterMinutes)`,
 * so every rendered slot already carries one trailing buffer. A contiguous range of N grid slots
 * therefore spans `N * step + buffer`; the bookable duration must exclude that single trailing
 * buffer so it matches the appointment type's duration (and never trips the duration-override
 * permission check for a normal booking).
 */

export interface SlotRangeSlotLike {
  slotStart: string;
  slotEnd: string;
  timeSlot: string;
  localDisplay: string;
}

export interface SlotOrderEntry {
  slotStart: string;
  status?: string;
}

/**
 * Computes the bookable duration (in minutes) for a contiguous slot range,
 * excluding the single trailing buffer already baked into the last slot's `slotEnd`.
 * Returns `null` for an empty range or unparseable timestamps, and clamps to at least 1 minute.
 */
export function computeRangeDurationMinutes(
  range: ReadonlyArray<Pick<SlotRangeSlotLike, "slotStart" | "slotEnd">>,
  bufferAfterMinutes: number
): number | null {
  if (!range || range.length === 0) return null;

  const first = range[0];
  const last = range[range.length - 1];
  const startMs = new Date(first.slotStart).getTime();
  const endMs = new Date(last.slotEnd).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;

  const spanMinutes = Math.round((endMs - startMs) / 60_000);
  if (spanMinutes <= 0) return null;

  const buffer =
    Number.isFinite(bufferAfterMinutes) && bufferAfterMinutes > 0 ? bufferAfterMinutes : 0;

  return Math.max(1, spanMinutes - buffer);
}

/**
 * Computes the next selected slot range when a slot is clicked.
 *
 * - `allowRange === false` → always a single-slot selection.
 * - Clicking a slot adjacent (in full rendered matrix order) to the range end/start extends it.
 * - Re-clicking the range's first or last slot shrinks the range by one slot.
 * - Any non-adjacent or middle click resets the range to the clicked slot.
 *
 * Adjacency is computed against the full rendered matrix (including disabled slots) so a
 * BOOKED / BLOCKED / PAST slot between two AVAILABLE slots always breaks the range.
 */
export function nextSlotRange<T extends { slotStart: string }>(
  current: ReadonlyArray<T>,
  clicked: T,
  orderedSlots: ReadonlyArray<SlotOrderEntry>,
  options: { allowRange: boolean }
): T[] {
  if (!options.allowRange || current.length === 0) {
    return [clicked];
  }

  const orderIndex = new Map<string, number>();
  orderedSlots.forEach((slot, index) => {
    if (!orderIndex.has(slot.slotStart)) {
      orderIndex.set(slot.slotStart, index);
    }
  });

  const clickedIdx = orderIndex.get(clicked.slotStart);
  const firstIdx = orderIndex.get(current[0].slotStart);
  const lastIdx = orderIndex.get(current[current.length - 1].slotStart);

  if (clickedIdx === undefined || firstIdx === undefined || lastIdx === undefined) {
    return [clicked];
  }

  // Re-clicking a boundary slot shrinks the range (only meaningful for multi-slot ranges)
  if (current.length > 1 && clickedIdx === lastIdx) {
    return current.slice(0, -1);
  }
  if (current.length > 1 && clickedIdx === firstIdx) {
    return current.slice(1);
  }
  if (current.length === 1 && clickedIdx === firstIdx) {
    return [clicked];
  }

  if (Math.abs(clickedIdx - lastIdx) === 1) {
    return [...current, clicked];
  }
  if (Math.abs(clickedIdx - firstIdx) === 1) {
    return [clicked, ...current];
  }

  return [clicked];
}
