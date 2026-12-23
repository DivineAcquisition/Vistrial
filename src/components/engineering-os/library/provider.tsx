"use client";

import { useConvexConnectionState, useQueries } from "convex/react";
import { usePathname } from "next/navigation";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

import { useConvexReady } from "@/components/providers/convex-ready";
import { useWorkspaceShell } from "@/components/shell/shell-context";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { readUserError } from "@/lib/errors/user-error";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { PATIENCE_MS, usePast } from "../use-past";
import { LibraryStatus } from "./lists";
import type { Library } from "./words";

/** Where the person was in the list: kept in memory only, so what they searched for is never written anywhere. */
export type Place = { query: string; scroll: number; row: string | null };

type Value = { workspaceId: Id<"workspaces">; data: Library; search: string; setSearch: (value: string) => void; place: Place; setPlace: (value: Place) => void };
const LibraryContext = createContext<Value | null>(null);

export function useLibrary(): Value {
  const value = useContext(LibraryContext);
  if (!value) throw new Error("useLibrary is used outside LibraryProvider.");
  return value;
}

/** Whether a failed query was a refusal. Anything else is a fault, and is shown as one. */
export const isRefusal = (error: Error) => readUserError(error)?.code === "not_found" || error.message.includes("Not found.");

/**
 * Around every page of the library, and kept while moving between them: one subscription to the list, whichever page
 * is open, and the person's place in it. Its key is the workspace, so all of it goes when another one is opened.
 */
export function LibraryProvider({ children }: { children: ReactNode }) {
  const ready = useConvexReady();
  const shell = useWorkspaceShell();
  // A new key asks again from the start.
  const [attempt, setAttempt] = useState(0);
  if (!ready) return <LibraryStatus kind="unavailable" />;
  if (!shell) return <LibraryStatus kind="loading" />;
  return (
    <LiveProvider key={`${shell.workspaceId}:${attempt}`} workspaceId={shell.workspaceId} onRetry={() => setAttempt((count) => count + 1)}>
      {children}
    </LiveProvider>
  );
}

function LiveProvider({ workspaceId, onRetry, children }: { workspaceId: Id<"workspaces">; onRetry: () => void; children: ReactNode }) {
  const { library } = useQueries(useMemo(() => ({ library: { query: api.engineeringOsLibrary.library, args: { workspaceId } } }), [workspaceId])) as { library: Library | Error | undefined };
  const connection = useConvexConnectionState();
  const [openedAt] = useState(() => Date.now());
  const [search, setSearch] = useState("");
  const [place, setPlace] = useState<Place>({ query: "", scroll: 0, row: null });
  const data = library instanceof Error ? undefined : library;
  const ended = usePast(data?.accessEndsAt ?? null);
  const impatient = usePast(openedAt + PATIENCE_MS);
  const value = useMemo(() => (data ? { workspaceId, data, search, setSearch, place, setPlace } : null), [workspaceId, data, search, place]);
  if (ended || (library instanceof Error && isRefusal(library))) return <LibraryStatus kind="denied" />;
  if (library instanceof Error) return <LibraryStatus kind="failed" onRetry={onRetry} />;
  if (!value) return <LibraryStatus kind={impatient && !connection.isWebSocketConnected ? "unavailable" : "loading"} />;
  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

/** Asks the parts of one page again after a fault, without losing the list behind it. */
export function Retry({ children }: { children: (retry: () => void) => ReactNode }) {
  const pathname = usePathname();
  const [attempt, setAttempt] = useState(0);
  return <Again key={`${pathname}:${attempt}`}>{children(() => setAttempt((count) => count + 1))}</Again>;
}
const Again = ({ children }: { children: ReactNode }) => children;

export const newId = () => crypto.randomUUID();

export const Gone = ({ action }: { action?: ReactNode }) => <EmptyState bare kind="permission" title="Not found." detail="There is nothing here that you can open." action={action} />;

export function Failed({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="grid justify-items-start gap-3 py-6">
      <p className="text-[15px] text-foreground">This could not be loaded. Nothing has been changed.</p>
      <Button variant="secondary" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
