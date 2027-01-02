import { toast } from "sonner";
import type { TestOrderOutcome } from "@/lib/opd/test-orders";

/** Tells the doctor what became of the ordered tests. `answer` is the reply to Save or Finalize. */
export function announceTestOrders(answer: unknown): void {
  const outcome = (answer as { testOrders?: TestOrderOutcome | null } | null)?.testOrders;
  if (!outcome?.message) return;
  if (outcome.level === "warning") toast.warning(outcome.message, { duration: 12_000 });
  else toast.success(outcome.message);
}
