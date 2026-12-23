import type { Metadata } from "next";
import { Suspense } from "react";

import { LibraryList } from "@/components/engineering-os/library/screen";
import { requireEngineeringOs } from "@/lib/engineering-os/gate";

export const metadata: Metadata = { title: "Agents & Skills", robots: { index: false, follow: false } };

export default async function LibraryPage() {
  await requireEngineeringOs();
  return (
    <Suspense>
      <LibraryList />
    </Suspense>
  );
}
