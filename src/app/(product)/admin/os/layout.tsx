import type { Metadata } from "next";

import { OsFrame } from "@/components/engineering-os/frame/os-frame";
import { requireEngineeringOs } from "@/lib/engineering-os/gate";

export const metadata: Metadata = { title: "Engineering OS", robots: { index: false, follow: false } };

/** Engineering OS, a section of the team's address (docs/engineering-os/address.md). Off, it is a missing page and nothing is asked for. */
export default async function OsLayout({ children }: { children: React.ReactNode }) {
  await requireEngineeringOs();
  return <OsFrame>{children}</OsFrame>;
}
