import { PlanPage } from "@/components/engineering-os/director/screen";
import { requireEngineeringOs } from "@/lib/engineering-os/gate";

/** One revision of a plan and its run (docs/engineering-os/director.md). The backend checks who asks, on every read. */
export default async function DirectorPlanPage({ params }: { params: Promise<{ id: string }> }) {
  await requireEngineeringOs();
  const { id } = await params;
  // Its key is the plan, so nothing of one client's is ever drawn under another's.
  return <PlanPage key={id} planRow={decodeURIComponent(id)} />;
}
