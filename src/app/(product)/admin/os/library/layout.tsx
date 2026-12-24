import type { Metadata } from "next";

import { LibraryProvider } from "@/components/engineering-os/library/provider";
import { requireEngineeringOs } from "@/lib/engineering-os/gate";

export const metadata: Metadata = { title: "Agents & Skills", robots: { index: false, follow: false } };

/** For Platform Admins, where Engineering OS is on (docs/engineering-os/interface-foundation.md). Stays while moving between the library's pages, so the list and your place in it do too. */
export default async function LibraryLayout({ children }: { children: React.ReactNode }) {
  await requireEngineeringOs();
  return <LibraryProvider>{children}</LibraryProvider>;
}
