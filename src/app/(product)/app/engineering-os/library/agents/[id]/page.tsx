import { ItemPage } from "@/components/engineering-os/library/screen";
import { requireEngineeringOs } from "@/lib/engineering-os/gate";

export default async function AgentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireEngineeringOs();
  const { id } = await params;
  return <ItemPage item={{ kind: "agent", id: decodeURIComponent(id) }} />;
}
