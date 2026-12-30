"use client";

import * as React from "react";
import {
  StaffMentionInput,
  type StaffMentionOption,
} from "@/components/notifications/StaffMentionInput";

export interface StaffNote {
  text: string;
  staff: StaffMentionOption[];
}

export const EMPTY_STAFF_NOTE: StaffNote = { text: "", staff: [] };

/** A note to colleagues about the prescription. It is sent to them and not printed. */
export function PrescriptionStaffNote({
  note,
  onChange,
  onNotify,
}: {
  note: StaffNote;
  onChange: (note: StaffNote) => void;
  onNotify: (staff: StaffMentionOption[]) => Promise<void>;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs space-y-1.5 text-xs">
      <h3 className="font-semibold text-slate-700">
        Note to Staff{" "}
        <span className="font-normal text-slate-500">
          (type @ to tag someone, not printed on the prescription)
        </span>
      </h3>
      <StaffMentionInput
        value={note.text}
        onChange={(text, staff) => onChange({ text, staff })}
        placeholder="e.g. @Pharmacy please explain the drops to the patient"
        onQuickNotify={onNotify}
        quickNotifyLabel="Notify Staff"
      />
    </div>
  );
}
