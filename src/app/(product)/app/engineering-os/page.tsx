import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";

import { EngineeringOsScreen } from "@/components/engineering-os/screen";
import { webEnvironment } from "@/lib/engineering-os/environment";

export const metadata: Metadata = { title: "Engineering OS", robots: { index: false, follow: false } };

/** Development only (docs/engineering-os/isolation.md). Holds no example itself: that comes from the backend, which checks who asks. */
export default async function EngineeringOsPage() {
  // Decided when it is asked for, never while building.
  await connection();
  if (!webEnvironment().ok) notFound();
  return <EngineeringOsScreen />;
}
