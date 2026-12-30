"use client";

import * as React from "react";
import type { BillPrefill } from "@/components/billing/InvoiceBuilder";
import type { EvaActionResult } from "@/components/copilot/EvaAssistantProvider";
import type { EvaPageAction } from "@/modules/ai/copilot/tool-registry";

export type SpokenBill = NonNullable<
  Extract<EvaPageAction, { type: "BILLING_CONTROL" }>["prefillInvoice"]
>;

/** Puts dictated items into the bill form for a person to check. It never issues the bill. */
export function useBillPrefill() {
  const [prefill, setPrefill] = React.useState<BillPrefill | null>(null);

  const fill = React.useCallback(
    (
      bill: SpokenBill,
      target: { patientId?: string; startNew: boolean }
    ): Promise<EvaActionResult> => {
      const items = bill.items ?? [];
      return new Promise((resolve) => {
        const timer = window.setTimeout(() => {
          setPrefill(null);
          resolve({
            ok: false,
            error: "The bill items could not be filled. Please add them by hand.",
          });
        }, 15000);
        setPrefill({
          nonce: crypto.randomUUID(),
          ...target,
          items,
          addToExisting: bill.addToExisting,
          discountPercent: bill.discountPercent,
          paymentMode: bill.paymentMode,
          onApplied: (warnings) => {
            window.clearTimeout(timer);
            setPrefill(null);
            resolve({
              ok: true,
              label: `Filled ${items.length} bill item${items.length === 1 ? "" : "s"} for review`,
              ...(warnings.length > 0 ? { error: warnings.join(" ") } : {}),
            });
          },
        });
      });
    },
    []
  );

  return { prefill, fill };
}
