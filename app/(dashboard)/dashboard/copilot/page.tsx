import { Suspense } from "react";
import { EvaWorkspace } from "@/components/copilot/EvaWorkspace";

export const metadata = {
  title: "Eva AI | Clinix HMS",
  description: "Dictate a visit and check it in the clinic's own forms",
};

export default function CopilotPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-full items-center justify-center p-8 text-xs text-slate-500">
          Opening Eva AI...
        </div>
      }
    >
      <EvaWorkspace />
    </Suspense>
  );
}
