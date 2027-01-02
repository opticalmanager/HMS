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
    <div className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 shadow-xs space-y-1.5 text-xs">
      <h3 className="text-[11px] font-semibold text-slate-700">
        Note to Staff{" "}
        <span className="font-normal text-slate-500">
          (@tag colleagues · not printed)
        </span>
      </h3>
      <StaffMentionInput
        value={note.text}
        onChange={(text, staff) => onChange({ text, staff })}
        placeholder="e.g. @Reception please book OCT & next vision therapy slot"
        onQuickNotify={onNotify}
        quickNotifyLabel="Notify Staff"
      />
    </div>
  );
}
