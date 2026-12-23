"use client";

import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/ui/status-badge";
import { Blockers, DecisionForm, FocusHeading } from "./forms";
import { OutputFields } from "./output";
import { APPROVAL, FILING, HANDLER, READY, STATE, TESTS, WORK, list, moment, plural, reasonWords, type AgentDetail, type Output, type Preview, type SkillDetail, type State, type Work } from "./words";

/** What a panel can turn into. Each replaces the last and has a way back. */
export type Step =
  | { kind: "detail" }
  | { kind: "change"; to: State }
  | { kind: "review" }
  | { kind: "output"; workId: Work["id"] }
  | { kind: "endUse"; roleId: string; name: string; skillSlug: string; version: number; skill: string }
  | { kind: "start"; targetId: string; target: string; intent: "share" | "transfer" }
  | { kind: "receipt"; title: string; lines: string[]; reference: string | null };

const MOVE: Record<State, string> = { available: "Make available", experimental: "Open for simulation", active: "Make active", archived: "Archive", deprecated: "Deprecate" };
export const moveLabel = (from: State, to: State) => (to === "available" && (from === "archived" || from === "deprecated") ? "Restore" : MOVE[to]);

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-2 border-t border-border pt-4">
      <h3 className="text-sm font-medium text-strong">{title}</h3>
      {children}
    </section>
  );
}

const None = ({ children }: { children: ReactNode }) => <p className="text-sm text-muted-foreground">{children}</p>;

function WorkList({ work, showAgent, onOpen }: { work: Work[]; showAgent?: boolean; onOpen: (id: Work["id"]) => void }) {
  return (
    <ul className="divide-y divide-border">
      {work.map((row) => (
        <li key={row.id} className="grid gap-1 py-2.5 text-sm first:pt-0">
          <span className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-foreground">{showAgent ? row.agent : row.skill}</span>
            <StatusBadge {...WORK[row.status]} />
          </span>
          <span className="text-muted-foreground tabular-nums">
            {moment(row.at)} · {row.version === null ? "Version was not recorded" : `Version ${row.version}`}
          </span>
          {row.keptAsHistory ? <span className="text-muted-foreground">Finished after it was stopped. Kept as history only.</span> : null}
          {FILING[row.filing] ? <span className="text-muted-foreground">{FILING[row.filing]}.</span> : null}
          {row.reason ? <span className="text-muted-foreground">{reasonWords(row.reason)}.</span> : null}
          {row.hasOutput ? (
            <Button size="sm" variant="ghost" className="justify-self-start" onClick={() => onOpen(row.id)}>
              Open result
            </Button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function Moves({ state, moves, onStep }: { state: State; moves: AgentDetail["moves"]; onStep: (step: Step) => void }) {
  return (
    <Block title="Change its state">
      <ul className="grid gap-3">
        {moves.map((row) => (
          <li key={row.to} className="grid gap-1.5">
            <Button size="sm" variant="secondary" className="justify-self-start" disabled={row.blockers.length > 0} onClick={() => onStep({ kind: "change", to: row.to })}>
              {moveLabel(state, row.to)}
            </Button>
            {row.blockers.length ? <Blockers items={row.blockers} /> : <None>{STATE[row.to].means}</None>}
          </li>
        ))}
      </ul>
    </Block>
  );
}

function History({ events }: { events: AgentDetail["events"] }) {
  return (
    <Block title="History">
      {events.length ? (
        <ol className="grid gap-3">
          {events.map((row) => (
            <li key={row.id} className="grid gap-0.5 text-sm">
              <span className="text-foreground">{row.summary}</span>
              <span className="text-muted-foreground">
                {row.by}, {moment(row.at)}: {row.reason}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <None>Nobody has changed it.</None>
      )}
    </Block>
  );
}

function Standing({ state, reviewPending, guidance, operator, onReview, children }: { state: State; reviewPending: boolean; guidance: string | null; operator: boolean; onReview: () => void; children: ReactNode }) {
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge {...STATE[state]} />
        {reviewPending ? <StatusBadge label="To be reviewed" tone="warning" icon="waiting" /> : null}
        <span className="text-sm text-muted-foreground">{STATE[state].means}</span>
      </div>
      {children}
      {guidance ? <p className="text-sm text-foreground">Use instead: {guidance}</p> : null}
      {reviewPending && operator && state === "available" ? (
        <Button size="sm" variant="secondary" className="justify-self-start" onClick={onReview}>
          Review the restore
        </Button>
      ) : null}
    </div>
  );
}

const USE: Record<AgentDetail["skills"][number]["use"], string> = { on: "May use it here", off: "Its use was ended", proposed: "Proposed. Not allowed", notBuilt: "Not built", product: "Used in your own organizations" };

export function AgentPanel({ data, onStep, onRun }: { data: AgentDetail; onStep: (step: Step) => void; onRun: (skillSlug: string, version: number) => void }) {
  const open = data.work.filter((row) => row.status === "queued" || row.status === "running");
  const past = data.work.filter((row) => !open.includes(row));
  const skillList = (rows: AgentDetail["skills"]) => (
    <ul className="divide-y divide-border">
      {rows.map((row) => (
        <li key={row.key} className="grid gap-1.5 py-2.5 text-sm first:pt-0">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="text-foreground">
              {row.name} <span className="text-muted-foreground tabular-nums">version {row.version}</span>
            </span>
            <span className="text-muted-foreground">{USE[row.use]}</span>
          </span>
          {row.owns ? null : <span className="text-muted-foreground">Owned by {row.owner}</span>}
          {data.operator && row.runnable ? (
            <span className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => onRun(row.slug, row.version)}>
                Run the example
              </Button>
              <Button size="sm" variant="ghost" onClick={() => onStep({ kind: "endUse", roleId: data.id, name: data.name, skillSlug: row.slug, version: row.version, skill: row.name })}>
                End its use
              </Button>
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
  const owned = data.skills.filter((row) => row.owns);
  const others = data.skills.filter((row) => !row.owns);
  return (
    <div className="grid gap-5">
      <Standing state={data.state} reviewPending={data.reviewPending} guidance={data.guidance} operator={data.operator} onReview={() => onStep({ kind: "review" })}>
        <p className="text-sm text-foreground">
          {READY[data.readiness]}. {data.limits}
        </p>
      </Standing>
      <Block title="Skills it owns">{owned.length ? skillList(owned) : <None>None.</None>}</Block>
      <Block title="Skills of others">{others.length ? skillList(others) : <None>It uses none.</None>}</Block>
      <Block title="Queued and running">{open.length ? <WorkList work={open} onOpen={(workId) => onStep({ kind: "output", workId })} /> : <None>Nothing.</None>}</Block>
      <Block title="Schedules">
        {data.triggers.length ? (
          <ul className="grid gap-2 text-sm">
            {data.triggers.map((row) => (
              <li key={row.id} className="grid gap-0.5">
                <span className="flex flex-wrap items-center justify-between gap-2 text-foreground">
                  {row.name}
                  <StatusBadge label={row.state === "active" ? "On" : "Paused"} tone={row.state === "active" ? "good" : "neutral"} icon={row.state === "active" ? "done" : "stopped"} />
                </span>
                <span className="text-muted-foreground">{row.state === "active" ? `Due ${moment(row.nextAt)}, when someone runs it by hand` : row.reason ? `${reasonWords(row.reason)}.` : "It does not start by itself again."}</span>
              </li>
            ))}
          </ul>
        ) : (
          <None>None.</None>
        )}
      </Block>
      <Block title="Who relies on it">{data.dependents.length ? <p className="text-sm text-foreground">{data.dependents.map((row) => `${row.name} uses its ${row.skill}`).join(". ")}. They keep working if it is archived.</p> : <None>No other agent.</None>}</Block>
      <Block title="Results and past work">{past.length ? <WorkList work={past} onOpen={(workId) => onStep({ kind: "output", workId })} /> : <None>It has done nothing here.</None>}</Block>
      {data.moves.length ? <Moves state={data.state} moves={data.moves} onStep={onStep} /> : null}
      <History events={data.events} />
    </div>
  );
}

export function SkillPanel({ data, onStep }: { data: SkillDetail; onStep: (step: Step) => void }) {
  const candidates = data.targets.filter((row) => row.double || row.share.length === 0 || row.transfer.length === 0);
  const refused = data.targets.filter((row) => !candidates.includes(row));
  return (
    <div className="grid gap-5">
      <Standing state={data.state} reviewPending={data.reviewPending} guidance={data.guidance} operator={data.operator} onReview={() => onStep({ kind: "review" })}>
        <dl className="grid gap-2 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-6">
          <dt className="text-muted-foreground">Owner</dt>
          <dd>{data.owner.name}</dd>
          <dt className="text-muted-foreground">Code</dt>
          <dd>{data.builtIn ? `Not built. Planned for phase ${data.builtIn}` : HANDLER[data.handler]}</dd>
          <dt className="text-muted-foreground">Tools</dt>
          <dd className="break-words">{data.tools === 0 ? "None" : data.toolNames.length ? data.toolNames.join(", ") : plural(data.tools, "tool")}</dd>
          <dt className="text-muted-foreground">Approval</dt>
          <dd>{APPROVAL[data.approval]}</dd>
          <dt className="text-muted-foreground">Checks</dt>
          <dd>{TESTS[data.tests].label}</dd>
        </dl>
      </Standing>
      <Block title={`Who may use version ${data.version}`}>
        {data.uses.length ? (
          <ul className="divide-y divide-border text-sm">
            {data.uses.map((row) => (
              <li key={row.roleId} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0">
                <span className="text-foreground">
                  {row.name}
                  {row.owner ? <span className="text-muted-foreground">, its owner</span> : null}
                </span>
                {row.on ? (
                  data.operator ? (
                    <Button size="sm" variant="ghost" aria-label={`End ${row.name}'s use`} onClick={() => onStep({ kind: "endUse", roleId: row.roleId, name: row.name, skillSlug: data.slug, version: data.version, skill: data.name })}>
                      End its use
                    </Button>
                  ) : null
                ) : (
                  <span className="text-muted-foreground">Ended</span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <None>{data.handler === "product" ? "Its owner, in your own organizations. Nobody here." : "Nobody yet."}</None>
        )}
      </Block>
      {data.operator ? (
        <Block title="Let another agent use or own it">
          <None>Share keeps {data.owner.name} as the owner. Transfer makes the other agent the owner, and {data.owner.name} can still use it. Either way both are compared first.</None>
          <ul className="grid gap-3">
            {candidates.map((row) => (
              <li key={row.id} className="grid gap-1.5 text-sm">
                <span className="text-foreground">
                  {row.name}
                  {row.double ? <span className="text-muted-foreground"> (test double)</span> : null}
                </span>
                <span className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" disabled={row.share.length > 0} aria-label={`Share version with ${row.name}`} onClick={() => onStep({ kind: "start", targetId: row.id, target: row.name, intent: "share" })}>
                    Share version
                  </Button>
                  <Button size="sm" variant="secondary" disabled={row.transfer.length > 0} aria-label={`Transfer ownership to ${row.name}`} onClick={() => onStep({ kind: "start", targetId: row.id, target: row.name, intent: "transfer" })}>
                    Transfer ownership
                  </Button>
                </span>
                {row.share.length || row.transfer.length ? <Blockers items={[...new Set([...row.share, ...row.transfer])]} /> : null}
              </li>
            ))}
          </ul>
          {refused.length ? <None>{list(refused.map((row) => row.name))} cannot take it: nothing of their own is built to try it with here.</None> : null}
        </Block>
      ) : null}
      <Block title="Runs">{data.work.length ? <WorkList work={data.work} showAgent onOpen={(workId) => onStep({ kind: "output", workId })} /> : <None>{data.handler === "product" ? "Its real runs are in your own organizations. None happen here." : "None."}</None>}</Block>
      {data.moves.length ? <Moves state={data.state} moves={data.moves} onStep={onStep} /> : null}
      <History events={data.events} />
    </div>
  );
}

/** What a change would touch, and the decision. */
export function ChangeReview({ preview, onDecide, onBack }: { preview: Preview; onDecide: (preview: Preview, reason: string, guidance: string) => Promise<string | null>; onBack: () => void }) {
  const { subject, from, to, work, triggers, consumers, blockers } = preview;
  const stops = to !== "active" && to !== "experimental";
  const verb = moveLabel(from, to);
  const count = (n: number) => `${n}${work.more ? " or more" : ""}`;
  return (
    <div className="grid gap-5">
      <FocusHeading>
        {verb}: {subject.name}
      </FocusHeading>
      <p className="text-sm text-muted-foreground">
        {STATE[from].label} now, {STATE[to].label.toLowerCase()} after. In this test workspace only.
      </p>
      <Block title="What stops">
        {!stops ? (
          <None>Nothing.</None>
        ) : (
          <ul className="grid gap-1 text-sm text-foreground">
            <li>New work, at once.</li>
            <li>{work.queued ? `${count(work.queued)} queued: blocked, and never picked up again.` : "Nothing is queued."}</li>
            <li>{work.running ? `${count(work.running)} running: may finish into history, and nothing follows.` : "Nothing is running."}</li>
            <li>{triggers.length ? `Paused: ${list(triggers.map((row) => row.name))}. A restore does not start ${triggers.length === 1 ? "it" : "them"} again.` : "No schedule is on."}</li>
          </ul>
        )}
      </Block>
      <Block title="What carries on">
        <ul className="grid gap-1 text-sm text-foreground">
          <li>Its history and results stay readable.</li>
          <li>{subject.kind === "agent" ? "Its skills stay as they are." : "Other versions and skills are not touched."}</li>
          <li>{consumers.length && subject.kind === "agent" ? `${list([...new Set(consumers.map((row) => row.name))])} may still use ${list([...new Set(consumers.map((row) => row.skill))])}.` : "Every other agent carries on."}</li>
        </ul>
      </Block>
      {blockers.length ? (
        <Block title="It cannot be done yet">
          <Blockers items={blockers} />
          <Button size="sm" variant="ghost" className="justify-self-start" onClick={onBack}>
            Go back
          </Button>
        </Block>
      ) : (
        <Block title="Decide">
          <DecisionForm key={to} action={`${verb} ${subject.name}`} variant={to === "archived" || to === "deprecated" ? "destructive" : "primary"} confirm="I have read what this changes." seen={preview.digest} guidance={to === "deprecated"} onSubmit={(reason, guidance) => onDecide(preview, reason, guidance)} onCancel={onBack} />
        </Block>
      )}
    </div>
  );
}

export function SimpleStep({ title, lines, action, variant, confirm, onSubmit, onBack }: { title: string; lines: string[]; action: string; variant?: "primary" | "destructive"; confirm?: string; onSubmit: (reason: string) => Promise<string | null>; onBack: () => void }) {
  return (
    <div className="grid gap-5">
      <FocusHeading>{title}</FocusHeading>
      <ul className="grid gap-1 text-sm text-foreground">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <DecisionForm action={action} variant={variant} confirm={confirm} onSubmit={onSubmit} onCancel={onBack} />
    </div>
  );
}

export function Receipt({ title, lines, reference, onBack }: { title: string; lines: string[]; reference: string | null; onBack: () => void }) {
  return (
    <div className="grid gap-4">
      <FocusHeading>{title}</FocusHeading>
      <ul className="grid gap-1 text-sm text-foreground">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {reference ? <p className="text-sm break-all text-muted-foreground">History reference: {reference}</p> : null}
      <Button variant="secondary" className="justify-self-start" onClick={onBack}>
        Back to details
      </Button>
    </div>
  );
}

export function OutputStep({ data, onBack }: { data: Output; onBack: () => void }) {
  return (
    <div className="grid gap-5">
      <FocusHeading>{data.skill}</FocusHeading>
      <p className="text-sm text-muted-foreground">
        Made by {data.agent}, {moment(data.at)}. {data.version === null ? "The version was not recorded, so it is not known." : `Version ${data.version}.`} Read-only.
      </p>
      <OutputFields value={data.output} />
      <Button variant="secondary" className="justify-self-start" onClick={onBack}>
        Back to details
      </Button>
    </div>
  );
}

export function PanelSkeleton() {
  return (
    <div className="grid gap-4" aria-busy>
      <p role="status" className="sr-only">
        Loading.
      </p>
      {[0, 1, 2].map((key) => (
        <Skeleton key={key} className="h-20 w-full" />
      ))}
    </div>
  );
}
