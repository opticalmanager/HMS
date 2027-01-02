import type { StaffNotificationMetadata } from "@/db/schema/notifications";
import { testKey } from "@/lib/opd/test-orders";

export const THERAPY_ORDER_NOTIFICATION = "THERAPY_ORDER";

export type PlanSetting = "clinic" | "tele";

/** What the Plan & Management rows suggest, and where each is normally done. */
export const PLAN_SUGGESTIONS: ReadonlyArray<{ name: string; setting: PlanSetting }> = [
  { name: "Vision Therapy", setting: "clinic" },
  { name: "Amblyopia Therapy", setting: "clinic" },
  { name: "Orthoptic Exercises", setting: "clinic" },
  { name: "Vectogram", setting: "clinic" },
  { name: "Computerised Vision Therapy", setting: "clinic" },
  { name: "Dry Eye Therapy", setting: "clinic" },
  { name: "Low Vision Rehabilitation", setting: "clinic" },
  { name: "Lid Massage & Expression", setting: "clinic" },
  { name: "Occlusion Patching", setting: "tele" },
  { name: "Pencil Push-ups", setting: "tele" },
  { name: "Brock String", setting: "tele" },
  { name: "Hot Compress", setting: "tele" },
  { name: "Lid Hygiene", setting: "tele" },
  { name: "20-20-20 Rule", setting: "tele" },
  { name: "Outdoor Time", setting: "tele" },
  { name: "Protective Eyewear", setting: "tele" },
];

export const PLAN_FREQUENCY_SUGGESTIONS: Record<PlanSetting, readonly string[]> = {
  clinic: ["Daily", "Alternate days", "3 times a week", "2 times a week", "Once a week", "Once"],
  tele: ["Daily", "Alternate days", "3 times a week", "2 times a week", "Once a week", "Twice a day"],
};

export const PLAN_DURATION_SUGGESTIONS: Record<PlanSetting, readonly string[]> = {
  clinic: ["1 session", "5 sessions", "10 sessions", "12 sessions", "15 sessions", "20 sessions"],
  tele: ["1 session", "5 sessions", "10 sessions", "2 weeks", "4 weeks", "Until next visit"],
};

const TELE_CARE = new Set(
  PLAN_SUGGESTIONS.filter((item) => item.setting === "tele").map((item) => testKey(item.name))
);

/** Unknown names count as in-clinic so reception checks station availability. */
export const defaultPlanSetting = (name: string): PlanSetting =>
  TELE_CARE.has(testKey(name)) ? "tele" : "clinic";

export interface PlanRow {
  name?: string;
  setting?: string;
  eye?: string;
  frequency?: string;
  duration?: string;
  notes?: string;
}

export const planSettingOf = (row: PlanRow): PlanSetting =>
  row.setting === "tele" || row.setting === "home"
    ? "tele"
    : row.setting === "clinic"
      ? "clinic"
      : defaultPlanSetting(row.name ?? "");

export interface CareTherapy {
  itemType?: "therapy" | "test";
  setting?: PlanSetting;
  therapyName: string;
  frequency?: string;
  duration?: string;
  instructions?: string;
  /** Written by the OPD form and not edited since, so the form may still change it. */
  fromOpd?: boolean;
}

export interface PlannedItem extends CareTherapy {
  setting: PlanSetting;
  /** Sessions asked for, 0 when the doctor gave no number. */
  sessions: number;
}

const MAX_ITEMS = 50;
const text = (value: unknown, max: number) =>
  typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "";

/** "10 sessions" is 10. "4 weeks" is 0, because it does not say how many sessions. */
export function parseSessionCount(duration: string | undefined): number {
  const found = /(\d{1,3})\s*(?:x\s*)?(?:sessions?|sittings?|visits?)\b/i.exec(duration ?? "");
  return found ? Math.min(60, Number(found[1])) : 0;
}

/** The Plan & Management rows of a General OPD form that have a name, each once. */
export function plannedItems(workupData: unknown): PlannedItem[] {
  const rows = (workupData as { planItems?: unknown } | null)?.planItems;
  if (!Array.isArray(rows)) return [];
  const byKey = new Map<string, PlannedItem>();
  for (const row of rows as Array<PlanRow | null>) {
    const name = text(row?.name, 200);
    if (!row || !name || byKey.has(testKey(name))) continue;
    const duration = text(row.duration, 200);
    byKey.set(testKey(name), {
      itemType: "therapy",
      therapyName: name,
      frequency: text(row.frequency, 200),
      duration,
      instructions: [text(row.eye, 20), text(row.notes, 1000)].filter(Boolean).join(" · "),
      setting: planSettingOf(row),
      sessions: parseSessionCount(duration),
    });
  }
  return [...byKey.values()].slice(0, MAX_ITEMS);
}

const isSame = (a: CareTherapy, b: CareTherapy) =>
  a.therapyName === b.therapyName &&
  (a.setting ?? "clinic") === (b.setting ?? "clinic") &&
  (a.frequency ?? "") === (b.frequency ?? "") &&
  (a.duration ?? "") === (b.duration ?? "") &&
  (a.instructions ?? "") === (b.instructions ?? "");

const toCare = ({ setting, therapyName, frequency, duration, instructions }: CareTherapy): CareTherapy => ({
  itemType: "therapy",
  ...(setting ? { setting } : {}),
  therapyName,
  frequency,
  duration,
  instructions,
  fromOpd: true,
});

/**
 * Brings the therapies of an unsigned prescription in line with the OPD form. Only lines that
 * came from the form and were not edited on the prescription are changed or taken off.
 */
export function applyPlanToCare<T extends CareTherapy>(
  items: T[],
  wanted: CareTherapy[]
): { items: Array<T | CareTherapy>; changed: boolean } {
  const byKey = new Map(wanted.map((item) => [testKey(item.therapyName), item]));
  const present = new Set<string>();
  let changed = false;
  const next: Array<T | CareTherapy> = [];
  for (const item of items) {
    if (item.itemType === "test") {
      next.push(item);
      continue;
    }
    const key = testKey(item.therapyName);
    const planned = byKey.get(key);
    if (planned) present.add(key);
    if (!item.fromOpd || (planned && isSame(item, planned))) {
      next.push(item);
      continue;
    }
    changed = true;
    if (planned) next.push({ ...item, ...toCare(planned) });
  }
  for (const [key, item] of byKey) {
    if (present.has(key)) continue;
    changed = true;
    next.push(toCare(item));
  }
  return { items: next, changed };
}

/** One therapy inside a therapy plan. */
export interface PlanTherapy extends CareTherapy {
  /** The doctor took it off the form again. */
  withdrawnAt?: string;
}

export interface KnownPlan {
  id: string;
  therapies: PlanTherapy[];
  /** Reception has billed or booked it, or changed its state. */
  isStarted: boolean;
}

export interface PlanChanges<P extends KnownPlan> {
  create: PlannedItem[];
  /** Plans with their new therapies. */
  update: Array<{ plan: P; therapies: PlanTherapy[] }>;
  added: string[];
  /** With `isStarted`, because only then does reception have something to undo. */
  removed: Array<{ name: string; isStarted: boolean }>;
  /** New details of a plan that reception already works on. */
  changed: string[];
}

export function planTherapyChanges<P extends KnownPlan>(
  known: P[],
  wanted: PlannedItem[],
  now: Date
): PlanChanges<P> {
  const byKey = new Map(wanted.map((item) => [testKey(item.therapyName), item]));
  const knownKeys = new Set(
    known.flatMap((plan) => plan.therapies.map((therapy) => testKey(therapy.therapyName)))
  );
  const create = wanted.filter((item) => !knownKeys.has(testKey(item.therapyName)));
  const result: PlanChanges<P> = {
    create,
    update: [],
    added: create.map(describePlanned),
    removed: [],
    changed: [],
  };
  for (const plan of known) {
    let isTouched = false;
    const therapies = plan.therapies.map((therapy): PlanTherapy => {
      // A plan that EVA or a prescription made does not follow the rows of the form.
      if (!therapy.fromOpd) return therapy;
      const planned = byKey.get(testKey(therapy.therapyName));
      if (!planned) {
        if (therapy.withdrawnAt) return therapy;
        isTouched = true;
        result.removed.push({ name: therapy.therapyName, isStarted: plan.isStarted });
        return { ...therapy, withdrawnAt: now.toISOString() };
      }
      if (!therapy.withdrawnAt && isSame(therapy, planned)) return therapy;
      isTouched = true;
      if (therapy.withdrawnAt) result.added.push(describePlanned(planned));
      else if (plan.isStarted) result.changed.push(describePlanned(planned));
      return toCare(planned);
    });
    if (isTouched) result.update.push({ plan, therapies });
  }
  return result;
}

const details = (item: CareTherapy) => [item.frequency, item.duration].filter(Boolean).join(", ");

export function describePlanned(item: CareTherapy): string {
  const mode = item.setting === "tele" ? "Tele" : "";
  const more = [mode, details(item)].filter(Boolean).join(", ");
  return more ? `${item.therapyName} (${more})` : item.therapyName;
}

export function describeTherapyChanges(
  changes: Pick<PlanChanges<KnownPlan>, "added" | "removed" | "changed">,
  isFirst: boolean
): string {
  const { added, removed, changed } = changes;
  const started = removed.filter((item) => item.isStarted).map((item) => item.name);
  const plain = removed.filter((item) => !item.isStarted).map((item) => item.name);
  return [
    added.length > 0 ? `${isFirst ? "Therapy prescribed" : "Therapy added"}: ${added.join(", ")}.` : "",
    changed.length > 0 ? `Changed by the doctor: ${changed.join(", ")}.` : "",
    plain.length > 0 ? `No longer needed: ${plain.join(", ")}.` : "",
    started.length > 0
      ? `No longer needed, but already billed or booked: ${started.join(", ")}.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** A prescribed therapy as reception sees it. `id` is the id of its therapy plan. */
export interface TherapyOrderView {
  id: string;
  name: string;
  details: string;
  /** Whether the therapy is booked at the clinic or as a teleconsultation. */
  setting?: PlanSetting;
  /** Sessions the doctor asked for, 0 when no number was given. */
  sessions: number;
  /** Sessions in the calendar that were not cancelled. */
  booked: number;
  isBilled: boolean;
  isWithdrawn: boolean;
  /** Whether it is waiting or running, so that it may be chosen without asking. */
  isOpen: boolean;
}

export const canBookTherapy = (order: TherapyOrderView) =>
  !order.isWithdrawn && order.booked < Math.max(1, order.sessions);

export const canBillTherapy = (order: TherapyOrderView) => !order.isWithdrawn && !order.isBilled;

/** Nothing is left to do for reception. */
export const isTherapyOrderDone = (order: TherapyOrderView) =>
  order.isWithdrawn ? !order.isBilled && order.booked === 0 : order.isBilled && order.booked > 0;

export const isTherapyOrderNotification = (
  metadata: Pick<StaffNotificationMetadata, "kind"> | null | undefined
) => metadata?.kind === THERAPY_ORDER_NOTIFICATION;

/** The therapy plans that the lines of a bill stand for, with what each line costs. */
export function collectBilledPlans(items: unknown): Map<string, number> {
  const plans = new Map<string, number>();
  if (!Array.isArray(items)) return plans;
  for (const item of items as Array<Record<string, unknown> | null>) {
    if (typeof item?.carePlanId !== "string" || !item.carePlanId) continue;
    const total = Number(item.total ?? item.amount ?? 0);
    plans.set(
      item.carePlanId,
      (plans.get(item.carePlanId) ?? 0) + (Number.isFinite(total) ? total : 0)
    );
  }
  return plans;
}
