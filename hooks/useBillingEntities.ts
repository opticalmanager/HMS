"use client";

import * as React from "react";
import type { InvoiceBillingEntity } from "@/components/billing/InvoiceBuilder";

const ACTIVE_ENTITY_STORAGE_KEY = "hms_active_billing_entity_code_v1";

export interface BillingEntities {
  entities: InvoiceBillingEntity[];
  /** The one new bills are written for, or null when the clinic has none set up. */
  active: InvoiceBillingEntity | null;
  loading: boolean;
  /** Picked by a person, so this computer keeps it for the next bill. */
  select: (code: string) => void;
}

/**
 * The clinic's billing entities. A bill starts with the preferred one, then the one last
 * picked on this computer, then the clinic's default. An open draft keeps its own.
 */
export function useBillingEntities({
  preferredCode = "",
  draftEntityId = null,
}: { preferredCode?: string; draftEntityId?: string | null } = {}): BillingEntities {
  const [entities, setEntities] = React.useState<InvoiceBillingEntity[]>([]);
  const [activeCode, setActiveCode] = React.useState("");
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const res = await fetch("/api/crm/settings/billing-entities");
        const data = await res.json().catch(() => ({}));
        if (!active || !res.ok || !data?.success || !Array.isArray(data.entities)) return;
        const list = data.entities as InvoiceBillingEntity[];
        setEntities(list);
        const savedCode = (
          window.localStorage.getItem(ACTIVE_ENTITY_STORAGE_KEY) || ""
        ).toUpperCase();
        const byCode = (code: string) => code && list.find((e) => e.code.toUpperCase() === code);
        const preferred =
          byCode(preferredCode) || byCode(savedCode) || list.find((e) => e.isDefault) || list[0];
        if (preferred) setActiveCode(preferred.code);
      } catch {
        // The bill form also works without a billing entity.
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [preferredCode]);

  // The draft keeps its own billing entity until a person picks another one
  const draftEntityCode = entities.find((e) => e.id === draftEntityId)?.code;
  React.useEffect(() => {
    if (!draftEntityCode) return;
    void Promise.resolve().then(() => setActiveCode(draftEntityCode));
  }, [draftEntityCode]);

  const select = React.useCallback((code: string) => {
    setActiveCode(code);
    window.localStorage.setItem(ACTIVE_ENTITY_STORAGE_KEY, code);
  }, []);

  const active =
    entities.find((e) => e.code === activeCode) ||
    entities.find((e) => e.isDefault) ||
    entities[0] ||
    null;

  return React.useMemo(
    () => ({ entities, active, loading, select }),
    [entities, active, loading, select]
  );
}
