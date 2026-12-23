import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";

import { LibraryScreen } from "@/components/engineering-os/library/screen";
import { webEnvironment } from "@/lib/engineering-os/environment";

export const metadata: Metadata = { title: "Agents & Skills", robots: { index: false, follow: false } };

/** Development only (docs/engineering-os/agent-lifecycle.md). Holds nothing itself: the backend sends it, and checks who asks. */
export default async function LibraryPage() {
  // Decided when it is asked for, never while building.
  await connection();
  if (!webEnvironment().ok) notFound();
  return <LibraryScreen />;
}
