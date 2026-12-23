import type { Id } from "../../../../../convex/_generated/dataModel";
import { discoveryPlanner } from "../../../../../convex/lib/engineeringOs/director/planner";
import type { Source } from "../../../../../convex/lib/engineeringOs/director/shapes";
import { workerFor } from "../../../../../convex/lib/engineeringOs/director/simulation";
import { FIXTURES } from "../../../../../convex/lib/engineeringOs/fixtures";
import type { StepOutput } from "../../../../../convex/engineeringOsDirector";
import type { Desk, EvidenceView, PlanView, StepView } from "@/components/engineering-os/director/words";

const AT = Date.UTC(2026, 11, 23, 15);
const id = <T extends "engineeringOsPlans" | "clients">(value: string) => value as Id<T>;
const SOURCES: Source[] = FIXTURES.meridian.sources.map((row) => ({ ...row, revision: 1 }));
const ROLE: Record<string, string> = { analyst: "Analyst", "sales-conversion": "Dealmaker", director: "Director" };

export type DirectorState = "proposed" | "running" | "partial" | "budget" | "paused" | "stale" | "blocked" | "cancelled" | "complete" | "reader";

export const storyDesk = (plans = true, twins = false): Desk => ({
  operator: true,
  clients: [{ id: id("a"), name: FIXTURES.meridian.clientName, addedAt: AT, sources: 7 }, ...(twins ? [{ id: id<"clients">("b"), name: FIXTURES.meridian.clientName, addedAt: AT + 86_400_000, sources: 1 }] : [])],
  plans: plans ? [{ id: id("plan-1"), client: FIXTURES.meridian.clientName, goal: "An internal brief for the discovery call.", engagement: null, revision: 1, at: AT, status: "partial" }] : [],
  ceiling: 8,
  mostUnits: 40,
  mostWords: 500,
});

export const storyEvidence = (): EvidenceView => ({ client: FIXTURES.meridian.clientName, title: SOURCES[0].title, kind: "note", revision: 1, parts: SOURCES[0].parts, part: "today", changedSince: false });

/** The page's own data, made by the same planner and pretend workers the backend uses. */
export function storyPlan(state: DirectorState): PlanView {
  const answer = discoveryPlanner.plan({ text: "Prepare my discovery call.", sources: SOURCES });
  if (answer.kind !== "plan") throw new Error("The template no longer plans its own example.");
  const made = new Map<string, unknown>();
  for (const step of answer.steps) {
    const { handler } = workerFor(step.skillSlug, 1)!.contract;
    const input = { clientId: "a", sources: SOURCES.filter((row) => step.inputs.includes(row.key)), ...Object.fromEntries(step.dependsOn.map((key) => [key, made.get(key)])) };
    if (handler.kind === "code") made.set(step.key, handler.compute(input as never));
  }
  const started = state !== "proposed";
  const complete = state === "complete" || state === "reader";
  const ceiling = state === "budget" ? 6 : 8;
  const states: Record<string, StepView["state"]> = !started
    ? {}
    : complete
      ? { process: "done", decisions: "done", checks: "done", brief: "done" }
      : { process: state === "running" ? "running" : "done", decisions: "done", checks: { running: "waiting", paused: "waiting", blocked: "blocked", cancelled: "cancelled" }[state as string] as StepView["state"] ?? "failed", brief: state === "cancelled" ? "cancelled" : "waiting" };
  const failed = ["partial", "budget", "stale"].includes(state);
  const steps = answer.steps.map((step): StepView => {
    const now = states[step.key] ?? null;
    const one = { number: 1, state: "succeeded" as const, startedAt: AT, finishedAt: AT + 20, cap: step.cap, charged: step.cap, code: null };
    const bad = { ...one, state: "failed" as const, code: "source_read_failed" };
    return {
      ...step,
      role: ROLE[step.roleId],
      skill: workerFor(step.skillSlug, 1)!.contract.name,
      state: now,
      reason: now === "failed" ? "source_read_failed" : now === "blocked" ? "grant_disabled" : null,
      stale: state === "stale" && ["checks", "brief"].includes(step.key),
      blocker: null,
      attempts: now === "done" ? (complete && step.key === "checks" ? [bad, { ...one, number: 2 }] : [one]) : now === "failed" ? [bad] : now === "running" ? [{ ...one, state: "running", finishedAt: null, charged: null }] : [],
    };
  });
  const charged = steps.flatMap((step) => step.attempts).reduce((sum, row) => sum + (row.charged ?? 0), 0);
  const reserved = state === "running" ? 2 : 0;
  const operator = state !== "reader";
  const can = operator && started && !complete && state !== "cancelled";
  return {
    id: id("plan-1"),
    planId: "plan",
    revision: 1,
    latest: { id: id("plan-1"), revision: 1 },
    request: "Prepare my discovery call.",
    goal: answer.goal,
    mode: "simulation",
    engagement: null,
    client: { id: id("a"), name: FIXTURES.meridian.clientName },
    requestedBy: "Dana",
    createdAt: AT,
    ceiling,
    rehearse: true,
    digest: "x",
    sources: SOURCES.map((row) => ({ key: row.key, revision: 1, title: row.title, kind: row.kind, parts: row.parts.map((part) => ({ id: part.id, label: part.label })), changed: state === "stale" && row.key === "report-3" })),
    steps,
    outputs: steps.filter((step) => step.state === "done").map((step) => ({ step: step.key, kind: step.key, value: made.get(step.key) }) as StepOutput),
    operator,
    run: started
      ? { status: complete ? "complete" : state === "budget" ? "partial" : (state as "running"), control: state === "paused" ? "paused" : state === "cancelled" ? "cancelled" : "active", pausedReason: null, charged, reserved, remaining: ceiling - charged - reserved, needed: 3, startedAt: AT, changedAt: AT, published: complete }
      : null,
    can: {
      start: operator && !started ? { ok: true, reason: null } : null,
      retry: can && failed ? [{ step: "checks", attempt: 2, reason: state === "budget" ? "budget_too_small" : state === "stale" ? "source_changed" : null }] : [],
      pause: can && state === "running",
      resume: can && state === "paused",
      cancel: can,
      revise: operator && state !== "running",
    },
  };
}
