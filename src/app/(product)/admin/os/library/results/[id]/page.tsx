import { ResultPage } from "@/components/engineering-os/library/screen";
import { requireEngineeringOs } from "@/lib/engineering-os/gate";

export default async function ResultDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireEngineeringOs();
  const { id } = await params;
  return <ResultPage workId={id} />;
}
