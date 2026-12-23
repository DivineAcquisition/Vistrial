import type { Metadata } from "next";
import { Suspense } from "react";

import { EngagementPage } from "@/components/engineering-os/engagements/screen";
import { requireEngineeringOs } from "@/lib/engineering-os/gate";

/** Says nothing about which one: a title stays in a browser's history after access has ended. */
export const metadata: Metadata = { title: "Engagement", robots: { index: false, follow: false } };

export default async function EngagementDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireEngineeringOs();
  const { id } = await params;
  return (
    <Suspense>
      {/* Its key is the engagement, so nothing typed or loaded for one is ever drawn under another. */}
      <EngagementPage key={id} engagementId={decodeURIComponent(id)} />
    </Suspense>
  );
}
