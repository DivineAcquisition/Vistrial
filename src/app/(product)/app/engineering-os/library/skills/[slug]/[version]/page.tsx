import { ItemPage } from "@/components/engineering-os/library/screen";
import { requireEngineeringOs } from "@/lib/engineering-os/gate";

export default async function SkillDetailPage({ params }: { params: Promise<{ slug: string; version: string }> }) {
  await requireEngineeringOs();
  const { slug, version } = await params;
  return <ItemPage item={{ kind: "skill", id: `${decodeURIComponent(slug)}@${decodeURIComponent(version)}` }} />;
}
