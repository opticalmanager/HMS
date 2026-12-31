import { auditActionLabel, auditModuleLabel, type AuditEntry } from "@/lib/audit-log";

const time = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

function Details({ details }: { details: AuditEntry["details"] }) {
  if (details.length === 0) return null;
  return (
    <dl className="space-y-0.5">
      {details.map((detail) => (
        <div key={detail.label} className="flex flex-wrap gap-x-1.5 break-words">
          <dt className="text-slate-500">{detail.label}:</dt>
          <dd className="text-slate-800 min-w-0">
            {detail.before && detail.before !== "Empty" && detail.after ? (
              <>
                <s className="text-slate-500">{detail.before}</s> {detail.after}
              </>
            ) : (
              detail.after || detail.before
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function AuditEntryList({ entries }: { entries: AuditEntry[] }) {
  return (
    <div className="border border-slate-200 rounded-xl bg-white overflow-x-auto">
      <table className="w-full text-[13px] block md:table">
        <thead className="hidden md:table-header-group bg-slate-50 border-b border-slate-200">
          <tr className="text-left text-xs text-slate-600">
            <th className="py-2.5 px-4 font-semibold whitespace-nowrap">When</th>
            <th className="py-2.5 px-4 font-semibold">Who</th>
            <th className="py-2.5 px-4 font-semibold">What</th>
            <th className="py-2.5 px-4 font-semibold">Record</th>
            <th className="py-2.5 px-4 font-semibold">Details</th>
          </tr>
        </thead>
        <tbody className="block md:table-row-group divide-y divide-slate-100">
          {entries.map((entry) => (
            <tr key={entry.id} className="block md:table-row align-top py-3 md:py-0">
              <td className="block md:table-cell px-4 md:py-2.5 text-slate-500 whitespace-nowrap">
                {time.format(new Date(entry.at))}
              </td>
              <td className="block md:table-cell px-4 md:py-2.5">
                <span className="font-semibold text-slate-900">{entry.actor}</span>
                <span className="text-xs text-slate-500 md:block capitalize max-md:ml-1.5">
                  {entry.role.replace(/_/g, " ")}
                </span>
              </td>
              <td className="block md:table-cell px-4 md:py-2.5">
                <span className="font-medium text-slate-900">{auditActionLabel(entry.action)}</span>
                <span className="text-xs text-slate-500 md:block max-md:ml-1.5">
                  {auditModuleLabel(entry.module)}
                  {entry.branch ? `, ${entry.branch}` : ""}
                </span>
              </td>
              <td className="block md:table-cell px-4 md:py-2.5 text-slate-800">{entry.subject}</td>
              <td className="block md:table-cell px-4 md:py-2.5 text-xs md:max-w-md">
                <Details details={entry.details} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
