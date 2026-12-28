import { HistoricalEntryWorkspace } from "@/components/historical/HistoricalEntryWorkspace";

export const metadata = {
  title: "Historical Entry | Clinix",
  description:
    "Digitize physical patient files with AI photo scan, verify all OPD forms side-by-side, and save backdated records.",
};

export default function HistoricalEntryPage() {
  return <HistoricalEntryWorkspace />;
}
