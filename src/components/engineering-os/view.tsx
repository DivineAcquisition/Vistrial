import type { FunctionReturnType } from "convex/server";
import type { ReactNode } from "react";

import { AlertTriangle, Check } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Panel } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/ui/status-badge";
import type { Tone } from "@/components/ui/tone";
import type { api } from "../../../convex/_generated/api";
import { RolesPanel, type RoleList } from "./roles";

export type Overview = FunctionReturnType<typeof api.engineeringOs.overview>;
export type Example = Overview["examples"][number];

export type EngineeringOsState =
  | { kind: "loading" }
  | { kind: "denied" }
  | { kind: "unavailable" }
  | { kind: "ready"; data: Overview; /** Null while they load. */ roles: RoleList["roles"] | "failed" | null; saving: string | null; problem: string | null; onReview: (id: Example["id"]) => void };

const REPORT: Record<Example["reports"][number]["status"], { label: string; tone: Tone }> = {
  received: { label: "Received", tone: "good" },
  duplicate: { label: "Duplicate", tone: "neutral" },
  missingDeadline: { label: "Needs a date", tone: "warning" },
  approvalDenied: { label: "Approval denied", tone: "critical" },
};

const dollars = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid content-start gap-1">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-[15px] leading-snug text-foreground">{children}</dd>
    </div>
  );
}

function ExampleCard({ example, canReview, saving, problem, onReview }: { example: Example; canReview: boolean; saving: boolean; problem: string | null; onReview: () => void }) {
  const { inputs, review } = example;
  const saved = inputs.hoursNow - inputs.hoursTarget;
  const headingId = `example-${example.id}`;
  return (
    <Panel as="section" className="grid gap-6 p-5 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <h2 id={headingId} className="min-w-0 text-lg font-semibold text-strong">
          {example.clientName}
        </h2>
        <StatusBadge label={review ? "Reviewed" : "Not reviewed yet"} tone={review ? "good" : "warning"} icon={review ? "done" : "waiting"} />
      </header>

      <blockquote className="max-w-3xl border-l-2 border-border pl-4 text-[15px] leading-relaxed text-foreground">{example.statement}</blockquote>

      <dl className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <Fact label="Where the reports come from">{example.sourcePlatform === "unknown" ? "Unknown. The client has not confirmed it." : "Confirmed"}</Fact>
        <Fact label="Capacity target (estimate)">
          <span className="text-xl font-semibold text-strong tabular-nums">{dollars(example.capacityTargetCents)}</span> a year
          <span className="mt-1 block text-sm text-muted-foreground tabular-nums">
            {inputs.leads} people × {saved} hours × {dollars(inputs.rateCents)} × {inputs.weeksPerYear} weeks
          </span>
        </Fact>
        <Fact label="Savings achieved">Unverified. Nothing has been measured.</Fact>
      </dl>

      <div className="grid gap-2">
        <h3 className="text-sm font-medium text-strong">Reports in the example</h3>
        <ul className="divide-y divide-border border-y border-border">
          {example.reports.map((report) => (
            <li key={report.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-3">
              <span className="grid min-w-0 flex-1 basis-52 gap-0.5">
                <span className="text-[15px] text-foreground">{report.title}</span>
                <span className="text-sm text-muted-foreground">{report.note}</span>
              </span>
              <StatusBadge label={REPORT[report.status].label} tone={REPORT[report.status].tone} />
            </li>
          ))}
        </ul>
      </div>

      <footer className="flex flex-wrap items-center gap-x-4 gap-y-2" aria-live="polite">
        {review ? (
          <p className="flex items-center gap-2 text-sm text-foreground">
            <Check aria-hidden className="size-4 text-success" />
            Reviewed by {review.you ? "you" : review.by} on {new Date(review.at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
          </p>
        ) : canReview ? (
          <>
            <Button variant="primary" loading={saving} disabled={saving} aria-describedby={headingId} onClick={onReview}>
              Mark as reviewed
            </Button>
            <p className="text-sm text-muted-foreground">Changes this test record only.</p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">You can read this. A development operator marks it reviewed.</p>
        )}
        {problem ? (
          <p role="alert" className="flex basis-full items-center gap-2 text-sm text-destructive">
            <AlertTriangle aria-hidden className="size-4 shrink-0" />
            {problem}
          </p>
        ) : null}
      </footer>
    </Panel>
  );
}

/** The page in every state it can be in. Draws only what it is given, so a story can show each one. */
export function EngineeringOsView({ state }: { state: EngineeringOsState }) {
  if (state.kind === "denied") return <EmptyState kind="permission" title="Not found." detail="There is nothing here for this organization." />;
  if (state.kind === "unavailable") return <EmptyState kind="error" title="Engineering OS can't be reached." detail="The development backend is not answering. Nothing else is shown in its place. This page returns on its own when it answers." />;
  return (
    <div className="mx-auto grid w-full max-w-5xl gap-6">
      <header className="grid gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight text-strong">Engineering OS</h1>
          <StatusBadge label="Synthetic workspace" tone="warning" icon="idle" />
        </div>
        <p className="max-w-2xl text-[15px] leading-relaxed text-muted-foreground">Every person, client and figure on this page is invented. Nothing here is sent, charged or run.</p>
      </header>
      {state.kind === "loading" ? (
        <Panel className="grid gap-4 p-6" aria-busy>
          <p role="status" className="sr-only">
            Loading the example.
          </p>
          <Skeleton className="h-6 w-56" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-24 w-full" />
        </Panel>
      ) : (
        <>
          {state.data.examples.length ? (
            state.data.examples.map((example) => (
              <ExampleCard key={example.id} example={example} canReview={state.data.canReview} saving={state.saving === example.id} problem={state.problem} onReview={() => state.onReview(example.id)} />
            ))
          ) : (
            <EmptyState title="No example for you here" detail="You are not assigned to a client in this workspace. The reset command also leaves this page empty until the example is seeded again." />
          )}
          {state.roles === "failed" ? <p className="text-sm text-muted-foreground">The roles could not be loaded. Reload the page to try again.</p> : state.roles ? <RolesPanel roles={state.roles} /> : null}
        </>
      )}
    </div>
  );
}
