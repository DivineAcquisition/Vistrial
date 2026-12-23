"use client";

import Link from "next/link";
import { createContext, useContext, type ReactNode } from "react";

import { WrenchIcon } from "@/components/icons";
import { useLayoutChoice } from "@/components/shell/layout-choice";
import { productLink } from "@/lib/marketing/hosts";
import { ENGINEERING_OS_PATH } from "@/lib/shell/navigation";
import { cn } from "@/lib/utils";

const OnContext = createContext(false);

/** Set by the server (src/lib/engineering-os/environment.ts). A browser cannot turn it on in a way that matters. */
export function EngineeringOsProvider({ on, children }: { on: boolean; children: ReactNode }) {
  return <OnContext.Provider value={on}>{children}</OnContext.Provider>;
}

/**
 * The way from the app to Engineering OS on admin.vistrial.io, in either sidebar. Only for the Vistrial team, and only
 * where Engineering OS is on: customers and production get nothing. The page checks for itself who is asking.
 */
export function EngineeringOsLink({ className, onNavigate, listItem = false }: { className?: string; onNavigate?: () => void; listItem?: boolean }) {
  const on = useContext(OnContext);
  const { choose } = useLayoutChoice();
  // Only the team has a layout to choose.
  if (!on || !choose) return null;
  const href = productLink("admin", ENGINEERING_OS_PATH, typeof window === "undefined" ? null : window.location.host);
  const link = (
    <Link href={href} onClick={onNavigate} className={cn("flex items-center", className)}>
      <WrenchIcon aria-hidden className="size-4.5 shrink-0" />
      Engineering OS
    </Link>
  );
  return listItem ? <li>{link}</li> : link;
}
