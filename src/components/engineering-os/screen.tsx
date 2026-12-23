"use client";

import { useConvexConnectionState, useMutation, useQueries } from "convex/react";
import { useEffect, useMemo, useState } from "react";

import { useConvexReady } from "@/components/providers/convex-ready";
import { useWorkspaceShell } from "@/components/shell/shell-context";
import { describeError } from "@/lib/errors/user-error";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import type { RoleList } from "./roles";
import { EngineeringOsView, type Overview } from "./view";

/** How long to wait for a backend that never connected before saying so. */
const PATIENCE_MS = 8_000;

/** The page, fed by Convex. Before anyone is known it shows only its frame, never an example. */
export function EngineeringOsScreen() {
  const ready = useConvexReady();
  const shell = useWorkspaceShell();
  if (!ready) return <EngineeringOsView state={{ kind: "unavailable" }} />;
  if (!shell) return <EngineeringOsView state={{ kind: "loading" }} />;
  // Keyed, so nothing read for one organization is ever drawn under another.
  return <LiveScreen key={shell.workspaceId} workspaceId={shell.workspaceId} />;
}

/** True once `at` has passed. Time passing does not re-run a query, so the page has to notice for itself. */
function usePast(at: number | null): boolean {
  const [past, setPast] = useState(false);
  useEffect(() => {
    if (at === null) return;
    const timer = setTimeout(() => setPast(true), Math.min(2 ** 31 - 1, Math.max(0, at - Date.now())));
    return () => {
      clearTimeout(timer);
      setPast(false);
    };
  }, [at]);
  return past;
}

export function LiveScreen({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  // useQueries hands a refusal back as a value, so access that ends while the page is open clears it at once.
  // It needs the same object from one render to the next.
  const queries = useMemo(() => ({ overview: { query: api.engineeringOs.overview, args: { workspaceId } }, registry: { query: api.engineeringOs.registry, args: { workspaceId } } }), [workspaceId]);
  const answers = useQueries(queries);
  const result: Overview | Error | undefined = answers.overview;
  const registry: RoleList | Error | undefined = answers.registry;
  const markReviewed = useMutation(api.engineeringOs.markReviewed);
  const connection = useConvexConnectionState();
  const [openedAt] = useState(() => Date.now());
  const [saving, setSaving] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const data = result instanceof Error ? undefined : result;
  const ended = usePast(data?.accessEndsAt ?? null);
  const impatient = usePast(openedAt + PATIENCE_MS);

  if (result instanceof Error || ended) return <EngineeringOsView state={{ kind: "denied" }} />;
  if (!data) return <EngineeringOsView state={{ kind: impatient && !connection.isWebSocketConnected ? "unavailable" : "loading" }} />;
  return (
    <EngineeringOsView
      state={{
        kind: "ready",
        data,
        roles: registry instanceof Error ? "failed" : (registry?.roles ?? null),
        saving,
        problem,
        onReview: (fixtureId) => {
          setSaving(fixtureId);
          setProblem(null);
          markReviewed({ workspaceId, fixtureId })
            .catch((error: unknown) => setProblem(describeError(error, "That was not saved. Try again.").message))
            .finally(() => setSaving(null));
        },
      }}
    />
  );
}
