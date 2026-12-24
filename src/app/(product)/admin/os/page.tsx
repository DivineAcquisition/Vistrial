import type { Metadata } from "next";

import { EngineeringOsScreen } from "@/components/engineering-os/screen";
import { requireEngineeringOs } from "@/lib/engineering-os/gate";

export const metadata: Metadata = { title: "Engineering OS", robots: { index: false, follow: false } };

/** For Platform Admins, where Engineering OS is on (docs/engineering-os/isolation.md). Holds no example itself: that comes from the backend, which checks who asks. */
export default async function EngineeringOsPage() {
  await requireEngineeringOs();
  return <EngineeringOsScreen />;
}
