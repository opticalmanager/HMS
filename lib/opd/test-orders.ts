import type { StaffNotificationMetadata } from "@/db/schema/notifications";
import type { TestOrderStatus } from "@/db/schema/test-orders";

export const TEST_ORDER_NOTIFICATION = "TEST_ORDER";

const MAX_TESTS = 50;
const MAX_NAME = 200;

const tidy = (name: string) => name.trim().replace(/\s+/g, " ").slice(0, MAX_NAME);

/** Two spellings of one test that differ only in case or spacing have the same key. */
export const testKey = (name: string) => tidy(name).toLowerCase();

/** The tests a General OPD form asks for: ticked, with a name, each once. */
export function orderedTests(workupData: unknown): string[] {
  const rows = (workupData as { investigations?: unknown } | null)?.investigations;
  if (!Array.isArray(rows)) return [];
  const byKey = new Map<string, string>();
  for (const row of rows as Array<{ checked?: unknown; name?: unknown } | null>) {
    if (row?.checked !== true || typeof row.name !== "string") continue;
    const name = tidy(row.name);
    if (name && !byKey.has(testKey(name))) byKey.set(testKey(name), name);
  }
  return [...byKey.values()].slice(0, MAX_TESTS);
}

export interface KnownTestOrder {
  id: string;
  testName: string;
  testKey: string;
  status: TestOrderStatus;
  cancelledAt: Date | null;
}

export interface TestOrderChanges<T extends KnownTestOrder> {
  /** Never ordered in this visit. */
  create: string[];
  /** Taken back earlier and now asked for again. */
  restore: T[];
  /** No longer ticked. Includes billed tests, which reception has to sort out. */
  remove: T[];
}

export function planTestOrderChanges<T extends KnownTestOrder>(
  known: T[],
  wanted: string[]
): TestOrderChanges<T> {
  const wantedKeys = new Set(wanted.map(testKey));
  const knownKeys = new Set(known.map((order) => order.testKey));
  return {
    create: wanted.filter((name) => !knownKeys.has(testKey(name))),
    restore: known.filter((order) => order.cancelledAt && wantedKeys.has(order.testKey)),
    remove: known.filter((order) => !order.cancelledAt && !wantedKeys.has(order.testKey)),
  };
}

interface CareItem {
  itemType?: "therapy" | "test";
  therapyName: string;
  frequency?: string;
  duration?: string;
  instructions?: string;
}

/**
 * Brings the tests of an unsigned prescription in line with the OPD form. A test that someone
 * gave an eye, timing or note there is not removed, because that would lose their entry.
 */
export function applyTestsToCare<T extends CareItem>(
  items: T[],
  add: T[],
  removeNames: string[]
): { items: T[]; kept: string[]; changed: boolean } {
  const gone = new Set(removeNames.map(testKey));
  const kept: string[] = [];
  const left = items.filter((item) => {
    if (item.itemType !== "test" || !gone.has(testKey(item.therapyName))) return true;
    const edited = [item.frequency, item.duration, item.instructions].some((v) => v?.trim());
    if (edited) kept.push(item.therapyName);
    return edited;
  });
  const have = new Set(
    left.filter((item) => item.itemType === "test").map((item) => testKey(item.therapyName))
  );
  const fresh = add.filter((item) => !have.has(testKey(item.therapyName)));
  return {
    items: [...left, ...fresh],
    kept,
    changed: fresh.length > 0 || left.length !== items.length,
  };
}

/** The test orders that the lines of a bill stand for. */
export function collectTestOrderIds(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  const ids = items
    .map((item: { testOrderId?: unknown } | null) => item?.testOrderId)
    .filter((id): id is string => typeof id === "string" && id !== "");
  return [...new Set(ids)];
}

export interface AlertCandidate {
  userId: string;
  role: string;
  loginEnabled: boolean;
  canSeeNotifications: boolean;
  allBranches: boolean;
  branchIds: string[];
}

/**
 * Who hears about ordered tests, best choice first. The next group is asked only when the one
 * before it has nobody for the branch. The head of the test department belongs at the front of
 * this list, together with reception, once that role exists.
 */
const ALERT_ROLES: ReadonlyArray<readonly string[]> = [["receptionist"], ["branch_incharge"], ["owner"]];

export interface AlertRecipients {
  userIds: string[];
  /** The role that was found, or null when nobody can be told. */
  role: string | null;
}

export function pickTestOrderRecipients(
  staff: AlertCandidate[],
  branchId: string | null
): AlertRecipients {
  const reachable = staff.filter(
    (person) =>
      person.loginEnabled &&
      person.canSeeNotifications &&
      (person.allBranches || (branchId !== null && person.branchIds.includes(branchId)))
  );
  for (const roles of ALERT_ROLES) {
    const found = reachable.filter((person) => roles.includes(person.role));
    if (found.length > 0) {
      return { userIds: [...new Set(found.map((person) => person.userId))], role: found[0].role };
    }
  }
  return { userIds: [], role: null };
}

export function describeTestChanges(added: string[], removed: string[], isFirst: boolean): string {
  return [
    added.length > 0 ? `${isFirst ? "Tests ordered" : "Tests added"}: ${added.join(", ")}.` : "",
    removed.length > 0 ? `No longer needed: ${removed.join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

export const isTestOrderNotification = (
  metadata: Pick<StaffNotificationMetadata, "kind"> | null | undefined
) => metadata?.kind === TEST_ORDER_NOTIFICATION;

/** What a notification shows about each of its tests. */
export interface TestOrderView {
  id: string;
  name: string;
  status: TestOrderStatus;
  /** The doctor took it back after it was billed. */
  isWithdrawn: boolean;
}

/** What became of the tests when the doctor saved, in words for the doctor. */
export interface TestOrderOutcome {
  level: "success" | "warning";
  message: string;
}
