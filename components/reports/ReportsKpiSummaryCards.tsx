import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { ReportCard } from "@/lib/reports-catalog";

const TONES: Record<NonNullable<ReportCard["variant"]>, string> = {
  default: "bg-white border-slate-200 text-slate-900",
  paid: "bg-emerald-50 border-emerald-200 text-emerald-900",
  due: "bg-rose-50 border-rose-200 text-rose-900",
  warning: "bg-amber-50 border-amber-200 text-amber-900",
};

export function ReportsKpiSummaryCards({ cards }: { cards: ReportCard[] }) {
  if (cards.length === 0) return null;
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
      {cards.map((card) => (
        <Card key={card.label} className={cn("border rounded-xl", TONES[card.variant ?? "default"])}>
          <CardContent className="p-3.5">
            <span className="text-[11px] font-semibold opacity-75 block truncate">{card.label}</span>
            <span className="text-lg font-bold mt-0.5 block truncate" title={card.value}>
              {card.value}
            </span>
            {card.hint && <span className="text-[11px] opacity-75">{card.hint}</span>}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
