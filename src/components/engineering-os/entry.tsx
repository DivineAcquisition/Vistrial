"use client";

import { useQueries } from "convex/react";
import Link from "next/link";
import { createContext, useContext, useMemo, type ReactNode } from "react";

import { WrenchIcon } from "@/components/icons";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { ENGINEERING_OS_PATH, LIBRARY_PATH } from "@/lib/shell/navigation";

export { ENGINEERING_OS_PATH, LIBRARY_PATH };

const OnContext = createContext(false);

/** Set by the server (src/lib/engineering-os/environment.ts). A browser cannot turn it on in a way that matters. */
export function EngineeringOsProvider({ on, children }: { on: boolean; children: ReactNode }) {
  return <OnContext.Provider value={on}>{children}</OnContext.Provider>;
}

/** Whether this server is switched on for Engineering OS. It chooses the layout, never what anyone may open. */
export const useEngineeringOsOn = () => useContext(OnContext);

/** The one way in from the old sidebar: a row, for people the server says may open it. While it loads, or on any refusal, nothing. */
export function EngineeringOsEntry(props: { workspaceId: Id<"workspaces">; pathname: string; onNavigate?: () => void }) {
  return useContext(OnContext) ? <LiveEntry {...props} /> : null;
}

/** The server's answer for this person and workspace. False while it loads and on any refusal. */
export function useEngineeringOsCapability(workspaceId: Id<"workspaces"> | null): boolean {
  // useQueries hands an error back instead of throwing it, so a refusal here can never take the sidebar down.
  // It needs the same object from one render to the next.
  const { capability } = useQueries(useMemo((): Record<string, { query: typeof api.engineeringOs.capability; args: { workspaceId: Id<"workspaces"> } }> => (workspaceId ? { capability: { query: api.engineeringOs.capability, args: { workspaceId } } } : {}), [workspaceId]));
  return Boolean(capability && !(capability instanceof Error) && capability.available);
}

function LiveEntry({ workspaceId, pathname, onNavigate }: { workspaceId: Id<"workspaces">; pathname: string; onNavigate?: () => void }) {
  if (!useEngineeringOsCapability(workspaceId)) return null;
  return (
    <li>
      <Link href={ENGINEERING_OS_PATH} onClick={onNavigate} aria-current={pathname === ENGINEERING_OS_PATH ? "page" : pathname === LIBRARY_PATH ? "true" : undefined} className="nav-row flex min-h-8 min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-foreground">
        <WrenchIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate">Engineering OS</span>
        <span className="ml-auto shrink-0 rounded-md border border-border px-1.5 text-[10px] leading-4 tracking-wide text-muted-foreground uppercase">Test</span>
      </Link>
    </li>
  );
}
