import type { Metadata } from "next";
import { Suspense } from "react";

import { EngagementsPage } from "@/components/engineering-os/engagements/screen";
import { requireEngineeringOs } from "@/lib/engineering-os/gate";

export const metadata: Metadata = { title: "Engagements", robots: { index: false, follow: false } };

export default async function EngagementListPage() {
  await requireEngineeringOs();
  return (
    <Suspense>
      <EngagementsPage />
    </Suspense>
  );
}
