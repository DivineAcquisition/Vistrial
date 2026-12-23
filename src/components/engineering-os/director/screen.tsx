"use client";

import { useMutation, useQueries } from "convex/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";

import { StatusBadge } from "@/components/ui/status-badge";
import { describeError } from "@/lib/errors/user-error";
import { LIBRARY_PATH } from "@/lib/shell/navigation";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { EvidenceRef } from "../../../../convex/lib/engineeringOs/director/shapes";
import { BackLink } from "../library/back-link";
import { planPath } from "../library/filters";
import { LibraryStatus } from "../library/lists";
import { Failed, Gone, Retry, isRefusal, newId, useLibrary } from "../library/provider";
import { moment } from "../library/words";
import { Canvas } from "../present/parts";
import { EvidenceSheet } from "./evidence";
import { PlanForm, type PlanRequest } from "./form";
import { PlanScreen, type Act } from "./view";
import { STATUS, why, type Desk, type PlanView } from "./words";

/** Asks for a plan. Null when the person is on their way to it, or why there is none. */
export function usePropose(workspaceId: Id<"workspaces">, { revises, engagementId }: { revises?: string; engagementId?: string } = {}) {
  const router = useRouter();
  const propose = useMutation(api.engineeringOsDirector.propose);
  return async (request: PlanRequest): Promise<string | null> => {
    const result = await propose({ workspaceId, operationId: newId(), ...request, ...(revises ? { revises: { planRow: revises } } : {}), ...(engagementId ? { engagementId } : {}) });
    if (result.outcome === "proposed") {
      router.push(planPath(result.planRow));
      return null;
    }
    return result.outcome === "refused" ? `${why(result.reason)}.` : result.words;
  };
}

function useDesk(workspaceId: Id<"workspaces">) {
  return (useQueries(useMemo(() => ({ desk: { query: api.engineeringOsDirector.desk, args: { workspaceId } } }), [workspaceId])) as { desk: Desk | Error | undefined }).desk;
}

/** What Director's own page has that no other agent's does: somewhere to ask, and what was asked before. */
export function DirectorDesk({ workspaceId, onRetry }: { workspaceId: Id<"workspaces">; onRetry: () => void }) {
  const desk = useDesk(workspaceId);
  const propose = usePropose(workspaceId);
  if (desk instanceof Error) return isRefusal(desk) ? <Gone /> : <Failed onRetry={onRetry} />;
  return <DeskView desk={desk} onSubmit={propose} />;
}

export function DeskView({ desk, onSubmit }: { desk: Desk | undefined; onSubmit: (request: PlanRequest) => Promise<string | null> }) {
  if (!desk)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading.
      </p>
    );
  return (
    <>
      <section className="grid gap-4">
        <div className="grid gap-1">
          <h2 className="text-lg font-semibold text-strong">Ask Director</h2>
          <p className="text-sm text-muted-foreground">It shows you a plan first, and nothing starts until you say so. It is a simulation: it sends nothing and changes no client record.</p>
        </div>
        {!desk.clients.length ? <p className="text-sm text-foreground">There is no client here you can ask about.</p> : desk.operator ? <PlanForm desk={desk} action="Show me the plan" onSubmit={onSubmit} /> : <p className="text-sm text-foreground">You can read its plans. Asking for one takes an operator for this workspace.</p>}
      </section>
      <section className="grid gap-3">
        <h2 className="text-lg font-semibold text-strong">Plans</h2>
        {desk.plans.length ? (
          <ul className="divide-y divide-border border-y border-border">
            {desk.plans.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-2.5 text-sm">
                <span className="grid min-w-0 gap-0.5">
                  <Link href={planPath(row.id)} className="justify-self-start rounded-sm font-medium text-foreground underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring">
                    Discovery call: {row.client}
                  </Link>
                  <span className="text-[13px] text-muted-foreground tabular-nums">
                    {row.engagement ? `${row.engagement}. ` : ""}Version {row.revision}, {moment(row.at)}
                  </span>
                </span>
                <StatusBadge {...STATUS[row.status]} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nobody has asked for one yet.</p>
        )}
      </section>
    </>
  );
}

export function PlanPage({ planRow }: { planRow: string }) {
  return <Retry>{(retry) => <LivePlan planRow={planRow} onRetry={retry} />}</Retry>;
}

function LivePlan({ planRow, onRetry }: { planRow: string; onRetry: () => void }) {
  const { workspaceId, place } = useLibrary();
  const { plan } = useQueries(useMemo(() => ({ plan: { query: api.engineeringOsDirector.view, args: { workspaceId, planRow } } }), [workspaceId, planRow])) as { plan: PlanView | Error | undefined };
  const mutations = {
    start: useMutation(api.engineeringOsDirector.start),
    retry: useMutation(api.engineeringOsDirector.retry),
    pause: useMutation(api.engineeringOsDirector.pause),
    resume: useMutation(api.engineeringOsDirector.resume),
    cancel: useMutation(api.engineeringOsDirector.cancel),
  };
  const [busy, setBusy] = useState<Act["kind"] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [revising, setRevising] = useState(false);
  const [evidence, setEvidence] = useState<EvidenceRef | null>(null);
  const [reading, setReading] = useState(false);
  const status = useRef<HTMLParagraphElement>(null);
  const listHref = `${LIBRARY_PATH}${place.query}`;

  if (plan instanceof Error) return <Canvas>{[<BackLink key="back" href={listHref} />, isRefusal(plan) ? <Gone key="gone" /> : <Failed key="failed" onRetry={onRetry} />]}</Canvas>;
  if (!plan) return <LibraryStatus kind="loading" />;

  const act = async (next: Act) => {
    setBusy(next.kind);
    setProblem(null);
    const base = { workspaceId, planRow, operationId: newId() };
    try {
      const result = await (next.kind === "start" ? mutations.start({ ...base, digest: plan.digest }) : next.kind === "retry" ? mutations.retry({ ...base, step: next.step, attempt: next.attempt }) : mutations[next.kind](base));
      if (result.outcome === "refused") setProblem(`${why(result.reason)}.`);
    } catch (error) {
      setProblem(describeError(error, "That did not work. Try again.").message);
    } finally {
      setBusy(null);
      // The button that was pressed is often gone now. What happened is where to go on from.
      status.current?.focus();
    }
  };
  return (
    <>
      <PlanScreen
        data={plan}
        listHref={listHref}
        busy={busy}
        problem={problem}
        statusRef={status}
        onAct={(next) => void act(next)}
        onOpen={(ref) => {
          setEvidence(ref);
          setReading(true);
        }}
        onRevise={() => setRevising(true)}
        revising={revising ? <Revise workspaceId={workspaceId} plan={plan} onDone={() => setRevising(false)} /> : undefined}
      />
      <EvidenceSheet workspaceId={workspaceId} planRow={planRow} place={evidence} open={reading} onOpenChange={setReading} />
    </>
  );
}

function Revise({ workspaceId, plan, onDone }: { workspaceId: Id<"workspaces">; plan: PlanView; onDone: () => void }) {
  const desk = useDesk(workspaceId);
  const propose = usePropose(workspaceId, { revises: plan.id, ...(plan.engagement ? { engagementId: plan.engagement.id } : {}) });
  if (!desk || desk instanceof Error)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {desk ? "This could not be loaded. Go back and try again." : "Loading."}
      </p>
    );
  return (
    <div className="max-w-xl">
      <PlanForm desk={plan.engagement ? { ...desk, clients: desk.clients.filter((row) => row.id === plan.client.id) } : desk} title="Revise the plan" action="Show me the new plan" first={{ clientId: plan.client.id, request: plan.request, ceiling: plan.ceiling, rehearse: plan.rehearse }} onSubmit={propose} onCancel={onDone} />
      <p className="mt-3 text-sm text-muted-foreground">It becomes a new version, read from the sources as they are now. This one stays as it is and does not go on.</p>
    </div>
  );
}
