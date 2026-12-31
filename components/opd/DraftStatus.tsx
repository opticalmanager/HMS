import type { SyncStatus } from "@/lib/drafts/draft-sync";
import { cn } from "@/lib/utils";

const TEXT: Partial<Record<SyncStatus, string>> = {
  waiting: "Not saved yet",
  saving: "Saving…",
  saved: "Changes kept",
  offline: "No connection. Kept on this computer",
  refused: "Kept on this computer only",
};

/** Tells whether the prescription that is being written is safe on the server. */
export function DraftStatus({ status, className }: { status: SyncStatus; className?: string }) {
  const text = TEXT[status];
  if (!text) return null;
  return (
    <span role="status" className={cn("text-[11px] font-medium text-slate-500", className)}>
      {text}
    </span>
  );
}
