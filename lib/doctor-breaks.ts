/** Time a doctor cannot be booked, as shown on the calendar. */
export interface DoctorBreak {
  id: string;
  doctorId: string;
  doctorName: string;
  branchId: string | null;
  /** Clinic time, as "YYYY-MM-DDTHH:mm". The end is not part of the break. */
  startsAt: string;
  endsAt: string;
  reason: string;
}

export const BREAK_REASONS = [
  "Lunch break",
  "Surgery or procedure",
  "Meeting",
  "Emergency duty",
  "Leave",
  "Other",
] as const;

/** "13:00" from minutes after midnight. */
const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** The break that covers any part of a slot. */
export function findBreak(
  breaks: DoctorBreak[],
  doctorId: string,
  date: string,
  slotMinutes: number,
  slotLength: number
): DoctorBreak | undefined {
  const start = `${date}T${clock(slotMinutes)}`;
  const end = `${date}T${clock(slotMinutes + slotLength)}`;
  return breaks.find((b) => b.doctorId === doctorId && b.startsAt < end && b.endsAt > start);
}

/** "09 Jan, 13:00 to 14:00", "09 Jan, full day" or "09 Jan to 12 Jan, full days". */
export function describeBreak({ startsAt, endsAt }: Pick<DoctorBreak, "startsAt" | "endsAt">): string {
  const day = (value: string) =>
    new Date(`${value.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      timeZone: "UTC",
    });
  const fromMidnight = startsAt.endsWith("T00:00");
  const toMidnight = endsAt.endsWith("T00:00");
  if (fromMidnight && toMidnight) {
    const last = new Date(`${endsAt}:00Z`);
    last.setUTCDate(last.getUTCDate() - 1);
    const lastDay = last.toISOString();
    return lastDay.slice(0, 10) === startsAt.slice(0, 10)
      ? `${day(startsAt)}, full day`
      : `${day(startsAt)} to ${day(lastDay)}, full days`;
  }
  const from = `${day(startsAt)}, ${startsAt.slice(11)}`;
  return startsAt.slice(0, 10) === endsAt.slice(0, 10)
    ? `${from} to ${endsAt.slice(11)}`
    : `${from} to ${day(endsAt)}, ${endsAt.slice(11)}`;
}
