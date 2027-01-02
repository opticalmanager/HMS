import { toast } from "sonner";
import type { TestOrderOutcome } from "@/lib/opd/test-orders";

type Outcome = TestOrderOutcome | null | undefined;

/**
 * Tells the doctor what became of the ordered tests and therapies. `answer` is the reply to
 * Save or Finalize.
 */
export function announceTestOrders(answer: unknown): void {
  const reply = answer as { testOrders?: Outcome; therapyOrders?: Outcome } | null;
  const outcomes = [reply?.testOrders, reply?.therapyOrders].filter((o) => o?.message);
  if (outcomes.length === 0) return;
  const message = [...new Set(outcomes.map((o) => o?.message))].join(" ");
  if (outcomes.some((o) => o?.level === "warning")) toast.warning(message, { duration: 12_000 });
  else toast.success(message);
}
