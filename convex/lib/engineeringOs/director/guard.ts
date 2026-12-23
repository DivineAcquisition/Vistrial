/**
 * Whether a plan, or one step of it, may go on at this moment. Asked at the preview, the start, each claim, each result,
 * each retry and each resume, always from records and in the same transaction as what follows. Anything it cannot
 * establish is a no.
 */
import type { Doc, Id } from "../../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../../_generated/server";
import { revisionsOf } from "../../agentLifecycle";
import { engineeringOsDecision, type Denial } from "../access";
import { digestOf } from "../digest";
import { lifecycleReason } from "../eligibility";
import { planProblems } from "./graph";
import type { PlanStep, RunStep, Source } from "./shapes";
import { workerFor } from "./simulation";

type Ctx = Pick<QueryCtx | MutationCtx, "db">;
type Plan = Doc<"engineeringOsPlans">;

export type PlanStop = Denial | "grant_replaced" | "plan_superseded" | "plan_changed" | "invalid_plan" | "source_changed" | "source_missing" | "engagement_closed";
export type StepStop = "unknown_handler" | "grant_missing" | "grant_disabled" | "work_out_of_date" | "approval_missing" | "approval_denied" | "approval_expired" | NonNullable<Awaited<ReturnType<typeof lifecycleReason>>>;

/** These pass by themselves or by asking for access again, so the run waits for a person instead of losing a step. */
const PASSING: ReadonlySet<string> = new Set<PlanStop>(["flag_off", "flag_invalid", "pair_mismatch", "agents_paused", "platform_halted", "no_open_grant", "grant_replaced"]);
export const mayPass = (reason: string) => PASSING.has(reason);

/** Everything a decision to start is a decision on. */
export const digestOfPlan = (plan: Omit<Plan, "_id" | "_creationTime" | "digest" | "createdAt">) =>
  digestOf({ workspaceId: plan.workspaceId, clientId: plan.clientId, engagementId: plan.engagementId, planId: plan.planId, revision: plan.revision, request: plan.request, goal: plan.goal, planner: plan.planner, mode: plan.mode, sources: plan.sources, steps: plan.steps, ceiling: plan.ceiling, rehearse: plan.rehearse });

const sourceRows = (ctx: Ctx, scope: Pick<Plan, "workspaceId" | "clientId">, key?: string) =>
  ctx.db.query("engineeringOsSources").withIndex("by_key", (q) => (key === undefined ? q.eq("workspaceId", scope.workspaceId).eq("clientId", scope.clientId) : q.eq("workspaceId", scope.workspaceId).eq("clientId", scope.clientId).eq("key", key)));

/** The newest revision of each of a client's sources, in the order of their names. */
export async function latestSources(ctx: Ctx, scope: Pick<Plan, "workspaceId" | "clientId">): Promise<Doc<"engineeringOsSources">[]> {
  const latest = new Map<string, Doc<"engineeringOsSources">>();
  for (const row of await sourceRows(ctx, scope).collect()) if ((latest.get(row.key)?.revision ?? 0) < row.revision) latest.set(row.key, row);
  return [...latest.values()];
}

/** One source exactly as the plan read it, whatever has happened to it since. */
export async function sourceAt(ctx: Ctx, scope: Pick<Plan, "workspaceId" | "clientId">, key: string, revision: number) {
  return (await sourceRows(ctx, scope, key).collect()).find((row) => row.revision === revision) ?? null;
}

export async function changedSources(ctx: Ctx, plan: Plan): Promise<string[]> {
  const now = new Map((await latestSources(ctx, plan)).map((row) => [row.key, row.revision]));
  return plan.sources.filter((row) => now.get(row.key) !== row.revision).map((row) => row.key);
}

export async function latestRevision(ctx: Ctx, workspaceId: Id<"workspaces">, planId: string) {
  return ctx.db.query("engineeringOsPlans").withIndex("by_plan", (q) => q.eq("workspaceId", workspaceId).eq("planId", planId)).order("desc").first();
}

/** What stops the whole plan for this person now. `grantId` is the access it was started under. */
export async function planStop(ctx: Ctx, plan: Plan, userId: string, grantId?: Id<"staffAccessGrants">): Promise<PlanStop | null> {
  const decision = await engineeringOsDecision(ctx, { workspaceId: plan.workspaceId, userId, action: "dispatch", fixtureId: plan.fixtureId });
  if (!decision.ok) return decision.reason;
  if (grantId && decision.grant._id !== grantId) return "grant_replaced";
  const latest = await latestRevision(ctx, plan.workspaceId, plan.planId);
  if (latest?._id !== plan._id) return "plan_superseded";
  if ((await digestOfPlan(plan)) !== plan.digest) return "plan_changed";
  if (planProblems(plan).length) return "invalid_plan";
  if (plan.engagementId) {
    const engagement = await ctx.db.get(plan.engagementId);
    if (!engagement || engagement.workspaceId !== plan.workspaceId || engagement.clientId !== plan.clientId || engagement.stage === "archived" || engagement.stage === "completed") return "engagement_closed";
  }
  return (await changedSources(ctx, plan)).length ? "source_changed" : null;
}

/** An approval of one step of one plan revision, at one cost limit. It is never an approval of anything outside the simulation. */
export const STEP_SUBJECT = "engineeringOsPlans";
export const APPROVAL_LASTS = 24 * 60 * 60 * 1000;
export const stepSubject = (plan: Pick<Plan, "workspaceId" | "clientId" | "digest" | "ceiling">, step: PlanStep) => digestOf({ workspaceId: plan.workspaceId, clientId: plan.clientId, plan: plan.digest, step, ceiling: plan.ceiling });

async function approvalStop(ctx: Ctx, plan: Plan, step: PlanStep): Promise<StepStop | null> {
  if (step.approval === "none") return null;
  const subjectId = await stepSubject(plan, step);
  const rows = await ctx.db.query("approvals").withIndex("by_subject", (q) => q.eq("workspaceId", plan.workspaceId).eq("subjectTable", STEP_SUBJECT).eq("subjectId", subjectId)).collect();
  const last = rows.filter((row) => row.clientId === plan.clientId).sort((a, b) => b.requestedAt - a.requestedAt)[0];
  if (!last || last.status === "waiting") return "approval_missing";
  if (last.status !== "approved") return "approval_denied";
  return (last.decidedAt ?? 0) + APPROVAL_LASTS > Date.now() ? null : "approval_expired";
}

/** What stops one step: its worker, its role's grant, the agent's and skill's state, or an approval. `asked` is what the run was started under. */
export async function stepStop(ctx: Ctx, plan: Plan, step: PlanStep, asked?: RunStep["lifecycle"]): Promise<StepStop | null> {
  const worker = workerFor(step.skillSlug, step.version);
  if (!worker || worker.roleId !== step.roleId) return "unknown_handler";
  const lifecycle = await lifecycleReason(ctx, plan.workspaceId, step.roleId, worker.contract);
  if (lifecycle) return lifecycle;
  const grants = await ctx.db
    .query("engineeringOsGrants")
    .withIndex("by_binding", (q) => q.eq("workspaceId", plan.workspaceId).eq("roleId", step.roleId).eq("skillSlug", step.skillSlug).eq("version", step.version))
    .take(2);
  if (grants.length !== 1) return "grant_missing";
  if (grants[0].state !== "enabled") return "grant_disabled";
  if (asked) {
    const now = await revisionsOf(ctx, plan.workspaceId, step.roleId, { slug: step.skillSlug, version: step.version });
    if (now.agent !== asked.agent || now.skill !== asked.skill) return "work_out_of_date";
  }
  return approvalStop(ctx, plan, step);
}

/** The sources one step may read, as the plan pinned them. Null when one is not there. */
export async function inputsOf(ctx: Ctx, plan: Plan, step: PlanStep): Promise<Source[] | null> {
  const out: Source[] = [];
  for (const key of step.inputs) {
    const pinned = plan.sources.find((row) => row.key === key);
    const row = pinned ? await sourceAt(ctx, plan, key, pinned.revision) : null;
    if (!row) return null;
    out.push({ key: row.key, revision: row.revision, kind: row.kind, title: row.title, parts: row.parts });
  }
  return out;
}
