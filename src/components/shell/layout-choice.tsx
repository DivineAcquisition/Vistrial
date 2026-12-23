"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { useEngineeringOsOn } from "@/components/engineering-os/entry";

const STORE = "vistrial.team-layout.v1";
type Stored = "new" | "older" | null;

function read(): Stored {
  try {
    const value = window.localStorage.getItem(STORE);
    return value === "new" || value === "older" ? value : null;
  } catch {
    return null;
  }
}
function write(value: Stored) {
  try {
    if (value) window.localStorage.setItem(STORE, value);
    else window.localStorage.removeItem(STORE);
  } catch {
    // Blocked storage: the server's answer still decides, a moment later.
  }
}

export type LayoutChoice = { workspace: boolean; /** Set for the Vistrial team, who may go back to the older layout. */ choose: ((next: "new" | "older") => void) | null };
const LayoutContext = createContext<LayoutChoice | null>(null);

/**
 * Which layout this person gets: the workspace shell for the Vistrial team (and wherever Engineering OS is switched on),
 * the older one for everyone else. It is only how the app is laid out. It opens nothing: every page and function still
 * checks who is asking, and Engineering OS itself stays off in production.
 *
 * `team` is the server's answer, undefined until it comes. Until then the last answer in this browser is used, so
 * nobody sees one layout and then the other.
 */
export function LayoutChoiceProvider({ team, children }: { team: boolean | undefined; children: ReactNode }) {
  const os = useEngineeringOsOn();
  const [stored, setStored] = useState<Stored>(() => (typeof window === "undefined" ? null : read()));
  const isTeam = team ?? stored !== null;
  useEffect(() => {
    if (team === undefined) return;
    if (!team) write(null);
    else if (read() === null) write("new");
  }, [team]);
  const value = useMemo<LayoutChoice>(
    () => ({
      workspace: os || (isTeam && stored !== "older"),
      choose:
        isTeam && !os
          ? (next) => {
              write(next);
              setStored(next);
            }
          : null,
    }),
    [os, isTeam, stored],
  );
  return <LayoutContext.Provider value={value}>{children}</LayoutContext.Provider>;
}

export function useLayoutChoice(): LayoutChoice {
  const os = useEngineeringOsOn();
  return useContext(LayoutContext) ?? { workspace: os, choose: null };
}
