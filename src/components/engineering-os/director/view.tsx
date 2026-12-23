"use client";

import Link from "next/link";
import { useRef, useState, type ReactNode, type RefObject } from "react";

import type { StepOutput } from "../../../../convex/engineeringOsDirector";
import type { EvidenceRef } from "../../../../convex/lib/engineeringOs/director/shapes";
import { ChevronDown } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { Trail } from "../library/back-link";
import { engagementPath } from "../engagements/words";
import { agentPath, planPath } from "../library/filters";
import { FocusHeading, Problem } from "../library/forms";
import { list, moment } from "../library/words";
import { Canvas } from "../present/parts";
import { Brief, StepResult } from "./brief";
import { ATTEMPT, STATUS, headline, lower, retryLabel, retryRefusal, stepBadge, units, why, type PlanView, type StepView } from "./words";

export type Act = { kind: "start" } | { kind: "retry"; step: string; attempt: number } | { kind: "pause" } | { kind: "resume" } | { kind: "cancel" };

function Attempts({ step }: { step: StepView }) {
  if (!step.attempts.length) return <p className="text-sm text-muted-foreground">It has not been tried yet.</p>;
  return (
    <ol className="grid gap-1.5 text-sm">
      {step.attempts.map((row) => (
        <li key={row.number} className="text-foreground tabular-nums">
          Attempt {row.number}: {ATTEMPT[row.state].toLowerCase()}, {row.charged === null ? `${units(row.cap)} held` : `${units(row.charged)} used`}, {moment(row.finishedAt ?? row.startedAt)}
          {row.code ? <span className="block text-[13px] text-muted-foreground">{why(row.code)}.</span> : null}
        </li>
      ))}
    </ol>
  );
}

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid gap-0.5 sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:gap-x-4">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="min-w-0 text-foreground">{children}</dd>
  </div>
);

/** One step: who does it and how it stands, and the rest when it is opened. */
function StepRow({ step, index, data, output, onOpen }: { step: StepView; index: number; data: PlanView; output: StepOutput | undefined; onOpen: (ref: EvidenceRef) => void }) {
  const badge = stepBadge(step);
  const named = (keys: string[], from: { key: string; title: string }[]) => list(keys.map((key) => from.find((row) => row.key === key)?.title ?? key));
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-start gap-3 rounded-lg px-1 py-3 hover:bg-(--shell-hover,var(--accent)) focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
          <span aria-hidden className="w-5 shrink-0 pt-px text-right text-sm text-muted-foreground tabular-nums">
            {index + 1}
          </span>
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-[15px] font-medium text-strong">{step.title}</span>
              {badge ? <StatusBadge {...badge} /> : null}
            </span>
            <span className="text-sm text-muted-foreground">
              {step.role}, up to {units(step.cap)} a try{step.dependsOn.length ? `. After ${list(step.dependsOn.map((key) => lower(data.steps.find((row) => row.key === key)?.title ?? key)))}` : ""}
            </span>
            {step.reason || step.blocker ? <span className="text-sm text-foreground">{why((step.reason ?? step.blocker)!)}.</span> : null}
          </span>
          <ChevronDown aria-hidden className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="grid gap-5 pt-1 pb-5 pl-9 pr-1">
          <dl className="grid gap-2.5 text-sm">
            <Fact label="Task">{step.task}</Fact>
            <Fact label="Skill">
              {step.skill}, version {step.version}
            </Fact>
            <Fact label="May read">{step.inputs.length ? named(step.inputs, data.sources) : "Only what the steps before it hand over"}</Fact>
            <Fact label="Hands back">{step.produces}</Fact>
            <Fact label="May cause">A draft inside this run, and nothing else</Fact>
            <Fact label="Approval">{step.approval === "none" ? "None. It sends and changes nothing" : "A person approves this exact step first"}</Fact>
          </dl>
          {output ? (
            <div className="grid gap-2">
              <h3 className="text-sm font-semibold text-strong">What it found</h3>
              <StepResult output={output} sources={data.sources} onOpen={onOpen} />
            </div>
          ) : null}
          {data.run ? (
            <div className="grid gap-2">
              <h3 className="text-sm font-semibold text-strong">Attempts</h3>
              <Attempts step={step} />
            </div>
          ) : null}
        </div>
      </details>
    </li>
  );
}

function Budget({ data }: { data: PlanView }) {
  const once = data.steps.reduce((sum, step) => sum + step.cap, 0);
  const rows: [string, string][] = data.run
    ? [["Used", units(data.run.charged)], ...(data.run.reserved ? [["Held by running steps", units(data.run.reserved)] as [string, string]] : []), ["Left", units(data.run.remaining)], ["Limit", units(data.ceiling)]]
    : [["One try at every step", units(once)], ["Limit", units(data.ceiling)]];
  return (
    <section className="grid gap-3">
      <h2 className="text-lg font-semibold text-strong">Budget</h2>
      <dl className="grid gap-1.5 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-foreground tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-muted-foreground">Pretend units. Nothing is charged.</p>
    </section>
  );
}

export type PlanViewProps = {
  data: PlanView;
  listHref: string;
  /** What is being done now, so its button cannot be pressed twice. */
  busy: Act["kind"] | null;
  problem: string | null;
  statusRef?: RefObject<HTMLParagraphElement | null>;
  onAct: (act: Act) => void;
  onOpen: (ref: EvidenceRef) => void;
  /** Drawn in place of the actions while the plan is being revised. */
  revising?: ReactNode;
  onRevise: () => void;
};

/** One plan: what is asked, what happens next, the brief once there is one, and every step behind it. */
export function PlanScreen({ data, listHref, busy, problem, statusRef, onAct, onOpen, revising, onRevise }: PlanViewProps) {
  const [ending, setEnding] = useState(false);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const status = data.run?.status ?? "proposed";
  const brief = data.outputs.find((row) => row.kind === "brief");
  const old = data.latest.id !== data.id;
  const press = (act: Act, label: string, variant: "primary" | "outline" | "destructive" = "primary") => (
    <Button key={`${act.kind}${"step" in act ? act.step : ""}`} variant={variant} loading={busy === act.kind} disabled={busy !== null} className="pointer-coarse:min-h-11" onClick={() => onAct(act)}>
      {label}
    </Button>
  );
  const open = data.can.retry.filter((row) => row.reason === null);
  const shut = data.can.retry.filter((row) => row.reason !== null);
  const reviseFirst = data.can.revise && ["blocked", "stale", "cancelled"].includes(status) ? "primary" : "outline";
  return (
    <Canvas wide className="gap-6">
      <div className="grid gap-3">
        <Trail listHref={listHref} parent={{ href: agentPath("director"), name: "Director" }} />
        <header className="grid gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="text-2xl font-semibold tracking-tight text-strong">Discovery call: {data.client.name}</h1>
            <StatusBadge label="Simulation" tone="warning" icon="idle" />
          </div>
          <p className="text-[15px] text-foreground">“{data.request}”</p>
          <p className="text-sm text-muted-foreground tabular-nums">
            Asked by {data.requestedBy}, {moment(data.createdAt)}. Plan version {data.revision}.
          </p>
          {data.engagement ? (
            <p className="text-sm text-foreground">
              Made for the engagement{" "}
              <Link href={engagementPath(data.engagement.id, "evidence")} className="rounded-sm font-medium underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring">
                {data.engagement.title}
              </Link>
              . It reads only what is linked there.
            </p>
          ) : null}
          {old ? (
            <p className="text-sm text-foreground">
              There is a newer version of this plan.{" "}
              <Link href={planPath(data.latest.id)} className="rounded-sm font-medium underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring">
                Open version {data.latest.revision}
              </Link>
            </p>
          ) : null}
        </header>
      </div>

      <section aria-label="Where it stands" className="grid gap-3 border-y border-border py-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <StatusBadge {...STATUS[status]} />
          <p ref={statusRef} role="status" tabIndex={-1} className="min-w-0 text-[15px] text-foreground outline-none">
            {headline(data)}
          </p>
        </div>
        {revising ?? (
          <>
            {shut.map((row) => (
              <p key={row.step} className="text-sm text-foreground">
                {data.steps.find((step) => step.key === row.step)!.title} cannot be tried again. {retryRefusal(data, row.reason!)}
              </p>
            ))}
            {data.run?.status === "partial" && open.length ? <p className="text-sm text-muted-foreground">Trying again uses up to {units(data.run.needed)} of the {data.run.remaining} left, the steps waiting on it included.</p> : null}
            {problem ? <Problem>{problem}</Problem> : null}
            {ending ? (
              <div className="grid max-w-xl gap-3">
                <FocusHeading className="text-base">Cancel this simulation?</FocusHeading>
                <p className="text-sm text-foreground">It cannot be started again. What is finished stays here to read.</p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="destructive" disabled={busy !== null} loading={busy === "cancel"} className="pointer-coarse:min-h-11" onClick={() => { setEnding(false); onAct({ kind: "cancel" }); }}>
                    Cancel the simulation
                  </Button>
                  <Button variant="ghost" className="pointer-coarse:min-h-11" onClick={() => { setEnding(false); requestAnimationFrame(() => cancelButton.current?.focus()); }}>
                    Keep it
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2 empty:hidden">
                {data.can.start?.ok ? press({ kind: "start" }, "Start the simulation") : null}
                {open.map((row) => press({ kind: "retry", step: row.step, attempt: row.attempt }, retryLabel(data.steps.find((step) => step.key === row.step)!)))}
                {data.can.resume ? press({ kind: "resume" }, "Resume") : null}
                {data.can.pause ? press({ kind: "pause" }, "Pause", "outline") : null}
                {data.can.revise ? (
                  <Button variant={reviseFirst} disabled={busy !== null} className="pointer-coarse:min-h-11" onClick={onRevise}>
                    Revise the plan
                  </Button>
                ) : null}
                {data.can.cancel ? (
                  <Button ref={cancelButton} variant="ghost" disabled={busy !== null} className="pointer-coarse:min-h-11" onClick={() => setEnding(true)}>
                    Cancel
                  </Button>
                ) : null}
              </div>
            )}
            {data.operator ? null : <p className="text-sm text-muted-foreground">You can read this. Starting or changing it takes an operator for this workspace.</p>}
          </>
        )}
      </section>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="grid min-w-0 content-start gap-9">
          {brief && brief.kind === "brief" ? (
            <section aria-labelledby="brief" className="grid gap-5">
              <h2 id="brief" className="text-xl font-semibold text-strong">
                Discovery brief
              </h2>
              <Brief value={brief.value} sources={data.sources} onOpen={onOpen} />
            </section>
          ) : null}
          <section aria-labelledby="steps" className="grid gap-2">
            <h2 id="steps" className="text-lg font-semibold text-strong">
              {data.run ? "Steps" : "Who does what"}
            </h2>
            <p className="text-sm text-muted-foreground">Pretend workers stand in for these roles. No agent is switched on by it.</p>
            <ol className="divide-y divide-border border-y border-border">
              {data.steps.map((step, index) => (
                <StepRow key={step.key} step={step} index={index} data={data} output={data.outputs.find((row) => row.step === step.key)} onOpen={onOpen} />
              ))}
            </ol>
          </section>
        </div>
        <div className="grid min-w-0 content-start gap-8">
          <Budget data={data} />
          <section className="grid gap-3">
            <h2 className="text-lg font-semibold text-strong">Sources</h2>
            <ul className="grid gap-1.5 text-sm">
              {data.sources.map((row) => (
                <li key={row.key}>
                  <button type="button" disabled={!row.parts.length} onClick={() => onOpen({ source: row.key, revision: row.revision, part: row.parts[0].id })} className="rounded-sm text-left text-foreground underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11">
                    {row.title}
                  </button>
                  {row.changed ? <span className="block text-[13px] text-warning">Changed since this plan was made</span> : null}
                </li>
              ))}
            </ul>
          </section>
          {data.rehearse ? <p className="text-sm text-muted-foreground">This one practises a failure: the first read of the reports fails on purpose.</p> : null}
        </div>
      </div>
    </Canvas>
  );
}
