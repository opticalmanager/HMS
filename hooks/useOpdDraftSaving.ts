"use client";

import * as React from "react";
import { toast } from "sonner";
import type { MergeConflict } from "@/lib/drafts/three-way-merge";
import { opdFormSync, rxDraftSync, sendUnsentForms, watchPage } from "@/lib/drafts/opd-drafts";
import { describeFieldPath, summarizeWorkupValues } from "@/lib/eva/workup-patch";
import { OPD_WORKUP_META } from "@/lib/validations/opd-workup";
import { readCachedWorkupSession, splitFormKey } from "@/utils/opd-workup-cache";

const MAX_LISTED = 4;

/** "Diagnosis summary: Dry eye", for a message to the person who typed it. */
function list(conflicts: MergeConflict[], side: "mine" | "theirs"): string {
  const shown = conflicts.slice(0, MAX_LISTED).map(({ path, [side]: value }) => {
    const text =
      value && typeof value === "object" && !Array.isArray(value)
        ? JSON.stringify(summarizeWorkupValues(value))
        : Array.isArray(value)
          ? value.map((item) => (typeof item === "object" ? JSON.stringify(item) : String(item))).join(", ")
          : String(value || "empty");
    return `${describeFieldPath(path)}: ${text.slice(0, 120)}`;
  });
  const more = conflicts.length - shown.length;
  return shown.join("; ") + (more > 0 ? ` and ${more} more` : "");
}

/**
 * Keeps OPD drafts moving to the server for as long as the page is open, and tells the person
 * when two computers changed the same field.
 */
export function useOpdDraftSaving(organizationId: string | null | undefined): void {
  React.useEffect(() => watchPage(), []);

  React.useEffect(() => {
    if (organizationId) void sendUnsentForms(organizationId);
  }, [organizationId]);

  React.useEffect(() => {
    const tell = (name: string, conflicts: MergeConflict[], lost: MergeConflict[]) => {
      if (conflicts.length > 0) {
        toast.warning(
          `${name}: the same field was changed on another computer. Your entry was kept. Theirs was ${list(conflicts, "theirs")}.`,
          { duration: 20_000 }
        );
      }
      if (lost.length > 0) {
        toast.error(
          `${name} was finalized on another computer, so these entries were not saved: ${list(lost, "mine")}.`,
          { duration: Infinity }
        );
      }
    };
    const stopForms = opdFormSync.subscribe(({ key, conflicts, lost }) => {
      if (conflicts.length === 0 && lost.length === 0) return;
      const { scopeKey, reason } = splitFormKey(key);
      const patient = readCachedWorkupSession(scopeKey)?.patientName;
      tell([patient, OPD_WORKUP_META[reason].shortLabel].filter(Boolean).join(", "), conflicts, lost);
    });
    const stopRx = rxDraftSync.subscribe(({ conflicts, lost }) => tell("Prescription", conflicts, lost));
    return () => {
      stopForms();
      stopRx();
    };
  }, []);
}
