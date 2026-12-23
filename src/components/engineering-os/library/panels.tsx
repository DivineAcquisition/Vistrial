"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/ui/status-badge";
import { Timeline } from "../present/parts";
import { agentPath, resultPath, skillPath } from "./filters";
import { Blockers, DecisionForm, FocusHeading } from "./forms";
import { APPROVAL, APPROVAL_SHORT, FILING, HANDLER, READY, STATE, TESTS, WORK, list, moment, plural, reasonWords, type AgentDetail, type Preview, type SkillDetail, type State, type Work } from "./words";

/** What a panel can turn into. Each replaces the last and has a way back. */
export type Step =
  | { kind: "detail" }
  | { kind: "change"; to: State }
  | { kind: "review" }
  | { kind: "endUse"; roleId: string; name: string; skillSlug: string; version: number; skill: string }
  | { kind: "start"; targetId: string; target: string; intent: "share" | "transfer" }
  | { kind: "receipt"; title: string; lines: string[]; reference: string | null };

const MOVE: Record<State, string> = { available: "Make available", experimental: "Open for simulation", active: "Make active", archived: "Archive", deprecated: "Deprecate" };
export const moveLabel = (from: State, to: State) => (to === "available" && (from === "archived" || from === "deprecated") ? "Restore" : MOVE[to]);

function Block({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-strong">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const None = ({ children }: { children: ReactNode }) => <p className="text-sm text-muted-foreground">{children}</p>;
const Sub = ({ children }: { children: ReactNode }) => <h3 className="text-[13px] font-medium text-muted-foreground">{children}</h3>;
const textLink = "rounded-sm font-medium text-foreground underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring";

const versionWords = (row: Work) => (row.version === null ? "version not recorded" : `version ${row.version}`);

/** Actual work, newest first. The first few, then the rest when asked for. */
function WorkList({ work, showAgent }: { work: Work[]; showAgent?: boolean }) {
  const item = (row: Work) => (
    <li key={row.id} className="grid gap-x-6 gap-y-1 py-2.5 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <span className="grid min-w-0 gap-0.5">
        {row.hasOutput ? (
          <Link href={resultPath(row.id)} className={`${textLink} justify-self-start`}>
            {row.skill}
          </Link>
        ) : (
          <span className="text-foreground">{row.skill}</span>
        )}
        <span className="text-[13px] text-muted-foreground tabular-nums">
          {showAgent ? `${row.agent}, ` : ""}
          {row.client}, {moment(row.at)}, {versionWords(row)}
        </span>
        {row.keptAsHistory ? <span className="text-[13px] text-muted-foreground">Finished after it was stopped. Kept as history only.</span> : null}
        {FILING[row.filing] ? <span className="text-[13px] text-muted-foreground">{FILING[row.filing]}.</span> : null}
        {row.reason ? <span className="text-[13px] text-muted-foreground">{reasonWords(row.reason)}.</span> : null}
      </span>
      <StatusBadge {...WORK[row.status]} />
    </li>
  );
  const [first, rest] = [work.slice(0, 5), work.slice(5)];
  return (
    <>
      <ul className="divide-y divide-border border-y border-border">{first.map(item)}</ul>
      {rest.length ? (
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center text-sm font-medium text-foreground underline underline-offset-4 group-open:hidden focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">Show {rest.length} more</summary>
          <ul className="divide-y divide-border border-b border-border">{rest.map(item)}</ul>
        </details>
      ) : null}
    </>
  );
}

/** Why someone who may look may not change anything, said once. */
const READER_WORDS = "You can look at everything here. Changing it takes an operator for this workspace.";

function Controls({ state, moves, operator, onStep, children }: { state: State; moves: AgentDetail["moves"]; operator: boolean; onStep: (step: Step) => void; children?: ReactNode }) {
  return (
    <Block title="Controls">
      {children}
      <div className="grid gap-2.5">
        <Sub>State</Sub>
        {operator ? (
          <ul className="grid gap-3">
            {moves.map((row) => (
              <li key={row.to} className="grid gap-1.5">
                <Button size="sm" variant="outline" className="justify-self-start pointer-coarse:min-h-11" disabled={row.blockers.length > 0} onClick={() => onStep({ kind: "change", to: row.to })}>
                  {moveLabel(state, row.to)}
                </Button>
                {row.blockers.length ? <Blockers items={row.blockers} /> : <None>{STATE[row.to].means}</None>}
              </li>
            ))}
          </ul>
        ) : (
          <None>{READER_WORDS}</None>
        )}
      </div>
    </Block>
  );
}

function History({ events }: { events: AgentDetail["events"] }) {
  return (
    <Block title="History">
      <Timeline empty="Nobody has changed it." events={events.map((row) => ({ id: row.id, at: row.at, what: row.summary, by: row.by, why: row.reason }))} />
    </Block>
  );
}

/** Reads as one column in the side panel, and as page plus controls when it has the room. */
function TwoColumns({ page, main, side }: { page: boolean; main: ReactNode; side: ReactNode }) {
  return (
    <div className={page ? "grid gap-10 lg:grid-cols-[minmax(0,1fr)_19rem]" : "grid gap-8"}>
      <div className="grid min-w-0 content-start gap-8">{main}</div>
      <div className="grid min-w-0 content-start gap-8">{side}</div>
    </div>
  );
}

const USE: Record<AgentDetail["skills"][number]["use"], string> = { on: "Allowed here", off: "Its use was ended", proposed: "Proposed. May not run it", notBuilt: "Not built", product: "Runs in your own organizations" };

/** What to do next, in one line, and the one button for it when there is one. */
function nextFor(data: AgentDetail): string {
  if (data.state === "archived") return data.operator ? "It is archived, so it starts nothing new. Restore it from Controls." : "It is archived, so it starts nothing new. Its results stay here.";
  if (data.state === "deprecated") return `It is not for new use.${data.guidance ? ` Use instead: ${data.guidance}` : ""}`;
  if (data.reviewPending) return data.operator ? "It was restored and needs a review before it can be active again." : "It was restored and waits for a review.";
  if (data.simulates) return "It prepares discovery calls, as a simulation. Nothing of it runs for real, and it is switched on nowhere.";
  if (data.plannedFor && data.readiness === "none") return `Nothing of its own is built yet. It is planned for phase ${data.plannedFor}. When it is, it will need: ${data.needs.replace(/^./, (letter) => letter.toLowerCase())}`;
  if (data.runnable) return data.operator ? "It can run its example in this workspace." : "Its example can be run here by an operator.";
  return data.home ? "Its real work happens in your own organizations. Nothing runs here." : "It is allowed nothing here.";
}

/**
 * Any agent, from what the registry and this workspace hold about it. One layout for all of them: what differs is the
 * data. `page` is the full page; without it, the same things in the side panel.
 */
export function AgentPanel({ data, page = false, lead, onStep, onRun }: { data: AgentDetail; page?: boolean; /** What this agent alone has, first. */ lead?: ReactNode; onStep: (step: Step) => void; onRun: (skillSlug: string, version: number) => void }) {
  const open = data.work.filter((row) => row.status === "queued" || row.status === "running");
  const past = data.work.filter((row) => !open.includes(row));
  const last = past.find((row) => row.hasOutput);
  const example = data.skills.find((row) => row.runnable);
  const skillRows = (rows: AgentDetail["skills"]) => (
    <ul className="divide-y divide-border border-y border-border">
      {rows.map((row) => (
        <li key={row.key} className="grid gap-x-6 gap-y-0.5 py-2.5 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-baseline">
          <span className="min-w-0">
            <Link href={skillPath(row.key)} className={textLink}>
              {row.name}
            </Link>{" "}
            <span className="text-muted-foreground tabular-nums">version {row.version}</span>
            {row.owns ? null : <span className="text-muted-foreground">, owned by {row.owner}</span>}
            <span className="block text-[13px] text-muted-foreground">
              {[row.tools ? `Needs ${plural(row.tools, "tool")}` : "Needs no tools", APPROVAL_SHORT[row.approval]].filter(Boolean).join(". ")}
            </span>
          </span>
          <span className="text-foreground">{USE[row.use]}</span>
        </li>
      ))}
    </ul>
  );
  const [owned, others] = [data.skills.filter((row) => row.owns), data.skills.filter((row) => !row.owns)];
  const inUse = data.skills.filter((row) => row.use === "on");
  return (
    <TwoColumns
      page={page}
      main={
        <>
          {lead}
          <Block title={open.length ? "Working on" : "Latest result"}>
            {open.length ? (
              <WorkList work={open} />
            ) : last ? (
              <p className="grid gap-0.5">
                <Link href={resultPath(last.id)} className={`${textLink} justify-self-start text-[15px]`}>
                  {last.skill}
                </Link>
                <span className="text-sm text-muted-foreground tabular-nums">
                  For {last.client}, {moment(last.at)}, {versionWords(last)}
                </span>
              </p>
            ) : (
              <None>It has made nothing in this workspace.</None>
            )}
            <p className="text-[15px] text-foreground">{nextFor(data)}</p>
            <div className="flex flex-wrap gap-2 empty:hidden">
              {data.operator && example ? (
                <Button variant="primary" className="pointer-coarse:min-h-11" onClick={() => onRun(example.slug, example.version)}>
                  Run the example
                </Button>
              ) : null}
              {data.reviewPending && data.operator && data.state === "available" ? (
                <Button variant="primary" className="pointer-coarse:min-h-11" onClick={() => onStep({ kind: "review" })}>
                  Review the restore
                </Button>
              ) : null}
              {data.home ? (
                <Button variant="ghost" className="pointer-coarse:min-h-11" render={<Link href={`/app/agents/${data.home}`} />}>
                  Open {data.name}&apos;s own pages
                </Button>
              ) : null}
            </div>
          </Block>
          <Block title="What it can do">
            <p className="text-sm text-foreground">
              Hands back: {data.handsBack} {data.limits}
            </p>
            {owned.length ? skillRows(owned) : <None>It owns no skills.</None>}
            {others.length ? (
              <>
                <Sub>Skills of other agents</Sub>
                {skillRows(others)}
              </>
            ) : null}
            {data.dependents.length ? <p className="text-sm text-foreground">{data.dependents.map((row) => `${row.name} uses its ${row.skill}`).join(". ")}. They keep working if this agent is archived.</p> : null}
          </Block>
          <Block title="Recent work">{past.length ? <WorkList work={past} /> : <None>It has done nothing here.</None>}</Block>
        </>
      }
      side={
        <>
          <Controls state={data.state} moves={data.moves} operator={data.operator} onStep={onStep}>
            <div className="grid gap-2">
              <Sub>Permissions</Sub>
              {inUse.length ? (
                <ul className="grid gap-1.5 text-sm">
                  {inUse.map((row) => (
                    <li key={row.key} className="flex flex-wrap items-center justify-between gap-2 text-foreground">
                      {row.name}
                      {data.operator ? (
                        <Button size="sm" variant="ghost" aria-label={`End its use of ${row.name}`} onClick={() => onStep({ kind: "endUse", roleId: data.id, name: data.name, skillSlug: row.slug, version: row.version, skill: row.name })}>
                          End its use
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <None>It may run nothing in this workspace.</None>
              )}
            </div>
            <div className="grid gap-2">
              <Sub>Schedules</Sub>
              {data.triggers.length ? (
                <ul className="grid gap-2 text-sm">
                  {data.triggers.map((row) => (
                    <li key={row.id} className="grid gap-0.5">
                      <span className="flex flex-wrap items-center justify-between gap-2 text-foreground">
                        {row.name}
                        <StatusBadge label={row.state === "active" ? "On" : "Paused"} tone={row.state === "active" ? "good" : "neutral"} icon={row.state === "active" ? "done" : "stopped"} />
                      </span>
                      <span className="text-[13px] text-muted-foreground">{row.state === "active" ? `Due ${moment(row.nextAt)}, when someone runs it by hand` : row.reason ? `${reasonWords(row.reason)}.` : "It does not start by itself again."}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <None>None.</None>
              )}
            </div>
          </Controls>
          <History events={data.events} />
        </>
      }
    />
  );
}

export function SkillPanel({ data, page = false, onStep }: { data: SkillDetail; page?: boolean; onStep: (step: Step) => void }) {
  const candidates = data.targets.filter((row) => row.double || row.share.length === 0 || row.transfer.length === 0);
  const refused = data.targets.filter((row) => !candidates.includes(row));
  const facts: [string, ReactNode][] = [
    ["Owner", <Link key="owner" href={agentPath(data.owner.id)} className={textLink}>{data.owner.name}</Link>],
    ["Code", data.builtIn ? `Not built. Planned for phase ${data.builtIn}` : HANDLER[data.handler]],
    ["Tools", data.tools === 0 ? "None" : data.toolNames.length ? data.toolNames.join(", ") : plural(data.tools, "tool")],
    ["Approval", APPROVAL[data.approval]],
    ["Checks", TESTS[data.tests].label],
  ];
  return (
    <TwoColumns
      page={page}
      main={
        <>
          <Block title="About it">
            {data.guidance ? <p className="text-[15px] text-foreground">Use instead: {data.guidance}</p> : null}
            <dl className="grid gap-x-8 gap-y-2.5 text-sm sm:grid-cols-[7rem_minmax(0,1fr)]">
              {facts.map(([label, value]) => (
                <div key={label} className="contents max-sm:grid max-sm:gap-0.5">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="min-w-0 break-words text-foreground">{value}</dd>
                </div>
              ))}
            </dl>
            {data.reviewPending && data.operator && data.state === "available" ? (
              <Button variant="primary" className="justify-self-start" onClick={() => onStep({ kind: "review" })}>
                Review the restore
              </Button>
            ) : null}
          </Block>
          <Block title={`Who may use version ${data.version}`}>
            {data.uses.length ? (
              <ul className="divide-y divide-border border-y border-border text-sm">
                {data.uses.map((row) => (
                  <li key={row.roleId} className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-1.5">
                    <span className="text-foreground">
                      <Link href={agentPath(row.roleId)} className={textLink}>
                        {row.name}
                      </Link>
                      {row.owner ? <span className="text-muted-foreground">, its owner</span> : null}
                    </span>
                    {row.on ? (
                      data.operator ? (
                        <Button size="sm" variant="ghost" aria-label={`End ${row.name}'s use`} onClick={() => onStep({ kind: "endUse", roleId: row.roleId, name: row.name, skillSlug: data.slug, version: data.version, skill: data.name })}>
                          End its use
                        </Button>
                      ) : (
                        <span className="text-muted-foreground">Allowed here</span>
                      )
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
              <p className="text-sm text-foreground">
                Share keeps {data.owner.name} as the owner. Transfer makes the other agent the owner, and {data.owner.name} can still use it. Either way both are compared first.
              </p>
              <ul className="grid gap-4">
                {candidates.map((row) => (
                  <li key={row.id} className="grid gap-1.5 text-sm">
                    <span className="text-foreground">
                      {row.name}
                      {row.double ? <span className="text-muted-foreground"> (test double)</span> : null}
                    </span>
                    <span className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" className="pointer-coarse:min-h-11" disabled={row.share.length > 0} aria-label={`Share version with ${row.name}`} onClick={() => onStep({ kind: "start", targetId: row.id, target: row.name, intent: "share" })}>
                        Share version
                      </Button>
                      <Button size="sm" variant="outline" className="pointer-coarse:min-h-11" disabled={row.transfer.length > 0} aria-label={`Transfer ownership to ${row.name}`} onClick={() => onStep({ kind: "start", targetId: row.id, target: row.name, intent: "transfer" })}>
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
          <Block title="Runs">{data.work.length ? <WorkList work={data.work} showAgent /> : <None>{data.handler === "product" ? "Its real runs are in your own organizations. None happen here." : "None."}</None>}</Block>
        </>
      }
      side={
        <>
          <Controls state={data.state} moves={data.moves} operator={data.operator} onStep={onStep} />
          <History events={data.events} />
        </>
      }
    />
  );
}

/** Who or what this is, and where it stands. The same for the panel and the page. */
export function ItemHeader({ data }: { data: AgentDetail | SkillDetail }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <StatusBadge {...STATE[data.state]} />
      {data.reviewPending ? <StatusBadge label="To be reviewed" tone="warning" icon="waiting" /> : null}
      <span className="text-sm text-muted-foreground">{"readiness" in data ? READY[data.readiness] : HANDLER[data.handler]}</span>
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
