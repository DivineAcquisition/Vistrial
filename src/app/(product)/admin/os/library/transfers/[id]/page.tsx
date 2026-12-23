import { TransferPage } from "@/components/engineering-os/library/screen";
import { requireEngineeringOs } from "@/lib/engineering-os/gate";

export default async function TransferDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireEngineeringOs();
  const { id } = await params;
  return <TransferPage transferId={id} />;
}
