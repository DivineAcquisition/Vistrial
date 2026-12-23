"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { NavTabs } from "@/components/ui/tabs";
import { Blockers } from "../library/forms";
import { planPath } from "../library/filters";
import { moment, plural } from "../library/words";
import { Canvas } from "../present/parts";
import { CRITERION, DISCLOSURE, FLAG, GROUPS, STAGE, VIEW, VIEWS, clientPath, dollars, due, engagementPath, moveWords, nextTask, why, type Criterion, type Engagement, type LinkRow, type Milestone, type Stage, type View } from "./words";

/** What the side panel can be asked to hold. */
export type Panel =
  | { kind: "edit" | "price" | "pick" | "file" | "prepare" | "ask" | "preview" }
  | { kind: "move"; to: Stage }
  | { kind: "link" | "unlink" | "blocker" | "clear" | "accept" | "reopen"; id: string }
  | { kind: "milestone"; id?: string }
  | { kind: "criterion"; id: string; key: string; result: "met" | "rejected" }
  | { kind: "disclosure"; id: string; to: "approved" | "declined" | "withdrawn" };
type Open = (panel: Panel) => void;

const link = "rounded-sm font-medium text-foreground underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11 pointer-coarse:inline-flex pointer-coarse:items-center";
const None = ({ children }: { children: ReactNode }) => <p className="text-sm text-muted-foreground">{children}</p>;

function Block({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="grid min-w-0 content-start gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-strong">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid min-w-0 content-start gap-0.5">
    <dt className="text-[13px] text-muted-foreground">{label}</dt>
    <dd className="text-[15px] break-words text-foreground">{children}</dd>
  </div>
);
const Do = ({ children, onClick, variant = "outline", name }: { children: ReactNode; onClick: () => void; variant?: "primary" | "outline" | "ghost" | "destructive"; name?: string }) => (
  <Button size="sm" variant={variant} aria-label={name} className="pointer-coarse:min-h-11" onClick={onClick}>
    {children}
  </Button>
);

/** Its place, its client and its name stay together at the top of every view, with what was agreed, who owns it and what is next. */
export function EngagementView({ data, view, latest, timeline, onOpen }: { data: Engagement; view: View; /** The newest event, for the overview. */ latest: ReactNode; timeline: ReactNode; onOpen: Open }) {
  const task = nextTask(data);
  return (
    <Canvas wide className="gap-6">
      <div className="grid gap-3">
        <nav aria-label="Breadcrumb">
          <ol className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
            <li>
              <Link href={clientPath(data.client.id)} className="rounded-sm hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center">
                Engagements
              </Link>
            </li>
            <li aria-hidden>/</li>
            <li>{data.client.name}</li>
          </ol>
        </nav>
        <header className="grid gap-1.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="min-w-0 text-2xl font-semibold tracking-tight break-words text-strong">{data.title}</h1>
            <StatusBadge {...STAGE[data.stage]} />
          </div>
          <p className="text-[15px] text-muted-foreground">
            For {data.client.name}, {data.client.second}
          </p>
        </header>
        <dl className="grid gap-x-8 gap-y-3 border-y border-border py-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,2fr)]">
          <Fact label="What we agreed to pursue">{data.objective}</Fact>
          <Fact label="Owner">{data.owner.name}</Fact>
          <Fact label="Next decision">{data.nextDecision}</Fact>
        </dl>
        {data.closed ? <p className="text-sm text-foreground">{why(data.closed)}</p> : null}
        {task ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button variant="primary" className="pointer-coarse:min-h-11" render={<Link href={engagementPath(data.id, task.to)} />}>
              {task.label}
            </Button>
            <p className="text-sm text-muted-foreground">{task.detail}</p>
          </div>
        ) : null}
        <NavTabs label="Views of this engagement" activeHref={engagementPath(data.id, view)} items={VIEWS.map((item) => ({ href: engagementPath(data.id, item), label: VIEW[item] }))} className="justify-self-start" />
      </div>
      {view === "overview" ? <Overview data={data} latest={latest} onOpen={onOpen} /> : view === "evidence" ? <EvidenceView data={data} onOpen={onOpen} /> : view === "delivery" ? <Delivery data={data} onOpen={onOpen} /> : timeline}
    </Canvas>
  );
}

function Overview({ data, latest, onOpen }: { data: Engagement; latest: ReactNode; onOpen: Open }) {
  const change = data.operator && !data.closed;
  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_19rem]">
      <div className="grid min-w-0 content-start gap-9">
        <Block title="Next milestone">
          {data.next ? (
            <div className="grid gap-3">
              <p className="text-[15px] text-foreground">
                <Link href={engagementPath(data.id, "delivery")} className={link}>
                  {data.next.title}
                </Link>
                . {data.next.due ? `Due ${due(data.next.due)}` : "No date yet"}. {data.next.owner} owns it.
              </p>
              {data.next.blocker ? <Blockers items={[`${data.next.blocker.reason} ${data.next.blocker.owner} can clear it.`]} /> : <p className="text-sm text-muted-foreground">Nothing is marked as holding it up.</p>}
            </div>
          ) : (
            <None>{data.milestones.length ? "Every milestone is accepted." : "There are no milestones yet."}</None>
          )}
        </Block>
        <Block title="Latest">{latest}</Block>
      </div>
      <div className="grid min-w-0 content-start gap-8">
        <Block title="Details">
          <dl className="grid gap-3">
            <Fact label="Target date">{due(data.targetDate)}</Fact>
            <Fact label="Evidence">{data.links.length ? plural(data.links.length, "record") : "None linked yet"}</Fact>
            <Fact label="Client can see">{plural(data.disclosures.filter((row) => row.state === "approved").length, "approved line")}</Fact>
          </dl>
          {change ? <div className="flex flex-wrap gap-2">{<Do onClick={() => onOpen({ kind: "edit" })}>Change the details</Do>}</div> : null}
        </Block>
        {data.operator ? (
          <Block title="Price">
            {data.pricing ? (
              <dl className="grid gap-1.5 text-sm">
                {[["Price", dollars(data.pricing.priceCents)], ["Direct costs", dollars(data.pricing.directCostCents)]].map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="text-foreground tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <None>None has been approved.</None>
            )}
            {data.pricing ? <None>Approved inside the team by {data.pricing.by}. The client never sees the costs, and sees the price only if that is approved apart.</None> : null}
            {change ? <div><Do onClick={() => onOpen({ kind: "price" })}>{data.pricing ? "Change the price" : "Approve a price"}</Do></div> : null}
          </Block>
        ) : null}
        {data.stages.length ? (
          <Block title="Stage">
            <ul className="grid gap-3">
              {data.stages.map((row) => (
                <li key={row.to} className="grid justify-items-start gap-1.5">
                  <Button size="sm" variant="outline" className="pointer-coarse:min-h-11" disabled={row.stop !== null} onClick={() => onOpen({ kind: "move", to: row.to })}>
                    {moveWords(data.stage, row.to)}
                  </Button>
                  {row.stop ? <p className="text-sm text-foreground">{why(row.stop)}</p> : null}
                </li>
              ))}
            </ul>
          </Block>
        ) : null}
        {data.operator ? null : <None>You can read this. Changing it takes an operator for this workspace.</None>}
      </div>
    </div>
  );
}

function EvidenceRow({ row, onOpen }: { row: LinkRow; onOpen: Open }) {
  return (
    <li className="grid gap-x-6 gap-y-1 py-2.5 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <span className="grid min-w-0 gap-0.5">
        {row.readable ? (
          <button type="button" onClick={() => onOpen({ kind: "link", id: row.id })} className={`${link} justify-self-start text-left break-words`}>
            {row.title}
          </button>
        ) : (
          <span className="text-foreground">{row.title}</span>
        )}
        <span className="text-[13px] text-muted-foreground">
          {[row.detail, row.version ? `version ${row.version}` : null].filter(Boolean).join(", ")}
        </span>
        {row.newer ? <span className="text-[13px] text-foreground">There is a newer version, {row.newer}. This link stays on {row.version}.</span> : null}
      </span>
      {row.flag ? <StatusBadge {...FLAG[row.flag]} /> : null}
    </li>
  );
}

function EvidenceView({ data, onOpen }: { data: Engagement; onOpen: Open }) {
  const change = data.operator && !data.closed;
  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="grid min-w-0 content-start gap-8">
        <div className="grid gap-3">
          <None>Everything here is for your team. The client sees only what is approved under “For the client”.</None>
          {change ? (
            <div className="flex flex-wrap gap-2">
              <Do onClick={() => onOpen({ kind: "pick" })}>Link a record</Do>
              <Do onClick={() => onOpen({ kind: "file" })}>Add a file</Do>
              <Do onClick={() => onOpen({ kind: "prepare" })}>Prepare a discovery call</Do>
            </div>
          ) : null}
        </div>
        {data.links.length ? null : <None>Nothing is linked yet.</None>}
        {GROUPS.map((group) => {
          const rows = data.links.filter((row) => group.kinds.includes(row.kind));
          return rows.length ? (
            <Block key={group.title} title={group.title}>
              <ul className="divide-y divide-border border-y border-border">
                {rows.map((row) => (
                  <EvidenceRow key={row.id} row={row} onOpen={onOpen} />
                ))}
              </ul>
            </Block>
          ) : null;
        })}
        {data.plans.length ? (
          <Block title="Plans made here">
            <ul className="grid gap-1.5 text-sm">
              {data.plans.map((row) => (
                <li key={row.id}>
                  <Link href={planPath(row.id)} className={link}>
                    Discovery call, version {row.revision}
                  </Link>
                  <span className="text-muted-foreground">, {moment(row.at)}</span>
                </li>
              ))}
            </ul>
          </Block>
        ) : null}
      </div>
      <Block title="For the client">
        <None>Nothing is shared from here. This is what could be shown, once each line is approved.</None>
        <div className="flex flex-wrap gap-2">
          <Do variant="outline" onClick={() => onOpen({ kind: "preview" })}>Preview what they see</Do>
          {change ? <Do onClick={() => onOpen({ kind: "ask" })}>Write a line</Do> : null}
        </div>
        {data.disclosures.length ? (
          <ul className="divide-y divide-border border-y border-border">
            {[...data.disclosures].reverse().map((row) => (
              <li key={row.id} className="grid gap-1.5 py-3 text-sm">
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-strong">{row.name}</span>
                  <StatusBadge {...DISCLOSURE[row.state]} />
                </span>
                <span className="text-foreground">{row.words}</span>
                <span className="text-[13px] text-muted-foreground">
                  {row.by}, {moment(row.at)}
                </span>
                {data.operator ? (
                  <span className="flex flex-wrap gap-2 empty:hidden">
                    {row.state === "waiting" && change ? (
                      <>
                        <Do name={`Approve the line about ${row.name}`} onClick={() => onOpen({ kind: "disclosure", id: row.id, to: "approved" })}>Approve</Do>
                        <Do variant="ghost" name={`Do not approve the line about ${row.name}`} onClick={() => onOpen({ kind: "disclosure", id: row.id, to: "declined" })}>Do not approve</Do>
                      </>
                    ) : null}
                    {row.state === "approved" || row.state === "outOfDate" ? <Do variant="ghost" name={`Withdraw the line about ${row.name}`} onClick={() => onOpen({ kind: "disclosure", id: row.id, to: "withdrawn" })}>Withdraw</Do> : null}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <None>No line has been written.</None>
        )}
      </Block>
    </div>
  );
}

function CriterionRow({ item, milestone, data, onOpen }: { item: Criterion; milestone: Milestone; data: Engagement; onOpen: Open }) {
  const judge = data.operator && !data.closed && milestone.status === "open";
  return (
    <li className="grid gap-1.5 py-3 text-sm">
      <span className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <span className="min-w-0 flex-1 text-[15px] text-foreground">
          {item.condition}
          {item.required ? "" : " (optional)"}
        </span>
        <StatusBadge {...CRITERION[item.state]} />
      </span>
      {item.evidence.length ? (
        <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-[13px]">
          {item.evidence.map((id) => {
            const found = data.links.find((row) => row.id === id);
            return found?.readable ? (
              <button key={id} type="button" onClick={() => onOpen({ kind: "link", id })} className="rounded-sm text-left text-muted-foreground underline underline-offset-4 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11">
                <span className="sr-only">Evidence: </span>
                {found.title}
              </button>
            ) : (
              <span key={id} className="text-muted-foreground">Evidence no longer linked</span>
            );
          })}
        </span>
      ) : null}
      {item.stop ? <span className="text-foreground">{why(item.stop)}</span> : null}
      {item.review ? (
        <span className="text-[13px] text-muted-foreground">
          {item.review.result === "met" ? "Met" : "Needs work"}, {item.review.by}, {moment(item.review.at)}: {item.review.note}
          {item.state === "stale" ? " Something has changed since, so it no longer counts." : ""}
        </span>
      ) : null}
      {judge ? (
        <span className="flex flex-wrap gap-2">
          {item.stop === null && item.state !== "met" ? <Do name={`Mark as met: ${item.condition}`} onClick={() => onOpen({ kind: "criterion", id: milestone.id, key: item.key, result: "met" })}>It is met</Do> : null}
          <Do variant="ghost" name={`Needs work: ${item.condition}`} onClick={() => onOpen({ kind: "criterion", id: milestone.id, key: item.key, result: "rejected" })}>It needs work</Do>
        </span>
      ) : null}
    </li>
  );
}

function MilestoneCard({ row, data, onOpen }: { row: Milestone; data: Engagement; onOpen: Open }) {
  const change = data.operator && !data.closed;
  const open = row.status === "open";
  return (
    <section aria-labelledby={`milestone-${row.id}`} className="grid gap-4 border-t border-border pt-5">
      <div className="grid gap-1.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 id={`milestone-${row.id}`} className="text-base font-semibold break-words text-strong">{row.title}</h3>
          <StatusBadge {...(open ? (row.blocker ? { label: "Held up", tone: "critical" as const, icon: "stopped" as const } : { label: "Open", tone: "neutral" as const, icon: "waiting" as const }) : { label: "Accepted by the team", tone: "good" as const, icon: "done" as const })} />
        </div>
        <p className="text-[15px] text-foreground">{row.deliverable}</p>
        <p className="text-sm text-muted-foreground">
          {row.owner.name} owns it. {row.due ? `Due ${due(row.due)}.` : "No date yet."}
          {row.dependsOn.length ? ` Waits for ${row.dependsOn.map((item) => item.title).join(", ")}.` : ""}
        </p>
      </div>
      {row.blocker ? <Blockers items={[`${row.blocker.reason} ${row.blocker.owner.name} can clear it. Held up since ${moment(row.blocker.since)}.`]} /> : null}
      <div>
        <h4 className="text-[13px] font-medium text-muted-foreground">What has to be true</h4>
        <ol className="divide-y divide-border">
          {row.criteria.map((item) => (
            <CriterionRow key={item.key} item={item} milestone={row} data={data} onOpen={onOpen} />
          ))}
        </ol>
      </div>
      {open && row.stops.length ? (
        <div className="grid gap-1.5">
          <h4 className="text-[13px] font-medium text-muted-foreground">Before it can be accepted</h4>
          <ul className="grid gap-1 text-sm text-foreground">
            {row.stops.map((stop) => (
              <li key={stop}>{why(stop)}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {change ? (
        <div className="flex flex-wrap gap-2">
          {open && !row.stops.length ? <Do variant="primary" onClick={() => onOpen({ kind: "accept", id: row.id })}>Accept the milestone</Do> : null}
          {open ? <Do onClick={() => onOpen({ kind: "milestone", id: row.id })} name={`Change ${row.title}`}>Change it</Do> : null}
          {open ? row.blocker ? <Do onClick={() => onOpen({ kind: "clear", id: row.id })}>It is no longer held up</Do> : <Do onClick={() => onOpen({ kind: "blocker", id: row.id })}>Something is in the way</Do> : null}
          {open ? null : <Do onClick={() => onOpen({ kind: "reopen", id: row.id })}>Open it again</Do>}
        </div>
      ) : null}
      {row.acceptances.length ? (
        <details className="group">
          <summary className="cursor-pointer rounded-sm text-sm font-medium text-foreground underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring">Accepted {plural(row.acceptances.length, "time")}</summary>
          <ul className="grid gap-3 pt-3 text-sm text-foreground">
            {row.acceptances.map((item) => (
              <li key={item.at} className="grid gap-1">
                Accepted by {item.by}, {moment(item.at)}.{item.reopened ? ` Opened again by ${item.reopened.by}, ${moment(item.reopened.at)}: ${item.reopened.reason}` : ""}
                <ul className="grid gap-0.5 text-[13px] text-muted-foreground">
                  {item.criteria.map((one) => (
                    <li key={one.condition}>
                      {one.condition} {one.by}: {one.note}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

function Delivery({ data, onOpen }: { data: Engagement; onOpen: Open }) {
  return (
    <div className="grid max-w-3xl gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-strong">Milestones</h2>
        {data.operator && !data.closed ? <Do onClick={() => onOpen({ kind: "milestone" })}>Add a milestone</Do> : null}
      </div>
      <None>Accepting a milestone is your team&apos;s decision. It sends nothing, and the client has not accepted anything by it.</None>
      {data.milestones.length ? data.milestones.map((row) => <MilestoneCard key={row.id} row={row} data={data} onOpen={onOpen} />) : <None>There are none yet.</None>}
    </div>
  );
}

