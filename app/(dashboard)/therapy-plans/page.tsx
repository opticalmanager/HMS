import { requirePageSession } from "@/lib/auth-guard";
import { TherapyPlansWorkspace } from "@/components/therapy-plans/TherapyPlansWorkspace";

export const metadata = {
  title: "Therapy Plans | Clinic CRM",
  description:
    "Multi-session therapy, rehabilitation and follow-up care plans with session progress and package billing",
};

export default async function TherapyPlansPage() {
  await requirePageSession({ appointment: ["read"] });
  return <TherapyPlansWorkspace />;
}
