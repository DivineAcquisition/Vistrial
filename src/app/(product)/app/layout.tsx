import type { Metadata } from "next";

import { EngineeringOsProvider } from "@/components/engineering-os/entry";
import { AppFrame } from "@/components/shell/app-frame";
import { webEnvironment } from "@/lib/engineering-os/environment";

export const metadata: Metadata = {
  title: "Workspace",
  robots: { index: false, follow: false },
};

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  // Off almost everywhere: then nothing about Engineering OS is asked for or drawn.
  return (
    <EngineeringOsProvider on={webEnvironment().ok}>
      <AppFrame>{children}</AppFrame>
    </EngineeringOsProvider>
  );
}
